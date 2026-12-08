// Lista de aeroportos para a busca por cidade. Os dados ficam em public/aeroportos.json,
// gerado por scripts/gerar_aeroportos.py a partir da base aberta OurAirports.
import { useEffect, useState } from "react";

/** [iata, nome, cidade, país (ISO), porte 1-3, texto extra para busca] */
export type Aeroporto = [string, string, string, string, number, string];
/** [código da cidade, nome, país, aeroportos que o código cobre] */
export type Cidade = [string, string, string, string[]];

export interface Base {
  aeroportos: Aeroporto[];
  cidades: Cidade[];
}

export interface Opcao {
  tipo: "aeroporto" | "cidade";
  codigo: string;
  titulo: string;
  detalhe: string;
}

/** Minúsculas, sem acento e sem pontuação: "São Paulo" e "sao paulo" viram o mesmo texto. */
export function normalizar(t: string): string {
  return t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

let nomesPais: Intl.DisplayNames | null = null;
export function nomePais(iso: string): string {
  try {
    nomesPais ??= new Intl.DisplayNames(["pt-BR"], { type: "region" });
    return nomesPais.of(iso) ?? iso;
  } catch {
    return iso;
  }
}

function indexar(base: Base) {
  const porCodigo = new Map(base.aeroportos.map((a) => [a[0], a]));
  const aeroportos = base.aeroportos.map((a) => ({
    a,
    cidade: normalizar(a[2]),
    resto: normalizar(`${a[1]} ${a[5]} ${nomePais(a[3])}`),
  }));
  const cidades = base.cidades.map((c) => ({ c, nome: normalizar(c[1]) }));
  return { porCodigo, aeroportos, cidades };
}
const indices = new WeakMap<Base, ReturnType<typeof indexar>>();
const indice = (base: Base) => {
  let i = indices.get(base);
  if (!i) indices.set(base, (i = indexar(base)));
  return i;
};

const contemPalavra = (texto: string, q: string) => texto.startsWith(q) || texto.includes(" " + q);

/** Procura por código, cidade ou nome do aeroporto. Cidades com vários aeroportos vêm primeiro. */
export function buscar(base: Base, texto: string, limite = 8): Opcao[] {
  const q = normalizar(texto);
  if (q.length < 2) return [];
  const Q = q.toUpperCase();
  const palavras = q.split(" ");
  const { porCodigo, aeroportos, cidades } = indice(base);
  const pontos = new Map<string, { o: Opcao; p: number }>();
  const pontuar = (o: Opcao, p: number) => {
    const chave = `${o.tipo}:${o.codigo}`;
    if ((pontos.get(chave)?.p ?? -1) < p) pontos.set(chave, { o, p });
  };

  for (const { c, nome } of cidades) {
    let p = 0;
    if (c[0] === Q) p = 120;
    else if (nome.startsWith(q)) p = 100;
    else if (contemPalavra(nome, q)) p = 90;
    if (!p) continue;
    pontuar(opcaoCidade(c), p);
    // Os aeroportos da cidade vêm logo abaixo dela, mesmo os de outro município (Viracopos).
    c[3].forEach((iata, i) => {
      const a = porCodigo.get(iata);
      if (a) pontuar(opcaoAeroporto(a), p - 1 - i * 0.01);
    });
  }

  for (const { a, cidade, resto } of aeroportos) {
    let p = 0;
    if (a[0] === Q) p = 110;
    else if (cidade === q) p = 70;
    else if (cidade.startsWith(q)) p = 60;
    else if (contemPalavra(cidade, q)) p = 50;
    else if (contemPalavra(resto, q)) p = 35;
    else if (palavras.length > 1 && palavras.every((w) => contemPalavra(`${cidade} ${resto}`, w))) p = 30;
    if (p) pontuar(opcaoAeroporto(a), p + a[4] * 3);
  }

  return [...pontos.values()].sort((x, y) => y.p - x.p).slice(0, limite).map((x) => x.o);
}

function opcaoAeroporto(a: Aeroporto): Opcao {
  return { tipo: "aeroporto", codigo: a[0], titulo: a[1], detalhe: `${a[2]}, ${nomePais(a[3])}` };
}
function opcaoCidade(c: Cidade): Opcao {
  return { tipo: "cidade", codigo: c[0], titulo: `${c[1]}: todos os aeroportos`, detalhe: `${c[3].join(", ")} · ${nomePais(c[2])}` };
}

/** Descreve um código já escolhido (aeroporto ou cidade), ou null se não for conhecido. */
export function descrever(base: Base, codigo: string): Opcao | null {
  const c = base.cidades.find((x) => x[0] === codigo);
  if (c) return opcaoCidade(c);
  const a = indice(base).porCodigo.get(codigo);
  return a ? opcaoAeroporto(a) : null;
}

/** Nome curto da cidade de um código (ex.: GRU → São Paulo). Devolve o próprio código se não souber. */
export function cidadeDe(base: Base | null, codigo: string): string {
  if (!base) return codigo;
  const c = base.cidades.find((x) => x[0] === codigo);
  if (c) return c[1];
  return indice(base).porCodigo.get(codigo)?.[2] || codigo;
}

/** Nome do país de um código (ex.: CTG → Colômbia). "" se não souber. */
export function paisDe(base: Base | null, codigo: string): string {
  if (!base) return "";
  const iso = base.cidades.find((x) => x[0] === codigo)?.[2] ?? indice(base).porCodigo.get(codigo)?.[3];
  return iso ? nomePais(iso) : "";
}

let carregando: Promise<Base | null> | null = null;
export function carregarBase(): Promise<Base | null> {
  carregando ??= fetch("/aeroportos.json")
    .then((r) => (r.ok ? (r.json() as Promise<Base>) : null))
    .catch(() => null)
    .then((b) => {
      if (!b) carregando = null; // tenta de novo na próxima vez
      return b;
    });
  return carregando;
}

/** A lista de aeroportos, ou null enquanto carrega (ou se não carregou: aí o app aceita o código digitado). */
export function useAeroportos(): Base | null {
  const [base, setBase] = useState<Base | null>(null);
  useEffect(() => {
    let vivo = true;
    carregarBase().then((b) => vivo && setBase(b));
    return () => { vivo = false; };
  }, []);
  return base;
}
