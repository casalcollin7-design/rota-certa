const FUSO = "America/Sao_Paulo";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export const reais = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? "—" : brl.format(v));

export function dataHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function dataCurta(iso: string): string {
  // "2027-03-11" vira "11/03/2027": sempre com o ano, para nunca confundir uma viagem
  // deste ano com a do ano que vem. Datas de calendário não passam por fuso.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });
}

export function haQuanto(iso: string, agora = Date.now()): string {
  const min = Math.round((agora - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(min)) return "";
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

/** "11/03/2027 a 18/03/2027", ou "11/03/2027, só ida" quando não há volta. */
export const trecho = (ida: string, volta?: string | null) =>
  volta ? `${dataCurta(ida)} a ${dataCurta(volta)}` : `${dataCurta(ida)}, só ida`;
