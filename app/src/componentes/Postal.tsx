import { useEffect, useState } from "react";
import { type Foto, foto as buscarFoto, type Periodo } from "../lib/api";
import { dataCurta, reais } from "../lib/formato";
import { emReais } from "../lib/links";

// Fotos já buscadas: na memória e no aparelho (7 dias), para não pedir de novo a cada abertura.
const memoria = new Map<string, Foto | null>();
const CHAVE = (nome: string) => `rota-certa:foto4:${nome.toLowerCase()}`;
const SETE_DIAS = 7 * 86400_000;

function useFoto(nome: string, pais: string, ligado: boolean): Foto | null {
  const [f, setF] = useState<Foto | null>(() => memoria.get(nome) ?? null);
  useEffect(() => {
    if (!ligado || !nome || nome.length === 3) return; // sem nome de cidade (só o código), fica a arte
    if (memoria.has(nome)) return setF(memoria.get(nome)!);
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE(nome)) ?? "null") as { em: number; foto: Foto | null } | null;
      // "Sem foto" fica guardado só 1 dia, para tentar de novo logo.
      if (salvo && Date.now() - salvo.em < (salvo.foto ? SETE_DIAS : 86400_000)) {
        memoria.set(nome, salvo.foto);
        return setF(salvo.foto);
      }
    } catch { /* sem armazenamento: busca de novo */ }
    let vivo = true;
    buscarFoto(nome, pais)
      .then((r) => {
        memoria.set(nome, r);
        try { localStorage.setItem(CHAVE(nome), JSON.stringify({ em: Date.now(), foto: r })); } catch { /* ok */ }
        if (vivo) setF(r);
      })
      .catch(() => undefined);
    return () => { vivo = false; };
  }, [nome, pais, ligado]);
  return f;
}

// Arte desenhada para quando não há foto: cores tiradas do código do destino, sol e morros.
const PALETAS = [
  ["#0E7C66", "#0B3B3C", "#F2B705"], ["#1F6F8B", "#0B3B3C", "#FFD36B"], ["#B4556B", "#4A1F3A", "#FFC46B"],
  ["#3E7CB1", "#173A5E", "#F7E08A"], ["#7A9A3A", "#2F4A1E", "#F2B705"], ["#D9704A", "#5A2416", "#FFE29A"],
];
function Arte({ codigo }: { codigo: string }) {
  const n = [...codigo].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const [a, b, sol] = PALETAS[n % PALETAS.length];
  const x = 60 + (n % 5) * 35;
  const id = `g-${codigo}`;
  return (
    <svg className="postal-arte" viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient></defs>
      <rect width="300" height="200" fill={`url(#${id})`} />
      <circle cx={x} cy="70" r="30" fill={sol} />
      <path d="M0 150 L50 118 L85 135 L135 100 L180 132 L230 110 L300 140 V200 H0Z" fill={b} opacity=".55" />
      <path d="M-10 60 Q110 55 170 0" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}

const intervalo = (p: Periodo) => `${dataCurta(p.ida)} a ${dataCurta(p.volta)}`;

export interface PropsPostal {
  nome: string;
  pais?: string; // ajuda a achar a cidade certa (Cartagena da Colômbia, não da Espanha)
  codigo: string;
  rota: string;
  periodo: Periodo | null;
  outros: Periodo[];
  adultos: number;
  simulado: boolean;
  carregando: boolean;
  demo: boolean;
  destaque?: boolean;
  pequeno?: boolean;
  semPreco?: string;
  pesquisa?: { texto: string; preco: number; simulado: boolean };
  aoTocar: () => void;
  rotuloToque: string;
}

/** Um cartão-postal: foto da cidade em cima; no verso, o período mais barato e o preço. */
export function Postal(p: PropsPostal) {
  const achada = useFoto(p.nome, p.pais ?? "", !p.demo);
  // Se a foto não carregar (link quebrado, internet fraca, Wikimedia fora do ar), volta para a
  // arte desenhada em vez de deixar um quadro vazio. Tenta de novo quando a foto mudar.
  const [falhou, setFalhou] = useState("");
  const f = achada && falhou !== achada.url ? achada : null;
  const per = p.periodo;
  const total = per ? per.preco * p.adultos : null;
  return (
    <article className={`postal${p.pequeno ? " postal-pequeno" : ""}${p.destaque ? " postal-destaque" : ""}`}>
      <div className="postal-foto" onClick={p.aoTocar}>
        {f ? <img src={f.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFalhou(f.url)} /> : <Arte codigo={p.codigo} />}
        <span className="postal-carimbo" aria-hidden="true">{p.codigo}</span>
        {p.destaque && <span className="postal-tag">★ Mais barato agora</span>}
        <div className="postal-titulo">
          <h3>{p.nome}</h3>
          <span>{p.rota}</span>
        </div>
        {f && (
          <a className="postal-credito" href={f.pagina} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
            Foto: {f.autor} · {f.licenca}
          </a>
        )}
      </div>
      <div className="postal-verso">
        {per ? (
          <>
            <p className="postal-rotulo">Período mais barato</p>
            <p className="postal-datas">{intervalo(per)}{per.escalas === 0 ? " · direto" : ""}</p>
            <p className={`postal-preco${p.simulado ? " preco-simulado" : ""}`}>
              {reais(total)}
              <small>{p.adultos > 1 ? ` para ${p.adultos} · ${reais(per.preco)} por pessoa` : " por pessoa"}</small>
            </p>
            {p.outros.length > 0 && (
              <p className="postal-outros">
                Também: {p.outros.map((o) => `${intervalo(o)} por ${reais(o.preco * p.adultos)}`).join("; ")}
              </p>
            )}
          </>
        ) : (
          <p className="postal-datas postal-sem">
            {p.carregando ? "Procurando o período mais barato…" : p.semPreco ?? "Sem preço em cache para esta rota agora."}
          </p>
        )}
        {p.pesquisa && (
          <p className="postal-pesquisa">
            {p.pesquisa.texto}: <strong className={p.pesquisa.simulado ? "preco-simulado" : ""}>{reais(p.pesquisa.preco)}</strong>
          </p>
        )}
        <div className="postal-acoes">
          {per?.link && !p.simulado ? (
            <a className="botao postal-botao" href={emReais(per.link, per.ida, per.volta)} target="_blank" rel="noopener noreferrer">Ver em reais</a>
          ) : null}
          <button className={`botao postal-botao${per?.link && !p.simulado ? " botao-claro" : ""}`} onClick={p.aoTocar} aria-label={p.rotuloToque}>
            {p.pequeno ? "Vigiar" : "Editar pesquisa"}
          </button>
        </div>
      </div>
    </article>
  );
}
