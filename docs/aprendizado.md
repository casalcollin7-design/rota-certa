# Guia de aprendizado

Cada parte do projeto ensina algo. Sugestão de leitura, nesta ordem:

1. **`config/monitoramentos.csv`: dados como configuração.** Um destino novo é uma linha nova, sem mexer no código. É o princípio do "cadastro dinâmico" do master prompt.
2. **`src/flight_intelligence/ingest/google_alertas.py`: Python e expressões regulares.** Veja como `re.compile(...)` encontra "R$ 6.186 (de R$ 5.655)" no texto do e-mail e como `@dataclass` organiza cada observação.
3. **`resolver_ambiguos`: raciocínio de engenharia de dados.** O assunto "voo para Buenos Aires" não diz qual dos dois rastreamentos é. A solução segue a corrente de preços: o preço anterior de um alerta é o preço atual do alerta anterior do mesmo rastreamento.
4. **`tests/`: testes automáticos.** Cada teste é um exemplo real com a resposta esperada. Rode `pytest` e veja tudo passar; depois mude um número no código e veja o teste falhar.
5. **`scripts/analise_historico.py`: pandas e estatística.** `groupby` agrupa por rastreamento; `median` e `quantile(0.25)` calculam mediana e percentil 25.
6. **`.github/workflows/testes.yml`: GitHub Actions.** A cada pull request, o GitHub roda os testes sozinho num computador na nuvem.

7. **`src/flight_intelligence/monitor/regras.py`: regras como funções puras.** Recebem números e devolvem "alerta ou não", sem internet nem arquivos. Por isso os testes em `tests/test_monitor.py` cobrem cada regra com poucos números.
8. **`src/flight_intelligence/fontes/`: um formato comum (`Cotacao`) para várias fontes.** Trocar ou somar fontes não muda as regras. Nos testes, a função que faz o pedido HTTP é trocada por uma falsa (isso se chama *injeção de dependência*).
9. **`.github/workflows/monitor.yml`: agendamento com `cron`.** `17 */3 * * *` quer dizer "no minuto 17, a cada 3 horas". Os segredos entram por `secrets.*` e nunca ficam no código.

10. **`app/src/lib/dados.ts`: a mesma análise em TypeScript.** `serieDaConsulta` faz o que um `GROUP BY coletado_em` com `MIN(preco)` faria em SQL: agrupa por execução e fica com o menor preço. Compare com `scripts/analise_historico.py`.
11. **`app/worker/index.ts`: um servidor em poucas linhas.** Cada `if (rota === ...)` é um "endereço" da API. Veja como o servidor confere a sessão antes de qualquer coisa e só libera uma lista fechada de ações.
12. **`app/worker/sessao.ts`: assinatura digital (HMAC).** O cookie leva "quem é você" em texto aberto, mais uma assinatura que só o servidor sabe calcular. Mudar uma letra do cookie invalida a assinatura; o teste `app/tests/sessao.test.ts` mostra isso.
13. **`app/tests/worker.test.ts`: testar sem internet.** O `fetch` é trocado por uma imitação do GitHub, como a injeção de dependência do item 8. Rode `cd app && npm test`.

Próximo passo de SQL (Fase 2): carregar `observacoes_preco.csv` numa tabela PostgreSQL e refazer a análise com `SELECT ... GROUP BY`.
