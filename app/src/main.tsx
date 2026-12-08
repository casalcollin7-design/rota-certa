import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "./estilo.css";
import { App } from "./App";

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Atualização do app instalado: quando uma versão nova é publicada, o celular baixa em
// segundo plano. Aqui o app (1) confere se há versão nova sempre que volta para a tela e
// (2) recarrega sozinho uma vez quando a versão nova assume, para você não ficar na antiga.
if ("serviceWorker" in navigator) {
  const tinhaVersao = Boolean(navigator.serviceWorker.controller); // na 1ª instalação não recarrega
  let recarregou = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!tinhaVersao || recarregou) return;
    recarregou = true;
    location.reload();
  });
  const conferir = () => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && conferir());
  setInterval(conferir, 30 * 60_000);
}
