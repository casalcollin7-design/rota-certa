// Cartões-postais da tela inicial: o período mais barato de cada destino, as sugestões
// de destinos novos e a foto de cada cidade.
//
// Preços: Travelpayouts / Aviasales Data API (gratuita), os mesmos preços em CACHE do
// calendário: os menores que viajantes encontraram nas últimas 48 h. Não é preço ao vivo.
// - prices_for_dates sem data: as passagens mais baratas para a rota nos próximos meses.
// - city-directions: destinos populares saindo de uma cidade, com o menor preço de cada um.
// Fotos: Wikipédia em português (imagem principal do artigo, só com licença livre) e
// crédito do autor e da licença vindos do Wikimedia Commons.

import { mesSeguinte } from "./calendario";

export const URL_DATAS = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
export const URL_POPULARES = "https://api.travelpayouts.com/v1/city-directions";

export interface Periodo {
  preco: number; // por pessoa, ida e volta, em reais
  ida: string; // AAAA-MM-DD
  volta: string;
  escalas: number; // somando ida e volta
  companhia: string;
  link: string; // página da oferta na Aviasales ("" se não veio)
}

export interface Postal {
  melhor: Periodo | null;
  outros: Periodo[]; // o mais barato de outros meses, para mostrar alternativas
}

export interface Descoberta extends Periodo {
  destino: string;
}

const IATA = /^[A-Z]{3}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const DIA_MS = 86_400_000;

export const validarIata = (c: string) => IATA.test(c);

function diasEntre(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / DIA_MS);
}

/** Só viagens que fazem sentido: ida daqui a pelo menos 3 dias, de 2 a 30 noites. */
export function periodoValido(p: Periodo, hoje: string): boolean {
  if (!DIA.test(p.ida) || !DIA.test(p.volta) || !(p.preco > 0)) return false;
  const noites = diasEntre(p.ida, p.volta);
  return diasEntre(hoje, p.ida) >= 3 && noites >= 2 && noites <= 30;
}

function paraPeriodo(item: Record<string, unknown>): Periodo {
  const link = String(item.link ?? "");
  return {
    preco: Number(item.price ?? item.value),
    ida: String(item.departure_at ?? "").slice(0, 10),
    volta: String(item.return_at ?? "").slice(0, 10),
    escalas: Number(item.transfers ?? 0) + Number(item.return_transfers ?? 0),
    companhia: String(item.airline ?? ""),
    link: link ? (link.startsWith("http") ? link : `https://www.aviasales.com${link}`) : "",
  };
}

/** Escolhe o período mais barato e, para comparar, o mais barato de até 2 outros meses. */
export function resumirPeriodos(periodos: Periodo[], hoje: string): Postal {
  const bons = periodos.filter((p) => periodoValido(p, hoje)).sort((a, b) => a.preco - b.preco);
  const melhor = bons[0] ?? null;
  const outros: Periodo[] = [];
  const meses = new Set(melhor ? [melhor.ida.slice(0, 7)] : []);
  for (const p of bons) {
    if (outros.length >= 2) break;
    if (meses.has(p.ida.slice(0, 7))) continue;
    meses.add(p.ida.slice(0, 7));
    outros.push(p);
  }
  return { melhor, outros };
}

export function montarUrlDatas(origem: string, destino: string, mesIda?: string): string {
  const q = new URLSearchParams({
    origin: origem, destination: destino, one_way: "false", direct: "false",
    currency: "brl", market: "br", sorting: "price", unique: "false", limit: "100", page: "1",
  });
  if (mesIda) q.set("departure_at", mesIda);
  return `${URL_DATAS}?${q}`;
}

type Http = typeof fetch;

async function pedirTp(http: Http, token: string, url: string): Promise<Record<string, unknown>> {
  const resp = await http(url, { headers: { "X-Access-Token": token, Accept: "application/json", "User-Agent": "flight-intelligence-app" } });
  if (resp.status === 401 || resp.status === 403)
    throw new Error("O Travelpayouts recusou a chave TRAVELPAYOUTS_TOKEN do servidor. Confira o segredo no Cloudflare.");
  if (resp.status === 429) throw new Error("Muitas consultas seguidas ao Travelpayouts. Tente de novo em 1 minuto.");
  if (!resp.ok) throw new Error(`Erro ${resp.status} do Travelpayouts.`);
  const corpo = (await resp.json()) as Record<string, unknown>;
  if (corpo.success === false) throw new Error(`O Travelpayouts recusou o pedido${corpo.error ? `: ${corpo.error}` : "."}`);
  return corpo;
}

/**
 * Períodos mais baratos de uma rota. Pede sem data (os mais baratos de todos) e também
 * os próximos 3 meses, porque a lista "sem data" às vezes só traz um mês.
 */
export async function buscarPostal(token: string, origem: string, destino: string, hoje: string, http: Http = fetch): Promise<Postal> {
  let mes = hoje.slice(0, 7);
  const meses = [mes];
  for (let i = 0; i < 2; i++) meses.push((mes = mesSeguinte(mes)));
  const urls = [montarUrlDatas(origem, destino), ...meses.map((m) => montarUrlDatas(origem, destino, m))];
  const respostas = await Promise.allSettled(urls.map((u) => pedirTp(http, token, u)));
  const falhas = respostas.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (falhas.length === respostas.length) throw falhas[0].reason;
  const periodos = respostas.flatMap((r) =>
    r.status === "fulfilled" && Array.isArray(r.value.data) ? (r.value.data as Record<string, unknown>[]).map(paraPeriodo) : [],
  );
  return resumirPeriodos(periodos, hoje);
}

/** Destinos populares saindo da origem (sugestões), sem os que você já vigia. Mais baratos primeiro. */
export async function buscarDescobertas(token: string, origem: string, conhecidos: string[], hoje: string, http: Http = fetch): Promise<Descoberta[]> {
  const q = new URLSearchParams({ origin: origem, currency: "brl", market: "br" });
  const corpo = await pedirTp(http, token, `${URL_POPULARES}?${q}`);
  const dados = (corpo.data ?? {}) as Record<string, Record<string, unknown>>;
  const fora = new Set([origem, ...conhecidos]);
  return Object.entries(dados)
    .map(([chave, item]) => ({ destino: String(item.destination ?? chave).toUpperCase(), ...paraPeriodo(item) }))
    .filter((d) => IATA.test(d.destino) && !fora.has(d.destino) && periodoValido(d, hoje))
    .sort((a, b) => a.preco - b.preco)
    .slice(0, 8);
}

// ---------- Fotos ----------

export interface Foto {
  url: string;
  autor: string;
  licenca: string;
  pagina: string; // página do arquivo no Commons, onde estão os créditos completos
}

const AGENTE = "RotaCerta/1.0 (app pessoal de precos de passagens)";
const LIVRES = /^(cc0|cc[ -]by|public domain|pd|domínio público|attribution|gfdl|fal)/i;

const semTags = (html: string) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

// Imagens que não são foto da cidade: brasões, bandeiras, mapas, logos, ícones.
const NAO_FOTO = /(escudo|bandeira|bras[aã]o|flag|coat[ _]of[ _]arms|mapa|\bmap\b|locator|locali[sz]|logo|seal|selo|icon|ícone|signature|assinatura)/i;
const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Ordem de preferência: a imagem principal do artigo (se for foto); depois fotos cujo nome
 *  cita a cidade; depois as outras fotos do artigo. Só .jpg (fotos), no máximo 6. */
export function candidatas(nome: string, principal: string | undefined, imagens: string[]): string[] {
  const limpa = (t: string) => t.replace(/^(Ficheiro|Arquivo|File|Imagem|Image):/i, "").replace(/ /g, "_");
  const foto = (a: string) => /\.jpe?g$/i.test(a) && !NAO_FOTO.test(a.replace(/_/g, " "));
  const palavras = normal(nome).split(/\s+/).filter((w) => w.length >= 4);
  const citaCidade = (a: string) => palavras.some((w) => normal(a).includes(w));
  const todas = imagens.map(limpa).filter(foto);
  const lista = [
    ...(principal && foto(limpa(principal)) ? [limpa(principal)] : []),
    ...todas.filter(citaCidade),
    ...todas.filter((a) => !citaCidade(a)),
  ];
  return [...new Set(lista)].slice(0, 6);
}

type InfoCommons = { title?: string; imageinfo?: { thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] };

/** Foto de uma cidade: procura o artigo na Wikipédia ("cidade país"), escolhe uma FOTO
 *  (não brasão nem bandeira) com licença livre no Wikimedia Commons, e devolve com crédito. */
// Largura 960: é um dos tamanhos-padrão do Wikimedia (que já ficam prontos no servidor deles).
// Tamanhos fora do padrão, como 900, são servidos mais devagar e podem passar a ser limitados.
export async function buscarFoto(nome: string, http: Http = fetch, pais = ""): Promise<Foto | null> {
  const q = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: `${nome} ${pais}`.trim(), gsrlimit: "1",
    prop: "pageimages|images", piprop: "name", pilicense: "free", imlimit: "50",
  });
  const r1 = await http(`https://pt.wikipedia.org/w/api.php?${q}`, { headers: { "User-Agent": AGENTE, Accept: "application/json" } });
  if (!r1.ok) throw new Error(`Erro ${r1.status} da Wikipédia.`);
  const c1 = (await r1.json()) as { query?: { pages?: Record<string, { pageimage?: string; images?: { title: string }[] }> } };
  const pagina = Object.values(c1.query?.pages ?? {})[0];
  const lista = candidatas(nome, pagina?.pageimage, (pagina?.images ?? []).map((i) => i.title));
  if (!lista.length) return null;

  const q2 = new URLSearchParams({
    action: "query", format: "json", titles: lista.map((a) => `File:${a}`).join("|"), prop: "imageinfo",
    iiprop: "extmetadata|url", iiurlwidth: "960", iiextmetadatafilter: "Artist|LicenseShortName",
  });
  const r2 = await http(`https://commons.wikimedia.org/w/api.php?${q2}`, { headers: { "User-Agent": AGENTE, Accept: "application/json" } });
  if (!r2.ok) return null;
  const c2 = (await r2.json()) as { query?: { pages?: Record<string, InfoCommons> } };
  const porNome = new Map<string, InfoCommons>();
  for (const pg of Object.values(c2.query?.pages ?? {})) if (pg.title) porNome.set(pg.title.replace(/^File:/, "").replace(/ /g, "_"), pg);
  for (const arquivo of lista) {
    const info = porNome.get(arquivo)?.imageinfo?.[0];
    const url = info?.thumburl ?? "";
    const licenca = semTags(info?.extmetadata?.LicenseShortName?.value ?? "");
    // Só do Wikimedia (upload. ou thumb.) e só com licença livre conhecida; senão tenta a próxima.
    if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url) || !licenca || !LIVRES.test(licenca)) continue;
    return {
      url: url.replace(/\?.*$/, ""),
      autor: semTags(info?.extmetadata?.Artist?.value ?? "").slice(0, 80) || "autor desconhecido",
      licenca,
      pagina: info?.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(arquivo)}`,
    };
  }
  return null;
}
