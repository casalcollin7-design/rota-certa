import { useCallback, useEffect, useState } from "react";
import { dados as buscarDados, ErroApi, sessao as buscarSessao, type Sessao } from "./lib/api";
import type { Dados } from "./lib/dados";
import { dadosDemonstracao } from "./lib/demo";
import { Painel } from "./telas/Painel";
import { Pesquisa } from "./telas/Pesquisa";
import { Historico } from "./telas/Historico";
import { Monitor } from "./telas/Monitor";
import { Conta } from "./telas/Conta";
import { Entrada } from "./telas/Entrada";
import { Abertura } from "./componentes/Abertura";
import { nomeExibido } from "./lib/nome";

export type Tela = "painel" | "pesquisa" | "historico" | "monitor" | "conta";

const ABAS: { id: Tela; nome: string }[] = [
  { id: "painel", nome: "Painel" },
  { id: "pesquisa", nome: "Pesquisar" },
  { id: "historico", nome: "Histórico" },
  { id: "monitor", nome: "Monitor" },
];

type Estado =
  | { fase: "verificando" }
  | { fase: "fora"; motivo?: string }
  | { fase: "dentro"; sessao: Sessao | null }; // sessao null = demonstração

export function App() {
  const [estado, setEstado] = useState<Estado>({ fase: "verificando" });
  const [tela, setTela] = useState<Tela>(() => (location.hash.slice(1) as Tela) || "painel");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [, setVersaoNome] = useState(0); // muda quando você edita o nome, para o topo atualizar

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const login = p.get("login");
    if (login) history.replaceState(null, "", location.pathname + location.hash);
    if (p.get("demo") === "1") {
      setEstado({ fase: "dentro", sessao: null });
      return;
    }
    buscarSessao()
      .then((s) => setEstado({ fase: "dentro", sessao: s }))
      .catch((e) =>
        setEstado({
          fase: "fora",
          motivo:
            login === "negado" ? "Esta conta do GitHub não tem acesso a este app."
            : login === "falha" ? "O login não terminou. Tente de novo."
            : e instanceof ErroApi && e.status !== 401 ? e.message : undefined,
        }),
      );
  }, []);

  const carregar = useCallback(async () => {
    if (estado.fase !== "dentro") return;
    if (!estado.sessao) {
      setDados(dadosDemonstracao());
      return;
    }
    setAtualizando(true);
    setErro(null);
    try {
      setDados(await buscarDados());
    } catch (e) {
      if (e instanceof ErroApi && e.status === 401) setEstado({ fase: "fora", motivo: "Sua sessão terminou. Entre de novo." });
      else setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setAtualizando(false);
    }
  }, [estado]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const ir = (t: Tela) => {
    setTela(t);
    history.replaceState(null, "", `#${t}`);
    window.scrollTo(0, 0);
  };

  if (estado.fase === "verificando") return <Abertura mensagem="Abrindo…" />;
  if (estado.fase === "fora")
    return <Entrada motivo={estado.motivo} demonstrar={() => setEstado({ fase: "dentro", sessao: null })} />;

  const demo = !estado.sessao;
  // Primeira carga: segue na abertura até os dados chegarem (em vez de um app vazio com texto apagado).
  if (!dados && !erro && tela !== "conta") return <Abertura mensagem="Buscando seus voos…" />;
  return (
    <div className="app">
      <header className="topo">
        <span className="marca">
          <svg viewBox="0 0 512 512" aria-hidden="true">
            <g transform="translate(-16 13)">
              <path className="marca-rastro" d="M80 430 Q200 425 255 290" />
              <g transform="translate(190 50) scale(11) rotate(45 12 12)">
                <path fill="currentColor" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
              </g>
            </g>
          </svg>
          Rota Certa
        </span>
        <button className="topo-conta" onClick={() => ir("conta")} aria-current={tela === "conta" ? "page" : undefined}>
          {demo ? "Demonstração" : nomeExibido(estado.sessao!)}
        </button>
      </header>
      {demo && (
        <p className="faixa-demo" role="note">
          Demonstração: todos os preços aqui são inventados. Entre com o GitHub para ver os seus dados.
        </p>
      )}
      <main className="conteudo">
        {erro && (
          <div className="aviso aviso-erro" role="alert">
            <p>{erro}</p>
            <button className="botao-texto" onClick={carregar}>Tentar de novo</button>
          </div>
        )}
        {dados && tela === "painel" && <Painel dados={dados} ir={ir} atualizar={carregar} atualizando={atualizando} nome={demo ? undefined : nomeExibido(estado.sessao!)} demo={demo} />}
        {dados && tela === "pesquisa" && <Pesquisa dados={dados} demo={demo} atualizar={carregar} />}
        {dados && tela === "historico" && <Historico dados={dados} />}
        {dados && tela === "monitor" && <Monitor dados={dados} demo={demo} aoTerminar={carregar} />}
        {tela === "conta" && (
          <Conta sessao={estado.sessao} aoMudarNome={() => setVersaoNome((v) => v + 1)} sair={() => { setDados(null); setEstado({ fase: "fora" }); }} />
        )}
      </main>
      <nav className="abas" aria-label="Telas">
        {ABAS.map((a) => (
          <button key={a.id} onClick={() => ir(a.id)} aria-current={tela === a.id ? "page" : undefined}>
            <Icone tela={a.id} />
            <span>{a.nome}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function Icone({ tela }: { tela: Tela }) {
  const p = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (tela) {
    case "painel":
      return <svg {...p}><path d="M4 6h16M4 12h10M4 18h13" /></svg>;
    case "pesquisa":
      return <svg {...p}><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></svg>;
    case "historico":
      return <svg {...p}><path d="M3 17l5-6 4 3 6-8 3 3" /></svg>;
    case "monitor":
      return <svg {...p}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>;
    default:
      return null;
  }
}
