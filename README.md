# Rota Certa

![Rota Certa](docs/imagens/1-capa.png)

Radar de passagens aéreas que pesquisa preços sozinho, guarda o histórico e avisa no celular quando vale a pena comprar.

> **Projeto pessoal em desenvolvimento.** Esta é a versão pública do código: os dados pessoais (e-mails de alerta, viagens e histórico real de preços) ficam num repositório privado. Os arquivos em `config/` são exemplos.
>
> **Demonstração:** https://flight-intelligence.jaques-queroz.workers.dev/app/ → toque em *Ver uma demonstração com dados inventados*.

## Por que existe

Comparar preço de voo em vários sites toma tempo, e o melhor preço aparece e some. Quis um sistema que fizesse isso por mim e, no caminho, aprender Python, dados, automação e desenvolvimento com IA.

## Como funciona

![Arquitetura](docs/imagens/2-como-funciona.png)

| Etapa | O que faz | Onde está no código |
|---|---|---|
| Cadastro | Rotas, datas flexíveis, número de adultos, só diretos ou não e preço-alvo num CSV. Novas pesquisas entram pelo app, sem mudar o código | `config/consultas.csv` |
| Coleta | Rotina agendada no GitHub Actions a cada 3 h consulta a API oficial da Travelpayouts (sem raspagem de sites). Duffel fica como fonte opcional ao vivo | `.github/workflows/monitor.yml`, `src/flight_intelligence/fontes/` |
| Histórico | Cada consulta vira uma linha com data, fonte e `tipo_dado` (`ao_vivo`, `cache`, `email_alerta` ou `simulado`): dado de teste nunca se mistura com dado real | `src/flight_intelligence/monitor/estado.py` |
| Regras | Alerta quando o preço fica abaixo do alvo ou cai em relação à última consulta | `src/flight_intelligence/monitor/regras.py` |
| Análise | Leitura dos alertas do Google Voos recebidos por e-mail e estatísticas com pandas (mínimo, mediana, percentis) | `src/flight_intelligence/ingest/`, `scripts/analise_historico.py` |
| Alertas | Telegram (com botões para conferir a oferta) e e-mail, resumo diário às 9 h | `src/flight_intelligence/notificar.py` |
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

- Mais de 140 testes automatizados (pytest no Python, Vitest no app e no servidor), rodando a cada pull request.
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

- Sugerir rotas alternativas mais baratas (aeroporto vizinho, trecho por terra, outra ordem de destinos) com o custo total comparado.
- Incluir hospedagem no cálculo da viagem.

## Regras do projeto

- Sem raspagem de sites contra os termos de uso.
- Dado real e dado simulado nunca se misturam.
- O sistema só informa: nada aqui reserva, compra ou paga.
