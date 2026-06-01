# Desafio Backend CaseCellShop

Backend pequeno e executável para o case da CaseCellShop. A solução demonstra leitura de catálogo com cache-aside, reserva consistente de estoque, checkout assíncrono idempotente, worker de fila, contratos de API, métricas, tracing e testes automatizados de concorrência.

## Como executar

Requisitos: Node.js 22+ e npm.

```bash
npm install
npm run dev
```

A API fica disponível em `http://localhost:3000`.

```bash
npm run build
npm run test
```

Endpoints úteis:

| Endpoint | Finalidade |
| --- | --- |
| `GET /products` | Catálogo com cache |
| `POST /checkout` | Checkout assíncrono; requer `Idempotency-Key` |
| `GET /orders/{orderId}/status` | Consulta do status do pedido |
| `GET /metrics` | Métricas em texto compatível com Prometheus |
| `GET /health` | Verificação de disponibilidade |
| `GET /docs` | Interface Swagger gerada pela aplicação |

Exemplos:

```bash
curl http://localhost:3000/products

curl -X POST http://localhost:3000/checkout \
  -H 'content-type: application/json' \
  -H 'Idempotency-Key: demo-001' \
  -d '{"items":[{"productId":"case-iphone-15","quantity":1}]}'

curl http://localhost:3000/orders/ord_xxx/status
curl http://localhost:3000/metrics
curl http://localhost:3000/health
```

## Arquitetura

O catálogo usa cache-aside com TTL de 30 segundos. Um catálogo válido em cache retorna `hit`; uma entrada ausente ou expirada carrega o repositório fake e retorna `miss`. Somente os campos do catálogo ficam em cache. O campo `availableStock` sempre é projetado a partir do inventário atual para que a listagem não apresente um snapshot desatualizado do estoque.

O checkout valida a entrada com Zod, verifica `Idempotency-Key`, reserva o inventário atomicamente, cria um pedido `PENDING` e publica seu ID em uma fila em memória. Um worker local consome a fila e simula o faturamento no ERP antes de mover o pedido de `PROCESSING` para `COMPLETED` ou `FAILED`. Uma falha definitiva do worker libera a reserva de estoque.

A reserva de inventário agrega quantidades por produto e verifica todos os itens enquanto mantém um mutex. A reserva completa somente é aplicada depois que todas as verificações de disponibilidade passam. Isso evita reservas parciais e overselling, inclusive em requisições concorrentes e itens duplicados no mesmo payload.

As entradas de idempotência contêm um fingerprint do payload e a promise da operação em andamento. Assim, retries concorrentes compartilham a primeira operação. Reutilizar uma chave com payload diferente retorna `409 IDEMPOTENCY_CONFLICT`.

## Observabilidade

O Pino emite logs estruturados contendo `requestId`, `correlationId`, `orderId` quando disponível, `route`, `statusCode`, `latencyMs` e `event`. Os eventos de negócio incluem hit e miss de cache, início do checkout, reserva de estoque, enfileiramento do pedido, início do worker, atividade do ERP fake e conclusão ou falha do pedido. O cliente pode informar `x-correlation-id`; caso contrário, o ID da requisição é usado como correlation ID gerado.

`GET /metrics` expõe:

```txt
http_requests_total
products_cache_hit_total
products_cache_miss_total
checkout_started_total
checkout_completed_total
checkout_failed_total
checkout_queue_size
stock_reservation_failed_total
idempotency_hit_total
```

O tracing é uma implementação leve dentro do processo, apoiada em `AsyncLocalStorage`. Isso mantém o desafio executável sem infraestrutura de coleta e preserva spans pai-filho nas operações de catálogo, checkout e worker. Em produção, a implementação deve ser substituída pelo SDK do OpenTelemetry com exportação de spans OTLP.

Exemplo de dashboard no Datadog:

| Widget | Sinais |
| --- | --- |
| Cache do catálogo | `products_cache_hit_total`, `products_cache_miss_total` |
| Resultados do checkout | `checkout_completed_total`, `checkout_failed_total` |
| Pressão na fila | `checkout_queue_size` |
| Latência do worker | duração do span `worker.process` |
| Confiabilidade do ERP | spans `fakeErp.bill` com falha divididos pelo total de spans `fakeErp.bill` |

Exemplo de alerta:

```txt
Alerta: checkout_queue_size > 100 por 10 minutos
Impacto: pedidos podem sofrer atraso
Ação: inspecionar logs do worker por correlationId/orderId e verificar latência ou falhas do ERP fake
```

## Decisões e trade-offs

Cache-aside é simples de compreender e testar, mas permite leituras desatualizadas até a expiração do TTL. O checkout nunca confia no estoque em cache: a reserva usa o inventário como fonte da verdade.

O mutex fornece reserva atômica dentro de um processo Node.js. Ele é intencionalmente pequeno e correto para o exercício, mas não é um lock distribuído.

Inventário, fila e repositórios ficam em memória para manter a execução local sem dependências externas. O ERP fake torna os cenários assíncronos de sucesso e falha determinísticos sem fingir uma integração real. Reiniciar o processo perde o estado, e múltiplas réplicas da API não compartilhariam dados. Essas limitações são explícitas.

## Limitações

- Sem autenticação
- Sem processamento de pagamento
- Sem integração real com ERP
- Sem banco de dados real
- Sem Redis
- Sem lock distribuído
- Os dados são perdidos após reiniciar a aplicação
- A consistência de estoque é demonstrada localmente dentro de um processo Node.js

## Evolução para produção

Usar PostgreSQL para pedidos e inventário, reservando estoque com transação e atualização condicional atômica, como `UPDATE ... WHERE available_stock >= quantity`. O Redis pode armazenar o cache do catálogo e as entradas de idempotência.

Substituir a fila local por um broker gerenciado. Gravar a criação do pedido e um registro de outbox na mesma transação do banco e então publicar os eventos no broker. Adicionar retries limitados e uma DLQ. Uma Saga coordena compensações, como a liberação do inventário. Jobs de reconciliação comparam reservas da loja, estado do broker e resultados do ERP. Substituir o tracing stub por exportação OpenTelemetry para o Datadog.

## ERP fake

O adapter fake de faturamento suporta `success` e `failure`. Configure localmente:

```bash
ERP_MODE=failure ERP_LATENCY_MS=50 npm run dev
```

## Guia operacional

### Incidente: pedido travado em PROCESSING

1. Buscar os logs pelo `orderId`.
2. Verificar os eventos do worker.
3. Verificar o resultado do ERP fake.
4. Verificar o tamanho da fila.
5. Reprocessar manualmente somente se o pedido não estiver `COMPLETED`.

## Contratos e testes

A interface Swagger é gerada durante a execução a partir dos schemas das rotas Fastify. O arquivo [`openapi.yaml`](./openapi.yaml) é o contrato estático revisável.

O Vitest cobre miss, hit e expiração do cache; criação do checkout; estoque indisponível; retry idempotente concorrente; reutilização incorreta de chave; validação da API; contenção de estoque com 100 requisições; itens duplicados; transições protegidas; e segurança contra reprocessamento pelo worker. A cobertura mínima exigida é de 80%.
