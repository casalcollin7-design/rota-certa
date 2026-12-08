# Decisão 0001: repositório próprio e histórico a partir dos alertas do Google

- **Data:** 04/12/2026
- **Status:** proposta (aguarda aprovação do dono no pull request)

## Contexto

Não havia código de monitoramento no GitHub. O único monitoramento ativo é o do Google Voos/Hotéis, que manda e-mails quando o preço muda. Esses e-mails são o único histórico real de preços disponível hoje.

## Decisão

1. Criar o repositório privado `flight-intelligence`, em Python, com testes automáticos.
2. Tratar os alertas do Google como a **primeira fonte de dados**, com `tipo_dado = email_alerta`.
3. Guardar os dados como arquivos (JSONL bruto e CSV tratado) nesta fase. O banco PostgreSQL/Supabase entra na Fase 2, depois de validado o modelo de dados.
4. Manter os rastreamentos em `config/monitoramentos.csv`, para que um destino novo seja só uma linha nova.

## Consequências

- Custo zero e nada para manter fora do GitHub.
- Os alertas só chegam quando o preço muda, então o histórico tem lacunas. Isso será compensado com consultas ativas (Duffel/Travelpayouts) na Fase 3.
- Hoje a coleta dos e-mails foi feita pelo Claude, só lendo. Automatizar exige autorizar a API do Gmail (OAuth) na Fase 2.

## Como reverter

Apagar o repositório. Os rastreamentos do Google e os e-mails não foram tocados.
