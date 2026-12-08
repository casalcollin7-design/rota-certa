/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// O app é só arquivos estáticos (HTML, JS, CSS). Não existe servidor próprio:
// os dados vêm da API do GitHub, com o token que você guarda no seu aparelho.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icone.svg", "icone-180.png"],
      // Ícones gerados a partir de app/icones/*.svg (ver app/icones/LEIAME.md).
      manifest: {
        name: "Rota Certa",
        short_name: "Rota Certa",
        description: "Seus voos monitorados, histórico de preços e o botão Monitorar agora.",
        lang: "pt-BR",
        start_url: "/",
        display: "standalone",
        background_color: "#EEF4F1",
        theme_color: "#0B3B3C",
        icons: [
          // "any": só a marca, sem fundo. É o que o Android mostra na tela de abertura,
          // centralizado sobre background_color (o mesmo fundo claro do app).
          { src: "icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          // "maskable": fundo cheio na MESMA cor do background_color. O Android usa este ícone na
          // abertura (recortado em círculo/quadrado arredondado); com o fundo igual, o recorte some
          // e só a marca aparece. Também é o ícone da tela inicial.
          { src: "icone-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "icone-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Guarda só o próprio app para abrir offline. Respostas da API do GitHub
        // nunca são guardadas pelo service worker (podem conter dados privados).
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,json}"],
        navigateFallback: "/index.html",
        // /api/... são do servidor (login, dados): nunca respondidas pelo cache do app.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  test: { environment: "node" },
});
