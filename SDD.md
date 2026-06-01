# SDD — Desafio Backend CaseCellShop

## 1. Objetivo

Implementar um serviço backend pequeno, executável e testável para a CaseCellShop, demonstrando decisões de arquitetura sênior relacionadas a:

* Cache de catálogo
* Checkout assíncrono
* Consistência de estoque
* Idempotência
* Observabilidade
* Testes de concorrência
* Contratos de API

A solução não busca implementar um e-commerce completo, mas sim simular os principais problemas do case em uma arquitetura simples e clara.

---

## 2. Escopo da solução

O serviço expõe três endpoints principais:

```http
GET /products
POST /checkout
GET /orders/{orderId}/status
```

Também expõe endpoints auxiliares para observabilidade:

```http
GET /metrics
GET /health
GET /docs
```

A aplicação utiliza dados em memória para produtos, estoque, pedidos, fila e cache, simulando integrações externas como ERP e banco de dados.

---

## 3. Arquitetura proposta

```text
Cliente
  |
  v
HTTP API
  |
  |-- Controller de produtos
  |     |-- Serviço de produtos
  |     |-- Camada de cache
  |     |-- Repositório fake de ERP/produtos
  |
  |-- Controller de checkout
  |     |-- Serviço de checkout
  |     |-- Reserva de inventário
  |     |-- Armazenamento de idempotência
  |     |-- Fila em memória
  |
  |-- Controller de pedidos
        |-- Repositório de pedidos
        |-- Worker de checkout
              |-- Faturamento fake no ERP
```

---

## 4. Decisões técnicas

### 4.1 Catálogo com cache

O endpoint `GET /products` consulta primeiro o cache em memória.

Caso exista cache válido, retorna os produtos diretamente.

Caso o cache esteja expirado ou ausente, busca os dados no repositório fake, atualiza o cache e retorna a resposta.

A estratégia usada é TTL simples.

Decisão e trade-off:

* Simples de implementar e fácil de testar.
* Pode exibir dados levemente defasados dentro da janela de TTL.
* Em produção, poderia ser substituído por Redis, CDN, cache HTTP ou estratégia orientada a eventos.

---

### 4.2 Checkout assíncrono

O endpoint `POST /checkout` não fatura o pedido de forma síncrona.

Ele apenas:

1. Valida o payload.
2. Aplica idempotência.
3. Reserva estoque.
4. Cria o pedido com status inicial.
5. Enfileira o pedido para processamento.
6. Retorna `202 Accepted` (aceito).

Resposta esperada:

```json
{
  "orderId": "ord_123",
  "statusUrl": "/orders/ord_123/status"
}
```

Isso evita que o usuário fique preso ao tempo de resposta do ERP.

---

### 4.3 Consistência de estoque

Para evitar overselling, o estoque é reservado no momento do checkout.

A reserva é feita de forma atômica no serviço de inventário, usando lock/mutex em memória.

Regra:

* Se houver estoque suficiente, decrementa o estoque disponível e cria a reserva.
* Se não houver estoque suficiente, retorna erro `409 Conflict`.
* Se o processamento no ERP falhar definitivamente, a reserva pode ser revertida.

Em produção, essa lógica poderia ser implementada com:

* `UPDATE atomic WHERE stock >= quantity`
* Lock pessimista
* Lock otimista com versionamento
* Redis Lua script
* Banco com transação e isolamento adequado

---

### 4.4 Idempotência

O checkout aceita um header:

```http
Idempotency-Key: abc-123
```

A combinação entre `Idempotency-Key` e payload evita duplicidade em casos como:

* Retry do cliente
* Timeout de rede
* Duplo clique no botão de compra

Se a mesma chave for enviada novamente, a API retorna o mesmo `orderId`.

---

### 4.5 Worker assíncrono

Um worker em memória consome pedidos da fila e simula o faturamento no ERP.

Estados possíveis do pedido:

```text
PENDING
PROCESSING
COMPLETED
FAILED
```

Fluxo:

```text
PENDING -> PROCESSING -> COMPLETED
                     |
                     v
                   FAILED
```

O worker pode simular timeout/falha para demonstrar retry controlado e rastreabilidade.

---

## 5. Contratos da API

### GET /products

Retorna o catálogo de produtos.

Resposta `200`:

```json
{
  "data": [
    {
      "id": "case-iphone-15",
      "name": "Capinha iPhone 15",
      "price": 7990,
      "availableStock": 10
    }
  ],
  "cache": {
    "status": "hit",
    "ttlSeconds": 30
  }
}
```

---

### POST /checkout

Payload:

```json
{
  "items": [
    {
      "productId": "case-iphone-15",
      "quantity": 1
    }
  ]
}
```

Resposta `202`:

```json
{
  "orderId": "ord_123",
  "statusUrl": "/orders/ord_123/status"
}
```

Erro sem estoque `409`:

```json
{
  "error": {
    "code": "OUT_OF_STOCK",
    "message": "Insufficient stock for product case-iphone-15"
  }
}
```

---

### GET /orders/{orderId}/status

Resposta `200`:

```json
{
  "orderId": "ord_123",
  "status": "PROCESSING",
  "items": [
    {
      "productId": "case-iphone-15",
      "quantity": 1
    }
  ],
  "createdAt": "2026-05-30T12:00:00.000Z",
  "updatedAt": "2026-05-30T12:00:03.000Z"
}
```

Erro `404`:

```json
{
  "error": {
    "code": "ORDER_NOT_FOUND",
    "message": "Pedido não encontrado"
  }
}
```

---

## 6. Observabilidade

### 6.1 Logs estruturados

Todos os logs devem ser emitidos em JSON.

Campos mínimos:

```json
{
  "level": "info",
  "message": "checkout_started",
  "requestId": "req_123",
  "correlationId": "corr_456",
  "orderId": "ord_789",
  "timestamp": "2026-05-30T12:00:00.000Z"
}
```

Eventos relevantes:

* `request_started`
* `request_finished`
* `cache_hit`
* `cache_miss`
* `checkout_started`
* `stock_reserved`
* `order_enqueued`
* `worker_started`
* `erp_billing_started`
* `erp_billing_completed`
* `erp_billing_failed`

---

### 6.2 Métricas

Métricas mínimas:

```text
http_requests_total
http_request_duration_ms
products_cache_hit_total
products_cache_miss_total
checkout_started_total
checkout_completed_total
checkout_failed_total
checkout_queue_size
order_processing_duration_ms
stock_reservation_failed_total
idempotency_hit_total
```

---

### 6.3 Tracing

A aplicação pode usar OpenTelemetry real ou um trace stub.

Spans esperados:

```text
HTTP GET /products
  └── cache.get
  └── productRepository.findAll

HTTP POST /checkout
  └── idempotency.check
  └── inventory.reserve
  └── orderRepository.create
  └── queue.publish

worker.processOrder
  └── fakeErp.createInvoice
  └── orderRepository.updateStatus
```

---

## 7. Painel de observabilidade e alertas

### Painel sugerido

Painéis:

* Latência p95/p99 por endpoint
* Taxa de erro por endpoint
* Cache hit ratio
* Pedidos por status
* Tamanho da fila
* Tempo médio de processamento do checkout
* Falhas de reserva de estoque
* Falhas no ERP fake

---

### Alertas sugeridos

```text
ALERTA: checkout_failed_total > 5 em 5 minutos
Impacto: pedidos podem estar falhando no processamento assíncrono.
Ação: verificar logs por orderId e correlationId.
```

```text
ALERTA: products_cache_miss_total muito alto
Impacto: aumento de pressão no ERP/repositório.
Ação: verificar TTL, invalidação e volume de tráfego.
```

```text
ALERTA: checkout_queue_size > 100 por mais de 10 minutos
Impacto: pedidos demorando para faturar.
Ação: escalar workers ou investigar lentidão no ERP.
```

---

## 8. Testes automatizados

Testes mínimos:

### Produtos/cache

* Deve retornar produtos corretamente.
* Deve registrar cache miss na primeira chamada.
* Deve registrar hit de cache na segunda chamada.
* Deve expirar cache após TTL.

### Checkout

* Deve criar pedido com status inicial.
* Deve retornar `202 Accepted` (aceito).
* Deve reservar estoque.
* Deve impedir compra sem estoque.
* Deve retornar o mesmo pedido para a mesma `Idempotency-Key`.

### Concorrência

* Dado estoque igual a 1.
* Quando duas requisições simultâneas tentarem comprar o mesmo produto.
* Apenas uma deve conseguir reservar.
* A outra deve receber erro de estoque.

### Worker

* Deve processar pedido pendente.
* Deve atualizar status para `COMPLETED`.
* Deve atualizar status para `FAILED` em caso de erro simulado.

---

## 9. Limitações assumidas

Por se tratar de um desafio técnico:

* Dados ficam em memória.
* A fila é simulada localmente.
* O ERP é fake.
* Não há autenticação.
* Não há pagamento real.
* Não há banco real.
* Não há deploy.
* A consistência é demonstrada via lock em memória, não via transação de banco.
* Métricas podem ser expostas via endpoint simples ou Prometheus format.
* Trace pode ser real ou stubado, desde que documentado.

---

## 10. Evolução para produção

Para produção, a solução poderia evoluir para:

* Redis para cache e idempotência.
* PostgreSQL/MySQL para pedidos e estoque reservado.
* Kafka, RabbitMQ, SQS ou BullMQ para fila.
* OpenTelemetry com Datadog, Grafana Tempo ou Jaeger.
* Prometheus para métricas.
* Circuit breaker para chamadas ao ERP.
* Nova tentativa com espera exponencial.
* Dead Letter Queue.
* Cache warming para catálogo.
* Padrão Outbox para garantir publicação de eventos.
* SAGA para reserva, pagamento e faturamento.
* Controle de estoque por reserva com expiração.

---

## 11. Stack sugerida

Opção recomendada para entrega pequena:

```text
Node.js
TypeScript
Fastify
Zod
Vitest
OpenAPI
Pino
```

Motivos:

* Setup rápido.
* Boa performance.
* Contratos claros.
* Testes simples.
* Logs estruturados nativos com Pino/Fastify.
* Fácil demonstrar arquitetura sem excesso de boilerplate.

---

## 12. Estrutura sugerida do projeto

```text
src/
  app.ts
  server.ts

  modules/
    products/
      products.controller.ts
      products.service.ts
      products.repository.ts

    checkout/
      checkout.controller.ts
      checkout.service.ts
      checkout.worker.ts
      checkout.queue.ts

    orders/
      orders.controller.ts
      orders.repository.ts

    inventory/
      inventory.service.ts

    observability/
      logger.ts
      metrics.ts
      tracing.ts

    shared/
      errors.ts
      schemas.ts
      request-context.ts

tests/
  products.cache.test.ts
  checkout.business.test.ts
  checkout.concurrency.test.ts
  worker.test.ts

openapi.yaml
README.md
PROMPTS.md
```

---

## 13. Critérios de aceite

A entrega será considerada completa se:

* `GET /products` funcionar com cache.
* `POST /checkout` retornar `202 Accepted` (aceito).
* `GET /orders/{orderId}/status` consultar status.
* Checkout impedir overselling.
* Idempotência simples estiver implementada.
* Worker assíncrono estiver simulando ERP.
* Logs incluírem `requestId`, `correlationId` e `orderId`.
* Métricas básicas estiverem disponíveis.
* OpenAPI ou contrato equivalente existir.
* Testes cobrirem cache, regra de negócio e concorrência.
* README explicar decisões, trade-offs e limitações.
* PROMPTS.md documentar uso de IA, caso aplicável.

---
