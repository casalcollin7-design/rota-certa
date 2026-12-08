# Monitor agendado e alertas (Fase 2)

## Como funciona, em uma frase

A cada 3 horas, um computador do GitHub (GitHub Actions) pesquisa os voos de `config/consultas.csv`, guarda o melhor preço de cada combinação de datas e, se o preço cair de verdade, manda um alerta no Telegram e/ou no e-mail.

```
config/consultas.csv ──► monitor (Python) ──► Travelpayouts (grátis, preço em cache)
                              │                      │
                              │      alerta? ──► Duffel confirma ao vivo (opcional, pago, com limite)
                              ▼
          ramo dados-monitor (histórico CSV) ──► Telegram / e-mail / resumo no GitHub
```

## O que é pesquisado

`config/consultas.csv`, uma linha por pesquisa. Hoje é o cenário de homologação: GRU, 2 adultos, ida 11 ou 12/03/2027, volta 18, 19, 21 ou 22/03, para Buenos Aires, Santiago, Punta Cana, Cartagena e San Andrés. São 8 combinações de datas por destino, 40 pesquisas por execução.

| Coluna | O que é |
|---|---|
| `idas`, `voltas` | Datas separadas por `\|`. O monitor testa todas as combinações. |
| `destino` | Código IATA de aeroporto ou de cidade (`BUE` = todos os aeroportos de Buenos Aires). |
| `diretos` | `sim` (só diretos), `nao` (qualquer) ou `preferir` (tenta direto; se não houver, aceita conexão). |
| `preco_alvo_brl` | Opcional. Preço total para todos os adultos abaixo do qual você quer ser avisado sempre. |
| `ativo` | `nao` pausa a pesquisa sem apagar a linha. |

**Para incluir um destino novo, basta uma linha nova** e um pull request. O código não muda.

## Quando um alerta dispara

Só quando o melhor preço da execução:

1. fica abaixo do seu `preco_alvo_brl`; ou
2. é o menor já visto pelo monitor, com pelo menos 3% de folga; ou
3. caiu 8% ou mais desde a execução anterior.

A primeira execução só registra a linha de base. Se já avisou um preço igual ou menor nas últimas 12 h, não avisa de novo. Uma vez por dia (9 h de Brasília) chega um resumo com o melhor preço de cada destino.

## Dados reais e simulados nunca se misturam

Cada preço tem `tipo_dado`: `cache` (Travelpayouts, real, visto nas últimas 48 h), `ao_vivo` (Duffel, real, agora) ou `simulado` (inventado para teste). Preço simulado só é comparado com simulado, fica numa pasta separada (`simulado/`) e o alerta diz "SIMULADO, NÃO É PREÇO REAL".

## Custos

| Item | Custo |
|---|---|
| GitHub Actions | R$ 0. Cerca de 240 minutos por mês, dentro dos 2.000 gratuitos do repositório privado. |
| Travelpayouts | R$ 0. |
| Telegram e e-mail (Gmail) | R$ 0. |
| Câmbio (Banco Central, PTAX) | R$ 0, sem cadastro. Só é usado com a Duffel. |
| Duffel (opcional) | **Pago**: US$ 0,005 por busca para quem não emite passagens por ela. O monitor só usa para confirmar alertas, no máximo 3 buscas por execução. Pior caso: 3 × 8 × 30 = 720 buscas, **cerca de US$ 3,60 por mês**. Só liga se você cadastrar `DUFFEL_TOKEN`. |

## Limitações

- Travelpayouts mostra preços que outros usuários encontraram recentemente. Em rotas pouco buscadas (GRU→Punta Cana, Cartagena, San Andrés) muitas vezes não há preço nas datas exatas. Nesse caso o monitor faz um **plano B**: pede o mês inteiro, com conexão, e aceita datas até 3 dias antes ou depois das pedidas. O resumo e o alerta avisam "datas próximas às pedidas". Se nem assim houver preço, aparece "sem preço no cache".
- O preço do Travelpayouts é por adulto e multiplicamos por 2. Não diz se inclui bagagem: confira no site antes de comprar.
- Os horários do agendamento do GitHub podem atrasar alguns minutos em horários de pico.
- Este monitor ainda não cruza com os alertas do Google da Fase 1 nem pesquisa hospedagem. Isso vem nos próximos PRs.

## Como ligar (passo a passo)

1. **Travelpayouts (fonte principal, grátis).** Crie a conta em travelpayouts.com. No painel, abra *Profile → API token* (ou *Tools → API*) e copie o token. Se a primeira execução der erro de acesso, peça a liberação da Data API no suporte deles.
2. **Telegram (alertas no celular, grátis).** No Telegram, fale com **@BotFather**, envie `/newbot`, escolha um nome e copie o token. Mande um "oi" para o seu bot novo. Abra no navegador `https://api.telegram.org/bot<TOKEN>/getUpdates` e copie o número em `"chat":{"id": ...}`.
3. **E-mail (opcional).** No Gmail, ative a verificação em duas etapas e crie uma *senha de app* em myaccount.google.com → Segurança → Senhas de app.
4. **Cadastre os segredos no GitHub.** No repositório: *Settings → Secrets and variables → Actions → New repository secret*. Nomes: `TRAVELPAYOUTS_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` e, se quiser e-mail, `SMTP_USUARIO` (seu Gmail), `SMTP_SENHA` (a senha de app) e `EMAIL_ALERTAS_PARA`. Os segredos nunca aparecem no código nem nos registros.
5. **Teste sem risco.** Aba *Actions → Monitor de voos → Run workflow*, marque *simular*. Deve chegar no Telegram um resumo marcado SIMULADO.
6. **Teste real.** *Run workflow* de novo, sem *simular*. Chega o resumo com preços reais.
7. **Ligue o agendamento.** *Settings → Secrets and variables → Actions → Variables → New repository variable*: `MONITOR_ATIVO` = `sim`.

Opcional, depois: `DUFFEL_TOKEN` (segredo) para confirmar alertas ao vivo, e a variável `DUFFEL_MAX_BUSCAS` para mudar o limite.

## Como desligar ou reverter

- **Pausar:** mude a variável `MONITOR_ATIVO` para `nao`. Efeito imediato.
- **Pausar um destino:** `ativo = nao` na linha de `config/consultas.csv`.
- **Remover tudo:** reverter o merge deste PR e apagar o ramo `dados-monitor`. Os alertas do Google e a Fase 1 continuam intactos.
