# Ícones do Rota Certa

Fontes (edite aqui, não nos PNG):

- `marca.svg`: só o avião + rastro, fundo transparente. Gera `public/icone-192.png` e `public/icone-512.png` (purpose "any", usado no computador).
- `maskable.svg`: fundo cheio #EEF4F1 (igual ao `background_color` do manifest), marca dentro da zona segura (círculo central de 80%). Gera `public/icone-maskable-*.png` e `public/icone-180.png` (iPhone).
  O Android usa o ícone maskable na tela de abertura, recortado. Por isso o fundo dele precisa ser da mesma cor do `background_color`: assim o recorte fica invisível. Se mudar um, mude o outro.
- `public/icone.svg`: ícone da aba do navegador.

Para regenerar, abra o SVG no navegador e exporte no tamanho certo, ou use Playwright (`page.screenshot({ omitBackground: true })`) com o SVG na largura/altura desejada.
