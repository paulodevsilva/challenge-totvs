# Transparência sobre uso de IA

Este projeto foi implementado com auxílio de IA em resposta ao prompt do desafio backend.

## Prompt de geração do projeto

O prompt de geração solicitou um backend pequeno para a CaseCellShop usando Node.js 22+, TypeScript, Fastify, Zod, Vitest, OpenAPI e Pino. Ele especificou cache-aside, reserva atômica de inventário em memória, checkout assíncrono idempotente, adapter de ERP fake, métricas, tracing stub e documentação.

## Prompt de geração dos testes

O prompt de testes solicitou cobertura determinística com Vitest para miss, hit e expiração do cache; criação do checkout; estoque indisponível; conflitos de idempotência; 100 checkouts concorrentes disputando uma unidade em estoque; sucesso e falha do worker; e segurança contra reprocessamento pelo worker.

## Prompt de revisão da arquitetura

O prompt de revisão solicitou uma análise sênior, mas intencionalmente pequena: manter somente melhorias de maturidade relevantes para o desafio, padronizar erros contextuais, proteger transições válidas de pedidos, propagar correlation IDs, adicionar eventos estruturados relevantes, documentar limitações e evitar infraestrutura desnecessária.

## Trabalho auxiliado por IA

A IA auxiliou na geração e no refinamento da estrutura dos módulos, implementações em memória, rotas Fastify, contrato OpenAPI, testes e documentação. O código foi compilado e testado localmente após a geração.

## Notas de transparência

O auxílio de IA acelerou a implementação, mas a arquitetura permanece intencionalmente pequena e revisável. A solução gerada foi compilada, testada e refinada localmente. As decisões de evolução para produção e as limitações do exercício estão documentadas no [`README.md`](./README.md).
