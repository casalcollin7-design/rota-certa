# Decisão 0002: monitor agendado no GitHub Actions, com alertas por Telegram e e-mail

- **Data:** 04/12/2026
- **Status:** proposta (aguarda aprovação do dono no pull request)

## Contexto

Os alertas do Google só chegam quando o preço muda e não cobrem todos os destinos do cenário de março/2027. O dono quer monitoramento constante, na nuvem, sem depender do computador dele, e alertas no celular.

## Decisão

1. **Agendamento no GitHub Actions**, a cada 3 horas. Grátis no plano atual e sem servidor para manter. Só roda depois que o dono criar a variável `MONITOR_ATIVO = sim`.
2. **Fonte principal: Travelpayouts** (preço em cache, grátis). A cada 3 horas é suficiente, porque o cache deles se renova em até 48 h.
3. **Duffel só para confirmar alertas**, com limite de 3 buscas por execução. Motivo: sem emitir passagens, toda busca na Duffel custa US$ 0,005. Usar a Duffel em todas as 40 pesquisas a cada 3 horas custaria cerca de US$ 48 por mês.
4. **Histórico em CSV no ramo `dados-monitor`**, separado do código, até o banco PostgreSQL entrar. Guarda só o melhor preço de cada combinação de datas por execução (cerca de 10 mil linhas por mês).
5. **Alertas por Telegram e e-mail (SMTP do Gmail)**: gratuitos, sem aplicativo novo para desenvolver. O Telegram já dá a notificação push no celular. O PWA vem depois e lerá o mesmo histórico.
6. **O monitor usa só a biblioteca padrão do Python**, para rodar rápido e sem instalar nada.

## Alternativas descartadas

- **Rodar no computador do dono:** depende dele ligado.
- **Supabase/servidor agora:** mais peças para manter antes de validar o modelo de dados.
- **WhatsApp:** a API oficial exige conta comercial da Meta e pode ter custo. Fica para depois.
- **Raspar o Google Voos:** contra os termos de uso.

## Como reverter

Variável `MONITOR_ATIVO = nao` pausa. Reverter o merge e apagar o ramo `dados-monitor` remove tudo.
