
# Pergunta 1 — Diagnóstico, trade-offs e arquitetura alvo

## Problema 1 — Performance da vitrine

### Causa raiz

A vitrine depende diretamente do ERP para consultar produtos, preços e estoque.

Aparentemente, o ERP foi projetado para operações transacionais e administrativas, não para suportar milhares de consultas simultâneas de leitura vindas do e-commerce.

O problema não é apenas a lentidão, mas também o acoplamento entre a experiência do cliente e a disponibilidade do ERP.

### Impacto

**Cliente ->** Lentidão no carregamento da vitrine, experiência inconsistente e maior taxa de abandono.

**Negócio ->** Redução de conversão, menor faturamento e maior custo de aquisição por venda efetivada.

**Operação ->** Sobrecarga do ERP, maior risco de indisponibilidade e escalabilidade limitada.

### Possíveis soluções

**Redis como cache ->**  
Prós - Baixo custo, implementação rápida e reduz parte da carga do ERP.  
Contras - Continua dependendo do ERP em cache miss e aumenta o risco de inconsistência.

**CDN + Cache HTTP ->**  
Prós - Reduz o tráfego para o backend/ERP e possui bom custo-benefício.  
Contras - Não resolve o problema com dados dinâmicos, como estoque e preço, e exige uma boa estratégia de invalidação.

**Banco próprio para catálogo ->**  
Prós - Remove o ERP do fluxo crítico, escala independentemente, reduz latência e aumenta previsibilidade.  
Contras - Exige sincronização, aumenta a complexidade, introduz consistência eventual e necessita de reconciliação periódica dos dados.

### Minha solução

Minha abordagem seria criar uma base própria para catálogo sincronizada com o ERP, utilizar Redis para cache quente e CDN para servir conteúdo estático.

Com isso, consigo eliminar o gargalo da vitrine e manter o sistema mais resiliente e escalável. Embora introduza consistência eventual, o benefício operacional e de performance compensa no cenário de e-commerce.

---

## Problema 2 — Overselling

### Causa raiz

O estoque é consultado antes da compra, mas não existe um mecanismo transacional de reserva. Com isso, duas requisições concorrentes podem consumir a mesma unidade disponível.

### Impacto

**Cliente ->** A compra é aprovada, mas posteriormente cancelada por falta de estoque.

**Negócio ->** Reembolso de compras, perda de confiança e reclamações.

**Operação ->** Atendimento manual, reconciliação e correção de pedidos.

### Possíveis soluções

**Lock pessimista ->**  
Prós - Forte consistência.  
Contras - Pode reduzir o vazão.

**Lock distribuído ->**  
Prós - Funciona bem em múltiplas instâncias.  
Contras - Aumenta a complexidade operacional e o risco de implementação incorreta.

**Atomic Update + Reserva ->**  
Prós - Alta performance, simples de auditar e escala muito bem.  
Contras - Exige modelagem de reserva e mecanismo de expiração.

### Minha solução

Minha escolha seria usar atomic update com reserva de estoque e coordenação do fluxo através de Saga Pattern.

Com essa abordagem, consigo resolver a concorrência local com baixo custo computacional e permitir compensações em falhas posteriores ao checkout, como liberar o estoque em caso de falha no pagamento.

---

## Problema 3 — Resiliência do checkout

### Causa raiz

O checkout depende da resposta imediata e síncrona do ERP para concluir o faturamento. Isso transforma uma dependência externa em um ponto único de falha.

### Impacto

**Cliente ->** Timeout durante a compra e carrinho abandonado.

**Negócio ->** Perda de vendas e menor conversão.

**Operação ->** Reprocessamento manual e dificuldade de auditoria.

### Possíveis soluções

**Aumentar timeout ->**  
Prós - Implementação simples.  
Contras - Não resolve a causa raiz e piora a experiência do usuário.

**Retry síncrono ->**  
Prós - Melhora falhas temporárias.  
Contras - Mantém o cliente esperando e continua dependente do ERP.

**Checkout assíncrono com Saga ->**  
Prós - Checkout mais rápido, menor dependência do ERP e permite compensações automáticas.  
Contras - Mais componentes no fluxo e consistência eventual entre as etapas.

### Minha solução

Modelar o checkout como uma Saga distribuída, onde o pedido é criado localmente, o estoque é reservado, o pagamento é processado e o faturamento ocorre de forma assíncrona.

Em caso de falha, a Saga executa ações compensatórias sem depender de transações distribuídas.

**Fluxo:**

```txt
Pedido criado -> Reserva de estoque -> Pagamento -> Faturamento ERP -> Pedido confirmado
```

**Compensações:**

```txt
Falha no pagamento -> Libera estoque
Falha no ERP -> Retry + DLQ
Falha na reserva -> Cancela pedido
```

---

## Arquitetura proposta

```txt
Frontend/CDN
    ->
API Gateway/BFF
    ->
Serviços Node.js
    ->
Banco próprio da loja
    -> Redis Cache
    -> Queue
    -> Workers
    -> ERP
```

### Em 30 dias

- Implementaria Redis para cache da vitrine.
- Adicionaria logs estruturados, `correlation_id` e métricas básicas.
- Criaria `Idempotency-Key` no checkout.
- Reduziria chamadas diretas ao ERP em rotas críticas.

### Em 60 dias

- Criaria banco próprio da loja para catálogo, preços e disponibilidade.
- Implementaria sincronização ERP -> loja via workers.
- Criaria reserva de estoque com atomic update.
- Colocaria faturamento assíncrono via fila.

### Em 90 dias

- Implementaria Outbox Pattern para publicação confiável de eventos.
- Adicionaria DLQ para falhas permanentes.
- Criaria reconciliação automática entre ERP e loja.
- Criaria dashboards, SLOs e runbooks de incidente.
- Melhoraria observabilidade com tracing distribuído.

---

# Pergunta 2 — Cache, invalidação e performance da vitrine

## Problema 1 — Performance da vitrine

### Causa raiz

A vitrine realiza leituras frequentes de produtos, preços e estoque em um sistema que não foi desenhado para alto volume de acesso público. Isso gera latência alta e aumenta a dependência do ERP em horários de pico.

### Impacto

**Cliente ->** Páginas lentas, abandono de navegação e experiência ruim.

**Negócio ->** Queda de conversão, menor receita e pior aproveitamento de campanhas pagas.

**Operação ->** Sobrecarga no backend, ERP e banco, aumento de incidentes e dificuldade de escalar a vitrine por causa do acoplamento.

### Possíveis soluções

**Cache-aside com Redis ->**  
Prós - Custo baixo, complexidade baixa, consistência eventual, esforço relativamente baixo, bom para leituras repetidas e listagens acessadas com frequência. A API consulta o Redis primeiro e, em caso de cache miss, busca no banco e atualiza o cache.  
Contras - Pode haver cache miss, pode servir dados desatualizados e necessita TTL e invalidação.

**Refresh-ahead ->**  
Prós - Mantém os produtos críticos sempre atualizados no cache, reduz picos de latência e evita que o primeiro usuário após expiração pague o custo da atualização.  
Contras - Mais complexo que o cache-aside simples, pode atualizar dados que não serão acessados e exige métricas de popularidade.

**CDN + Cache HTTP ->**  
Prós - Muito bom para imagens, assets e páginas públicas, reduz o tráfego para o backend e escala bem com baixo custo.  
Contras - Limitado para dados dinâmicos, como preço e estoque, requer estratégia de invalidação e não substitui o cache de aplicação.

### Minha solução

Usar cache em camadas: CDN para conteúdo estático, Redis com cache-aside para dados dinâmicos e refresh-ahead para produtos mais acessados.

Com essa combinação, reduzo a latência e protejo o ERP sem colocar o cache como fonte única da verdade.

---

## Problema 2 — Consistência de estoque / Overselling

### Causa raiz

O cache pode ficar desatualizado em relação ao estoque real. Se o checkout confiar nesse dado, pode acabar vendendo um item indisponível.

### Impacto

**Cliente ->** Compra aprovada e depois cancelada.

**Negócio ->** Reembolso e perda de confiança.

**Operação ->** Suporte manual e reconciliação.

### Possíveis soluções

**Cache como fonte principal ->**  
Prós - Muito rápido e baixa latência.  
Contras - Alto risco de overselling, consistência fraca e difícil de auditar decisões de estoque.

**Cache apenas para vitrine ->**  
Prós - Boa performance para leitura, reduz a carga no banco e mantém a decisão crítica fora do cache.  
Contras - Pode mostrar disponibilidade aproximada, exige mensagem clara no checkout e precisa invalidar após mudanças.

**Invalidação por eventos de estoque ->**  
Prós - Atualização mais rápida do cache, reduz divergência e integra bem com arquitetura assíncrona.  
Contras - Requer mensageria, pode haver atraso ou perda de evento se mal implementado e exige monitoramento.

### Minha solução

Usar cache apenas para leitura da vitrine e validar estoque no banco transacional com atomic update condicional no checkout.

A vitrine pode tolerar uma pequena defasagem, mas o checkout não pode. Por isso, a decisão final do fluxo deve ser atômica.

---

## Problema 3 — Checkout resiliente

### Causa raiz

O checkout pode depender de dados cacheados ou chamadas externas no momento crítico. Isso gera risco de inconsistência, timeout e pedido incompleto.

### Impacto

**Cliente ->** Erro na compra ou pedido em estado incorreto.

**Negócio ->** Perda de receita e abandono.

**Operação ->** Dificuldade para conciliar pedido, pagamento e faturamento.

### Possíveis soluções

**Validar tudo de forma síncrona ->**  
Prós - Fluxo simples e mais fácil de entender inicialmente.  
Contras - Sensível a timeout, depende do ERP/gateway em tempo real e possui baixa resiliência.

**Usar cache para acelerar validação ->**  
Prós - Reduz latência em consultas e diminui a carga no backend.  
Contras - Não pode decidir estoque final, pode usar dado desatualizado e não resolve falhas do ERP.

**Pedido local + Saga ->**  
Prós - Checkout responde rápido, permite retry e compensações e reduz a dependência do ERP.  
Contras - Exige controle de estados, mais componentes e consistência eventual entre etapas.

### Minha solução

Criar o pedido local, validar estoque no banco, iniciar a Saga do checkout e processar o faturamento via fila.

O cache ajuda antes da compra, mas o checkout precisa de transação local, idempotência e compensações para lidar com falhas.

---

## Métricas para validar cache sem gerar dados obsoletos

- Taxa de acerto do cache por endpoint.
- Cache miss rate.
- Latência p50/p95/p99 de `GET /products`.
- Tempo médio de resposta do ERP antes e depois do cache.
- Custo de chamadas ao ERP.
- Quantidade de produtos servidos com dado stale.
- Diferença entre estoque exibido e estoque validado no checkout.
- Taxa de cancelamento por falta de estoque.

### Minha validação

Para validar se o cache trouxe ganho real, eu compararia latência, custo e carga no ERP antes e depois da implementação.

Para garantir que a melhora não veio às custas de dados incorretos, eu acompanharia divergência de estoque, idade do cache, taxa de pedidos cancelados por estoque e quantidade de respostas servidas como stale.

### Prevenção de cache stampede

- Jitter no TTL para evitar expiração em massa.
- Lock por chave no Redis.
- Single flight para evitar várias requisições recalculando o mesmo cache.
- Refresh assíncrono para produtos mais acessados.

### Alternativa de contingência

Se o ERP estiver indisponível, a vitrine pode exibir dado stale controlado por um curto período, sinalizando disponibilidade aproximada.

Porém, no checkout, a validação final sempre precisa ocorrer no banco transacional.

---

# Pergunta 3 — Observabilidade, Datadog ou equivalente

## Problema 1 — Performance da vitrine

### Causa raiz

Sem observabilidade adequada, a equipe não consegue identificar rapidamente se a lentidão está acontecendo na API, Redis, banco de dados, ERP ou até mesmo na rede.

O problema não é apenas a falta de monitoramento, mas a ausência de visibilidade ponta a ponta da requisição.

### Impacto

**Cliente ->** Lentidão recorrente e experiência degradada.

**Negócio ->** Perda de conversão sem clareza sobre a causa.

**Operação ->** Troubleshooting lento, maior tempo de resolução de incidentes e dependência de investigação manual.

### Possíveis soluções

**Logs simples ->**  
Prós - Fácil implementação e baixo custo.  
Contras - Pouca visibilidade em ambientes distribuídos, difícil correlacionar eventos e identificar gargalos.

**Métricas de aplicação ->**  
Prós - Permite monitorar latência, vazão e taxa de erro.  
Contras - Mostra o sintoma, mas nem sempre a causa raiz.

**Logs + Métricas + Tracing distribuído ->**  
Prós - Visão completa da requisição ponta a ponta, identificação rápida de gargalos e melhor diagnóstico.  
Contras - Maior custo de implementação e necessidade de padronização.

### Minha solução

Utilizar Datadog ou OpenTelemetry com logs estruturados, métricas de latência p50/p95/p99, proporção de acertos do cache e tracing distribuído.

Em uma arquitetura com ERP, Redis, banco e filas, apenas logs não são suficientes para identificar gargalos rapidamente.

---

## Problema 2 — Consistência de estoque / Overselling

### Causa raiz

Falhas relacionadas ao estoque podem ocorrer por concorrência, reservas expiradas, divergência entre ERP e catálogo local ou reprocessamento de eventos.

Sem observabilidade adequada, esses problemas só aparecem quando o cliente reclama.

### Impacto

**Cliente ->** Compra aprovada e posteriormente cancelada.

**Negócio ->** Perda de confiança e possíveis prejuízos financeiros.

**Operação ->** Investigação manual e reconciliação complexa.

### Possíveis soluções

**Monitorar apenas erros HTTP ->**  
Prós - Simples e barato.  
Contras - Overselling pode acontecer sem erro técnico e não monitora regras de negócio.

**Métricas de reserva de estoque ->**  
Prós - Visibilidade real do domínio de negócio e identificação antecipada de problemas.  
Contras - Exige modelagem de eventos e dashboards específicos.

**Alertas de divergência e overselling ->**  
Prós - Detecta problemas críticos rapidamente e reduz impacto operacional.  
Contras - Requer comparação entre sistemas e monitoramento contínuo.

### Minha solução

Monitorar reservas utilizando `order_id`, `sku`, `reservation_id`, `idempotency_key`, status da reserva e divergência entre estoque local e ERP.

Além disso, qualquer ocorrência de overselling deve gerar alerta crítico.

---

## Problema 3 — Checkout resiliente

### Causa raiz

O checkout atravessa múltiplos sistemas como API, banco, estoque, pagamento, filas, workers e ERP.

Sem correlação entre essas etapas, torna-se difícil identificar onde um pedido falhou.

### Impacto

**Cliente ->** Pedido em estado inconsistente.

**Negócio ->** Pagamento sem pedido ou pedido sem faturamento.

**Operação ->** Suporte sem visibilidade clara do fluxo.

### Possíveis soluções

**Logs por serviço ->**  
Prós - Simples implementação e baixo custo.  
Contras - Não mostram o fluxo completo do pedido e dificultam o diagnóstico.

**Correlation ID ->**  
Prós - Permite rastrear o pedido entre serviços e possui baixo custo de implementação.  
Contras - Ainda depende de logs bem estruturados e não substitui métricas e tracing.

**Tracing distribuído + métricas de fila ->**  
Prós - Identifica gargalos, retries, DLQ e falhas permanentes.  
Contras - Maior esforço de instrumentação e custo.

### Minha solução

Utilizar Correlation ID em toda a requisição, tracing distribuído, métricas de fila, retry rate, DLQ size e tempo de faturamento do ERP.

Isso permite identificar exatamente em qual etapa o pedido está e agir rapidamente em caso de falha.

---

## Logs estruturados obrigatórios

- `correlation_id`
- `request_id`
- `user_id`, quando existir
- `order_id`, quando existir
- `sku`, quando existir
- `route`
- `status_code`
- `latency_ms`
- `cache_hit`
- `upstream_service`
- `retry_count`
- `error_code`
- `error_message`

## Métricas

### Contadores

- Total de requests por rota.
- Total de erros 4xx e 5xx.
- Total de acertos e erros de cache.
- Total de reservas de estoque.
- Total de falhas de reserva.
- Total de mensagens enviadas para DLQ.
- Total de retries no ERP.

### Medidores

- Tamanho da fila.
- Tamanho da DLQ.
- Estoque disponível por SKU crítico.
- Quantidade de reservas abertas.
- Divergência entre estoque local e ERP.

### Histogramas

- Latência de `GET /products`.
- Latência de `POST /checkout`.
- Tempo de processamento do worker.
- Tempo de resposta do ERP.
- Tempo total do pedido até confirmação.

## Traces essenciais

### GET /products

```txt
API -> Redis -> Banco catálogo -> ERP apenas se necessário
```

### POST /checkout

```txt
API -> cria pedido -> reserva estoque -> grava outbox -> fila -> worker -> pagamento/ERP -> atualiza pedido
```

## SLI/SLO

- 99% das requisições `GET /products` abaixo de 300ms.
- 99% dos checkouts respondendo em até 2s.
- 99,5% dos pedidos faturados em até 5 minutos.
- DLQ abaixo de 0,1% dos pedidos.
- Overselling igual a 0.

## Alertas

- Aumento de latência p95/p99.
- Taxa de acerto do cache abaixo do esperado.
- DLQ acima do limite.
- ERP com timeout elevado.
- Overselling maior que zero.
- Divergência de estoque acima do limite.

## Painel de observabilidade

- Latência por rota.
- Acertos/erros de cache.
- Status do checkout.
- Tamanho da fila e DLQ.
- Erros do ERP.
- Reservas expiradas.
- Divergência de estoque.

## Guia operacional

- Verificar se o problema está na API, cache, banco, fila ou ERP.
- Consultar trace pelo `correlation_id` ou `order_id`.
- Verificar tamanho da fila e DLQ.
- Reprocessar mensagens da DLQ quando seguro.
- Rodar reconciliação de estoque em caso de divergência.
- Acionar fallback de vitrine se ERP estiver degradado.

---

# Pergunta 4 — Concorrência, estoque e idempotência

## Problema 1 — Performance da vitrine

### Causa raiz

Em períodos de pico, milhares de usuários podem realizar consultas simultâneas.

Sem mecanismos de proteção, a concorrência da vitrine impacta diretamente backend, banco e ERP.

### Impacto

**Cliente ->** Instabilidade e lentidão durante promoções e campanhas.

**Negócio ->** Perda de vendas justamente nos momentos de maior demanda.

**Operação ->** Sobrecarga de infraestrutura e aumento de incidentes.

### Possíveis soluções

**Escalabilidade horizontal ->**  
Prós - Aumenta a capacidade de processamento e é simples em ambientes containerizados.  
Contras - Pode apenas transferir o gargalo para banco ou ERP e aumenta custos.

**Cache e CDN ->**  
Prós - Absorvem grande parte do tráfego repetitivo e reduzem carga dos serviços internos.  
Contras - Exigem estratégias de invalidação e não resolvem completamente dados dinâmicos.

**Rate Limit + Circuit Breaker ->**  
Prós - Protegem dependências críticas e evitam falhas em cascata.  
Contras - Podem limitar algumas requisições legítimas e exigem configuração adequada.

### Minha solução

Combinar Redis, CDN, rate limiting e circuit breaker para proteger os sistemas internos e evitar que o ERP fique exposto diretamente à concorrência da vitrine.

---

## Problema 2 — Consistência de estoque / Overselling

### Causa raiz

O processo de leitura e atualização do estoque não ocorre de forma atômica, permitindo que múltiplas compras concorrentes utilizem a mesma unidade disponível.

### Impacto

**Cliente ->** Compra aprovada e posteriormente cancelada.

**Negócio ->** Reembolso, perda de credibilidade e reclamações.

**Operação ->** Correções manuais, auditorias e reconciliações frequentes.

### Possíveis soluções

**Lock pessimista ->**  
Prós - Forte consistência e implementação relativamente simples.  
Contras - Pode reduzir vazão e criar contenção.

**Lock distribuído ->**  
Prós - Funciona bem em múltiplas instâncias e ambientes distribuídos.  
Contras - Complexidade operacional elevada e maior risco de implementação incorreta.

**Atomic Update + Reserva ->**  
Prós - Excelente performance, forte consistência local e ótima escalabilidade.  
Contras - Exige modelagem de reserva, expiração e reconciliação.

### Minha solução

Utilizar atomic update condicional para reserva de estoque e coordenar todo o fluxo através de Saga Pattern.

O atomic update resolve a concorrência local enquanto a Saga gerencia compensações em etapas posteriores como pagamento, faturamento e cancelamentos.

---

## Problema 3 — Checkout resiliente

### Causa raiz

O checkout está sujeito a retries do cliente, duplo clique, retries do gateway de pagamento e reprocessamento de mensagens.

Sem mecanismos adequados, uma mesma intenção de compra pode gerar múltiplos pedidos ou cobranças.

### Impacto

**Cliente ->** Cobrança duplicada ou pedido duplicado.

**Negócio ->** Chargebacks, prejuízo financeiro e perda de confiança.

**Operação ->** Conciliação manual e dificuldade de auditoria.

### Possíveis soluções

**Controle apenas no frontend ->**  
Prós - Fácil implementação.  
Contras - Não protege contra retries de rede, gateway ou backend.

**Deduplicação por pedido/carrinho ->**  
Prós - Reduz parte dos casos de duplicidade.  
Contras - Não cobre todos os cenários e pode gerar falsos positivos.

**Idempotency Key ->**  
Prós - Garante que a mesma operação produza sempre o mesmo resultado.  
Contras - Exige armazenamento e gerenciamento das chaves.

### Minha solução

Exigir `Idempotency-Key` em operações críticas como checkout e pagamento.

O backend deve armazenar o resultado da operação e retornar a mesma resposta para requisições repetidas, evitando pedidos e cobranças duplicadas.

---

## Como testaria

- Criaria testes de concorrência simulando várias compras simultâneas para o mesmo SKU com estoque baixo.
- Exemplo: estoque = 1 e 100 requisições concorrentes tentando comprar o mesmo produto.
- O resultado esperado é apenas uma reserva aprovada e 99 respostas de falta de estoque.
- Validaria também retries com a mesma `Idempotency-Key` para garantir que não geram novos pedidos.
- Testaria expiração de reserva para garantir que o estoque volta a ficar disponível.
- Testaria falha no pagamento para garantir que a Saga libera o estoque.
- Testaria reprocessamento de mensagens para garantir que o worker é idempotente.

## Critérios de sucesso

- Estoque nunca fica negativo.
- Não existe mais de um pedido confirmado para a mesma unidade.
- Retry não duplica pedido.
- Retry não duplica cobrança.
- Mensagem reprocessada não executa a mesma ação duas vezes.

---

# Pergunta 5 — Mensageria, resiliência, contrato e IA

## Problema 1 — Performance da vitrine

### Causa raiz

A vitrine depende diretamente do ERP para atualização de catálogo, preços e estoque.

Essa dependência síncrona limita a escalabilidade e torna o ERP um gargalo para leitura.

### Impacto

**Cliente ->** Lentidão ou indisponibilidade da vitrine.

**Negócio ->** Menor conversão e perda de receita.

**Operação ->** Sobrecarga do ERP.

### Possíveis soluções

**Job periódico de sincronização ->**  
Prós - Simples implementação e baixo custo.  
Contras - Pode gerar informações desatualizadas.

**Eventos do ERP ->**  
Prós - Atualizações mais rápidas e menor acoplamento.  
Contras - Exige infraestrutura de mensageria.

**Eventos + Reconciliação ->**  
Prós - Maior robustez e correção automática de divergências.  
Contras - Maior complexidade operacional.

### Minha solução

Utilizar eventos para sincronização do catálogo e uma rotina periódica de reconciliação para corrigir divergências entre ERP e catálogo local.

---

## Problema 2 — Consistência de estoque / Overselling

### Causa raiz

Mensageria é assíncrona por natureza. Se a decisão de estoque depender apenas de eventos, pode existir atraso entre o estoque real e o estoque conhecido pelo sistema.

### Impacto

**Cliente ->** Compra de item indisponível.

**Negócio ->** Overselling e cancelamentos.

**Operação ->** Divergência entre sistemas.

### Possíveis soluções

**Decisão por evento assíncrono ->**  
Prós - Escalável e desacoplada.  
Contras - Não adequada para decisões críticas de estoque.

**Reserva transacional + evento ->**  
Prós - Forte consistência para o checkout e boa auditabilidade.  
Contras - Exige publicação confiável dos eventos.

**Saga baseada em eventos ->**  
Prós - Coordena múltiplos serviços e permite compensações automáticas.  
Contras - Maior complexidade arquitetural.

### Minha solução

Realizar a reserva de forma transacional utilizando atomic update condicional e publicar eventos como `StockReserved`, `StockReleased` e `StockReservationFailed` dentro da Saga.

Dessa forma, a decisão crítica permanece consistente enquanto a propagação ocorre de forma assíncrona.

---

## Problema 3 — Checkout resiliente

### Causa raiz

O checkout envolve pedido, estoque, pagamento e ERP, sistemas independentes que não compartilham uma única transação.

Isso cria risco de inconsistência em falhas parciais.

### Impacto

**Cliente ->** Pedido em estado inconsistente.

**Negócio ->** Pedido sem pagamento ou pagamento sem pedido.

**Operação ->** Reprocessamento manual e dificuldade de auditoria.

### Possíveis soluções

**Tudo síncrono ->**  
Prós - Fluxo simples de entender.  
Contras - Alto acoplamento, baixa resiliência e maior risco de timeout.

**Fila sem Outbox ->**  
Prós - Reduz dependências síncronas.  
Contras - Pode perder mensagens e gerar inconsistência.

**Saga + Outbox + DLQ ->**  
Prós - Alta confiabilidade, compensações automáticas e recuperação operacional.  
Contras - Maior complexidade de implementação.

### Minha solução

Utilizar Saga Pattern para coordenar o ciclo de vida do pedido e Outbox Pattern para garantir a publicação confiável dos eventos.

**Fluxo:**

```txt
Transaction:
- cria pedido
- cria reserva
- grava evento na outbox

Publisher:
- lê outbox
- publica na fila

Consumidor:
- processa pagamento/faturamento
- atualiza status
- executa compensação se necessário
```

Além disso, implementar retry com exponential backoff, DLQ para falhas permanentes e contratos OpenAPI documentando endpoints, eventos e status possíveis do pedido.

---

## OpenAPI

Eu documentaria os principais contratos da solução:

- `POST /checkout`
- `GET /orders/{id}`
- `POST /stock/reservations`
- `GET /products`
- `GET /products/{sku}`

Também documentaria:

- `Idempotency-Key` obrigatória no checkout.

### Status possíveis do pedido

- `PENDING`
- `STOCK_RESERVED`
- `PAYMENT_APPROVED`
- `BILLING_PENDING`
- `CONFIRMED`
- `CANCELLED`
- `FAILED`

### Erros esperados

- `OUT_OF_STOCK`
- `PAYMENT_FAILED`
- `ERP_TIMEOUT`
- `DUPLICATED_REQUEST`
- `INVALID_IDEMPOTENCY_KEY`

### Eventos

- `OrderCreated`
- `StockReserved`
- `StockReleased`
- `PaymentApproved`
- `PaymentFailed`
- `BillingRequested`
- `BillingSucceeded`
- `BillingFailed`
- `OrderConfirmed`
- `OrderCancelled`

## Testes

- Testes unitários para regra de reserva.
- Testes de integração com banco para atomic update.
- Testes de concorrência para overselling.
- Testes de idempotência no checkout.
- Testes de contrato com OpenAPI.
- Testes de consumer para eventos.
- Testes de retry e DLQ.
- Testes de falha simulando ERP fora do ar.

## Prompts de IA relevantes

- Revisar o desenho da arquitetura e apontar riscos de consistência.
- Gerar cenários de teste para checkout assíncrono.
- Criar casos de teste para idempotência e overselling.
- Revisar contrato OpenAPI buscando inconsistências.
- Analisar logs de erro e sugerir causa provável.
- Gerar documentação técnica para runbook de incidentes.

## Observação

A IA pode apoiar documentação, testes, revisão de contrato e análise de logs, mas decisões críticas de consistência, segurança, transação e arquitetura precisam de revisão técnica humana.
