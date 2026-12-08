// Calendário de preços: o menor preço de cada dia do mês, para pintar o calendário do app.
//
// Fonte: Travelpayouts / Aviasales Data API, método grouped_prices (gratuito).
// São preços em CACHE: os menores que viajantes encontraram nas últimas 48 h.
// Não é preço ao vivo, e o app diz isso na tela. Documentação:
// https://support.travelpayouts.com/hc/en-us/articles/203956163-Aviasales-Data-API
//
// O token fica num segredo do Cloudflare (TRAVELPAYOUTS_TOKEN) e vai no cabeçalho,
// nunca na URL e nunca para o navegador.

export const URL_GROUPED = "https://api.travelpayouts.com/aviasales/v3/grouped_prices";

export interface DiaPreco {
  preco: number; // por pessoa, ida e volta, em reais
  escalas: number; // somando ida e volta
  companhia: string;
  ida: string;
  volta: string;
}

export interface PedidoCalendario {
  origem: string;
  destino: string;
  mes: string; // AAAA-MM: o mês que o calendário está mostrando
  ida?: string; // AAAA-MM-DD: se vier, o calendário é o da VOLTA, com esta ida fixa
  soDiretos: boolean;
  soIda?: boolean; // passagem só de ida: preço de cada dia de partida, sem volta
}

const IATA = /^[A-Z]{3}$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Confere o pedido antes de qualquer chamada externa. Devolve a lista de problemas. */
export function validarPedido(p: PedidoCalendario): string[] {
  const e: string[] = [];
  if (!IATA.test(p.origem)) e.push("origem inválida");
  if (!IATA.test(p.destino)) e.push("destino inválido");
  if (!MES.test(p.mes)) e.push("mês inválido (use AAAA-MM)");
  if (p.ida && !DIA.test(p.ida)) e.push("data de ida inválida");
  if (p.ida && p.soIda) e.push("só ida não tem calendário de volta");
  return e;
}

export function mesSeguinte(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

export function montarUrl(p: PedidoCalendario, volta: string): string {
  const q = new URLSearchParams({
    origin: p.origem,
    destination: p.destino,
    currency: "brl",
    market: "br",
    group_by: p.ida ? "return_at" : "departure_at",
    departure_at: p.ida ?? p.mes,
    direct: p.soDiretos ? "true" : "false",
  });
  if (p.soIda) q.set("one_way", "true");
  else q.set("return_at", volta);
  return `${URL_GROUPED}?${q}`;
}

/** Lê a resposta do grouped_prices e fica só com os dias do mês pedido. */
export function lerResposta(corpo: unknown, p: PedidoCalendario): Record<string, DiaPreco> {
  const r = corpo as { success?: boolean; error?: string; data?: Record<string, Record<string, unknown>> };
  if (!r || r.success === false) throw new Error(`O Travelpayouts recusou o pedido${r?.error ? `: ${r.error}` : "."}`);
  const dias: Record<string, DiaPreco> = {};
  for (const [chave, item] of Object.entries(r.data ?? {})) {
    const ida = String(item.departure_at ?? "").slice(0, 10);
    const volta = String(item.return_at ?? "").slice(0, 10);
    const dia = (p.ida ? volta : ida) || chave.slice(0, 10);
    const preco = Number(item.price);
    if (!DIA.test(dia) || !dia.startsWith(p.mes) || !(preco > 0)) continue;
    if (p.ida && ida && ida !== p.ida) continue; // calendário da volta: só com a ida escolhida
    dias[dia] = {
      preco,
      escalas: Number(item.transfers ?? 0) + Number(item.return_transfers ?? 0),
      companhia: String(item.airline ?? ""),
      ida,
      volta,
    };
  }
  return dias;
}

/** Junta duas respostas ficando com o menor preço de cada dia. */
export function juntar(...partes: Record<string, DiaPreco>[]): Record<string, DiaPreco> {
  const fim: Record<string, DiaPreco> = {};
  for (const parte of partes)
    for (const [dia, d] of Object.entries(parte)) if (!fim[dia] || d.preco < fim[dia].preco) fim[dia] = d;
  return fim;
}

/**
 * Menor preço por dia do mês.
 * - Calendário da IDA: ida em cada dia do mês, volta no mesmo mês ou no seguinte (duas consultas).
 * - Calendário da VOLTA: ida fixa (a que você escolheu), volta em cada dia do mês.
 * - Só ida: uma consulta, preço de cada dia de partida.
 */
export async function buscarCalendario(token: string, p: PedidoCalendario, http: typeof fetch = fetch) {
  const voltas = p.ida || p.soIda ? [p.mes] : [p.mes, mesSeguinte(p.mes)];
  const partes = await Promise.all(
    voltas.map(async (v) => {
      const resp = await http(montarUrl(p, v), {
        headers: { "X-Access-Token": token, Accept: "application/json", "User-Agent": "flight-intelligence-app" },
      });
      if (resp.status === 401 || resp.status === 403)
        throw new Error("O Travelpayouts recusou a chave TRAVELPAYOUTS_TOKEN do servidor. Confira o segredo no Cloudflare.");
      if (resp.status === 429) throw new Error("Muitas consultas seguidas ao Travelpayouts. Tente de novo em 1 minuto.");
      if (!resp.ok) throw new Error(`Erro ${resp.status} do Travelpayouts.`);
      return lerResposta(await resp.json(), p);
    }),
  );
  return juntar(...partes);
}
