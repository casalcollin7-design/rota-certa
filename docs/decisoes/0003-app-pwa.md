# 0003: App no celular com servidor pequeno e login pelo GitHub

**Data:** 2026-12-04. **Status:** proposta (PR em revisão).

## Contexto

O dono quer usar o Flight Intelligence pelo celular: ver o painel, o histórico, cadastrar pesquisas e apertar "Monitorar agora". O repositório é privado, e as regras do projeto dizem que segredos nunca ficam no navegador e que nada pago entra sem aprovação.

## Decisão

- **PWA em React + TypeScript + Vite** na pasta `app/`. Sem banco de dados por enquanto: os CSVs do repositório continuam sendo a fonte.
- **Servidor em Cloudflare Workers** (plano gratuito) que serve o app e guarda o token do repositório. O dono escolheu esta opção em vez de colar um token pessoal no celular, para que perder o aparelho não exponha o repositório.
- **Login pelo GitHub (OAuth) sem escopo**, só para identidade, com lista de contas permitidas. O token de login é descartado.
- **Lista fechada de ações no servidor**: ler dados, listar e disparar o monitor, abrir PR em `config/consultas.csv`.
- **Nova pesquisa por pull request**: o cadastro continua sendo `config/consultas.csv`, então o app não cria uma segunda fonte de verdade.

## Alternativas consideradas

- *Token pessoal guardado no celular*: mais simples, mas o token ficaria no navegador.
- *GitHub Pages*: exige plano pago para repositório privado.
- *Supabase/PostgreSQL agora*: desnecessário enquanto os dados cabem em CSV; fica para quando o histórico crescer.

## Consequências

- Custo zero. Uma conta nova (Cloudflare) e dois cadastros no GitHub (OAuth App e token).
- O token precisa ser renovado na data de expiração escolhida.
- Reverter é simples: apagar o Worker ou reverter o PR. Nada do monitor depende do app.
