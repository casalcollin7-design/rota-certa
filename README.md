# Rota Certa

![Rota Certa](docs/imagens/1-capa.png)

Radar de passagens aéreas que pesquisa preços sozinho, guarda o histórico e avisa no celular quando vale a pena comprar, explicando o porquê. A ideia é responder "qual é a melhor viagem para mim", e não só "quanto custa este voo".

> **Projeto pessoal em desenvolvimento.** Esta é a versão pública do código: os dados pessoais (e-mails de alerta, viagens e histórico real de preços) ficam num repositório privado. Os arquivos em `config/` são exemplos.
>
> **Demonstração:** https://flight-intelligence.jaques-queroz.workers.dev/app/ → toque em *Ver uma demonstração com dados inventados*.

## Por que existe

Comparar preços de voo em vários sites toma tempo, e o melhor preço costuma aparecer em poucos deles. Eu queria um sistema que fizesse isso por mim e, no caminho, aprender Python, dados, automação e desenvolvimento com IA.

## O que o Rota Certa faz diferente

Os alertas de preço comuns (Google Voos, Kayak, Skyscanner) acompanham **uma rota em uma data** e avisam quando o preço muda. O Rota Certa parte de outra pergunta: **qual é a melhor viagem para mim**, e não só "quanto custa este voo".

| Alerta de preço comum | Rota Certa |
|---|---|
| Uma rota e uma data por alerta | Várias datas de ida e de volta numa única pesquisa e vários destinos lado a lado para a mesma viagem, com o mais barato do momento em destaque |
| "O preço mudou" | O aviso explica o motivo: o preço ficou abaixo do seu alvo, é o menor já visto ou caiu forte desde a última consulta. E o mesmo aviso não se repete em 12 h |
| Mostra só o preço de agora | Guarda o histórico de cada pesquisa e compara com o menor já visto |
| Datas fixas | Calendário com cores por dia e o período mais barato de cada destino em outros meses, para você saber se vale mudar a data |
| Só o que você pediu | Aba "Descubra": destinos que você não estava vigiando, no período mais barato |
| Preço sem contexto | Mostra de onde veio o preço (ao vivo, cache das últimas 48 h ou simulado). Dado de teste nunca se mistura com dado real |
| Os dados ficam com o site | O histórico é seu, em arquivos abertos, pronto para análise |

**Próximo passo:** investigar o que você ainda não pensou em procurar. Por exemplo: você pede Buenos Aires e o sistema mostra que sai mais barato voar para Montevidéu e seguir de barco, combinar trechos por terra ou inverter a ordem dos destinos, com o custo total da viagem e se a economia compensa.

## Como funciona

![Arquitetura](docs/imagens/2-como-funciona.png)

| Etapa | O que faz | Onde está no código |
|---|---|---|
| Cadastro | Rotas, datas flexíveis, número de adultos, preferência por voo direto e preço-alvo ficam num CSV. Novas pesquisas entram pelo app, sem mudar o código | `config/consultas.csv` |
| Coleta | Rotina agendada no GitHub Actions a cada 3 h consulta a API oficial da Travelpayouts (sem raspagem de sites). A Duffel fica como fonte opcional de preços ao vivo | `.github/workflows/monitor.yml`, `src/flight_intelligence/fontes/` |
| Histórico | Cada consulta vira uma linha com data, fonte e `tipo_dado` (`ao_vivo`, `cache`, `email_alerta` ou `simulado`): dado de teste nunca se mistura com dado real | `src/flight_intelligence/monitor/estado.py` |
| Regras | Alerta quando o preço fica abaixo do alvo, é o menor já visto ou cai em relação à última consulta | `src/flight_intelligence/monitor/regras.py` |
| Análise | Leitura dos alertas do Google Voos recebidos por e-mail e estatísticas com pandas (mínimo, mediana, percentis) | `src/flight_intelligence/ingest/`, `scripts/analise_historico.py` |
| Alertas | Telegram (com botões para conferir a oferta) e e-mail, com resumo diário às 9 h | `src/flight_intelligence/notificar.py` |
| App | PWA em React + TypeScript (Vite): painel, calendário de preços por dia, sugestões de destinos, edição de pesquisas | `app/src/` |
| Servidor | Cloudflare Worker: login pelo GitHub (OAuth), segredos fora do celular, cache de consultas | `app/worker/` |

## Telas

| Tela inicial (demonstração) | Calendário de preços (exemplo) | Alerta no Telegram (exemplo) |
|---|---|---|
| ![Tela inicial](docs/imagens/3-tela-inicial.png) | ![Calendário](docs/imagens/4-calendario-precos.png) | ![Alerta](docs/imagens/5-alerta-telegram.png) |

Todos os preços das imagens são de exemplo.

## Tecnologias

Python 3.12 · pandas · pytest · GitHub Actions · React 18 · TypeScript · Vite · PWA · Vitest · Cloudflare Workers · OAuth do GitHub · APIs REST (Travelpayouts, Duffel, Telegram)

## Qualidade

- Mais de 140 testes automatizados (pytest no Python e Vitest no app e no servidor), que rodam a cada pull request.
- Toda mudança entra por pull request na `main`.
- Segredos (tokens de API, Telegram, e-mail) ficam só nos cofres do GitHub e do Cloudflare, nunca no código.

## Como rodar

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pytest                                   # testes do Python
PYTHONPATH=src python -m flight_intelligence.monitor.executar --estado /tmp/monitor --simular --resumo   # monitor com dados simulados

cd app && npm ci && npx vitest run       # testes do app
npm run dev                              # app local (sem login, use a demonstração)
```

## Como foi feito

Uso IA (Claude) como par de programação. Eu defino o problema, as regras e as prioridades, reviso cada entrega e aprovo o que entra. As decisões de arquitetura estão em [docs/decisoes/](docs/decisoes/) e o que cada parte ensina de Python, dados e GitHub está em [docs/aprendizado.md](docs/aprendizado.md).

## Próximos passos

- Rotas alternativas: aeroporto vizinho, trecho por terra e outra ordem de destinos, com o custo total comparado.
- Hospedagem no cálculo, para comparar o custo da viagem inteira e não só do voo.

## Regras do projeto

- Sem raspagem de sites contra os termos de uso.
- Dado real e dado simulado nunca se misturam.
- O sistema só informa: nada aqui reserva, compra ou paga.
