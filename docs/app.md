# App no celular (Fase 3)

## O que é

Um app que abre no navegador do celular e pode ser instalado na tela inicial (PWA). Tem quatro telas:

| Tela | O que faz |
|---|---|
| **Painel** | Melhor preço atual de cada destino do monitor, se caiu ou subiu, o menor já visto, alertas enviados e o último alerta do Google Voos. |
| **Pesquisar** | Origem, destino e datas num **calendário de preços**: cada dia mostra o menor preço por pessoa (ida e volta) visto nas últimas 48 h, em verde (mais barato do mês), âmbar (médio) ou vermelho (mais caro). Ao tocar *Pesquisar e acompanhar*, o servidor grava a linha em `config/consultas.csv` direto no `main` (um commit, que dá para desfazer) e pede ao monitor o preço só dessa pesquisa; ele aparece na tela em cerca de 1 minuto. |
| **Histórico** | Gráfico e tabela de preço por rota, do monitor e dos alertas do Google, com mínimo e mediana. |
| **Monitor** | Botão **Monitorar agora**: dispara o workflow do GitHub e mostra o status real (na fila, rodando, concluído, falhou), com link para o registro. |

Todo número mostra de onde veio: *Real, visto nas últimas 48 h* (Travelpayouts), *Real, ao vivo* (Duffel), *Real, alerta do Google* ou **SIMULADO** (em magenta). O painel prefere sempre o dado real; só mostra simulado quando não existe nenhum preço real, e avisa.

Sem login dá para abrir uma **demonstração** com dados inventados (rotas de exemplo, todas marcadas como simuladas). Ela não usa nenhum dado seu.

## Como funciona

```
Celular (app)  ──►  Servidor do app (Cloudflare Worker)  ──►  API do GitHub
   │  cookie de sessão          │  token do repositório (segredo)     │
   │  (só "quem é você")        │  lista fechada de ações             ├─ lê config/ e data/ (ramo main)
   │                            │                                     ├─ lê o histórico (ramo dados-monitor)
   └─ nunca vê token nenhum     └─ login pelo GitHub (OAuth)          ├─ dispara o workflow do monitor
                                                                      └─ grava pesquisa nova (commit no main)
                                └─ calendário de preços ──►  Travelpayouts (grátis, cache de 48 h)
```

- **Login:** "Entrar com o GitHub". O servidor só aceita as contas em `LOGINS_PERMITIDOS`. O login não pede acesso a nenhum repositório; ele só confirma quem você é, e o token do login é descartado na hora.
- **Sessão:** um cookie `HttpOnly` e `Secure`, assinado pelo servidor, que vale 30 dias. O JavaScript da página não consegue lê-lo.
- **Acesso ao repositório:** só o servidor tem o token (`GITHUB_TOKEN`), guardado como segredo no Cloudflare. E o servidor só faz cinco coisas: ler os CSVs, listar execuções, disparar o monitor, acrescentar uma linha em `config/consultas.csv` e mostrar as informações do repositório. Para o calendário, consulta o Travelpayouts com o `TRAVELPAYOUTS_TOKEN` no cabeçalho (nunca na URL nem no navegador) e guarda a resposta por 6 h.
- **Proteções:** pedidos POST vindos de outro site são recusados; a página tem uma política de segurança (CSP) que só deixa conversar com o próprio servidor; o app guardado offline nunca guarda respostas com dados.
- **Pesquisa de preços:** continua sendo feita só pelo monitor no GitHub Actions. O app não chama Travelpayouts nem Duffel e não tem nenhuma chave de API.

O código está em `app/`: telas em `app/src/telas/`, contas e leitura de CSV em `app/src/lib/`, servidor em `app/worker/`, testes em `app/tests/`.

## Lista de aeroportos (busca por cidade)

Na Nova pesquisa você digita a cidade ("São Paulo") e escolhe o aeroporto na lista. O app guarda só o código de 3 letras (GRU, CGH...), como antes.

- **De onde vêm os dados:** da base aberta [OurAirports](https://ourairports.com/data/), que é de domínio público e gratuita. Entram só aeroportos com código IATA e voos regulares (cerca de 4 mil).
- **Onde ficam:** no arquivo `app/public/aeroportos.json`, que o app baixa uma vez e guarda para usar sem internet. Nenhum serviço externo é chamado durante a busca.
- **"Todos os aeroportos":** para algumas cidades (São Paulo, Rio, Buenos Aires, Nova York, Londres...) aparece o código da cidade (SAO, RIO, BUE...), que faz o monitor olhar todos os aeroportos dela juntos. A lista dessas cidades e os nomes em português ficam em `app/scripts/gerar_aeroportos.py`.
- **Como atualizar (de vez em quando, ex.: a cada 6 meses):** dentro da pasta `app/`, rode `python3 scripts/gerar_aeroportos.py` e abra um PR com o `aeroportos.json` novo.

## Custos

| Item | Custo |
|---|---|
| Cloudflare Workers (servidor e arquivos do app) | R$ 0 no plano gratuito: 100 mil pedidos por dia. O app usa algumas dezenas por dia. Não precisa de cartão. |
| GitHub OAuth App (login) | R$ 0 |
| Token do GitHub | R$ 0 |
| Cada "Monitorar agora" | cerca de 1 minuto de GitHub Actions, dentro dos 2.000 minutos gratuitos por mês |

O GitHub Pages não foi usado porque, em repositório privado, ele exige plano pago.

## Como publicar (passo a passo, uma vez só)

Pré-requisito: PRs 1, 2 e este com merge feito no `main`.

1. **Conta no Cloudflare.** Crie em dash.cloudflare.com (grátis, sem cartão).
2. **Criar o app no Cloudflare.** *Workers & Pages → Create application → Import a repository*. Autorize o Cloudflare a ver **só** o repositório `flight-intelligence`. Configure:
   - *Project name*: `flight-intelligence` (precisa ser igual ao `name` de `app/wrangler.toml`)
   - *Build command*: `npm run build`
   - *Deploy command*: `npx wrangler deploy`
   - *Path* / *Root directory*: `app`
   Depois do primeiro build, abra a aba **Domínios** (*Domains*) do app e **ligue a chave da linha Produção** (`flight-intelligence.SEU-SUBDOMINIO.workers.dev`). Em conta nova ela vem desligada e o app fica sem endereço. Deixe a linha *Visualizar* (*Preview*) desligada. Anote o endereço.
3. **OAuth App (o botão "Entrar com o GitHub").** No GitHub: *Settings → Developer settings → OAuth Apps → New OAuth App*.
   - *Homepage URL*: o endereço do passo 2
   - *Authorization callback URL*: o endereço do passo 2 + `/api/retorno`
   Copie o *Client ID* e gere um *Client secret*.
4. **Token do repositório.** No GitHub: *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*.
   - *Repository access*: **Only select repositories** → `flight-intelligence`
   - *Permissions*: **Actions**: Read and write; **Contents**: Read and write; **Pull requests**: Read and write (Metadata: Read entra sozinho)
   - *Expiration*: 1 ano (anote para renovar)
5. **Segredos no Cloudflare.** No app criado: *Settings → Variables and Secrets → Add*, tipo **Secret** (nunca *Text*):
   - `GITHUB_TOKEN`: o token do passo 4
   - `GITHUB_CLIENT_ID` e `GITHUB_CLIENT_SECRET`: do passo 3
   - `SESSION_SECRET`: um texto aleatório com 40 caracteres ou mais (por exemplo, gere uma senha longa no seu gerenciador de senhas)
   - `TRAVELPAYOUTS_TOKEN` (opcional): o mesmo token do Travelpayouts que o monitor usa. Liga os preços do calendário; sem ele, o calendário funciona sem preços e avisa.
6. **Abra o endereço no celular**, toque em *Entrar com o GitHub* e instale: no iPhone, Safari → Compartilhar → Adicionar à Tela de Início; no Android, Chrome → menu → Instalar app.

Depois disso, cada merge no `main` publica a versão nova sozinho. Os segredos continuam valendo entre as publicações.

**Se um segredo vazar** (por exemplo, colado num chat): gere outro no GitHub (token ou client secret), revogue o antigo e troque o valor no Cloudflare.

`REPOSITORIO`, `LOGINS_PERMITIDOS` e os ramos ficam em `app/wrangler.toml` (não são segredos). Para dar acesso a mais alguém, acrescente o login do GitHub em `LOGINS_PERMITIDOS`, separado por vírgula.

## Renovar o token

O token do passo 4 vence no prazo escolhido ao criá-lo (use 1 ano). Uns 45 dias antes, o app mostra um aviso no Painel. Para renovar, sem pressa e sem perder nada:

1. No GitHub, abra *Settings → Developer settings → Personal access tokens → Fine-grained tokens*, toque no token do app e use **Regenerate token** (mesmas permissões, novo prazo de 1 ano). O app não abre pull requests desde a versão que salva direto, então a permissão **Pull requests** pode ficar em *No access*.
2. Copie o token novo (ele só aparece uma vez) e, no Cloudflare, troque o valor do segredo `GITHUB_TOKEN` (*Settings → Variables and Secrets*, lápis ao lado do nome). Não precisa publicar de novo.
3. Feche e abra o app: o aviso some.

## Rodar no seu computador

```bash
cd app
npm ci
npm test          # testes (sem internet)
npm run dev       # abre o app em http://localhost:5173 (use a demonstração; não há servidor)
```

Para testar com o servidor: crie `app/.dev.vars` (está no `.gitignore`) com as mesmas variáveis do passo 5 e rode `npm run build && npx wrangler dev`.

## Como desligar ou reverter

- **Bloquear o acesso na hora:** revogue o token do passo 4 no GitHub. O app para de ler e de disparar qualquer coisa.
- **Sair de um celular perdido:** troque o `SESSION_SECRET` no Cloudflare. Todas as sessões deixam de valer.
- **Tirar o app do ar:** no Cloudflare, *Settings → Delete* no Worker.
- **Remover o código:** reverter o merge deste PR. O monitor, o histórico e os alertas continuam funcionando sem o app.

## Limitações desta primeira versão

- Os preços do calendário e o preço que aparece depois de salvar são de cache (até 48 h, dado grátis do Travelpayouts). Rotas pouco pesquisadas podem ficar sem preço em alguns dias. Preço ao vivo depende de uma fonte paga (Duffel), ainda não ligada.
- Se o monitor já estiver rodando quando você salva, a busca rápida pode ser cancelada pelo GitHub; a pesquisa fica salva e entra na próxima execução.
- Sem o token do Travelpayouts, o monitor só tem dados simulados, e o painel avisa isso.
- Hospedagens aparecem só no Histórico (alertas do Google). Cruzar voo com hotel e a descoberta de alternativas ficam para as próximas fases.
