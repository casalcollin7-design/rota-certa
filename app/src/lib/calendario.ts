// Regras do calendário de preços (sem tela): montar o mês e dizer se cada dia está barato ou caro.

export type Faixa = "barato" | "medio" | "caro";

export interface DiaPreco {
  preco: number; // por pessoa, ida e volta, em reais
  escalas: number;
  companhia: string;
  ida: string;
  volta: string;
}

export interface Calendario {
  dias: Record<string, DiaPreco>;
  tipo_dado: string; // "cache" (real, até 48 h) ou "simulado"
  indisponivel?: string;
  consultadoEm?: string;
}

/**
 * Compara os dias do mesmo mês entre si: o terço mais barato fica "barato",
 * o terço mais caro fica "caro", o resto "medio". Com menos de 4 dias com preço
 * não dá para comparar direito, então nenhum dia ganha cor.
 */
export function classificar(dias: Record<string, { preco: number }>): Record<string, Faixa> {
  const precos = Object.values(dias).map((d) => d.preco).sort((a, b) => a - b);
  const fim: Record<string, Faixa> = {};
  if (precos.length < 4 || precos[0] === precos[precos.length - 1]) return fim;
  const corte = (q: number) => precos[Math.min(precos.length - 1, Math.floor(q * precos.length))];
  const baixo = corte(1 / 3);
  const alto = corte(2 / 3);
  for (const [dia, d] of Object.entries(dias)) fim[dia] = d.preco < baixo ? "barato" : d.preco >= alto ? "caro" : "medio";
  // O menor preço do mês é sempre "barato", mesmo com muitos empates.
  for (const [dia, d] of Object.entries(dias)) if (d.preco === precos[0]) fim[dia] = "barato";
  return fim;
}

/** Preço que cabe numa casinha do calendário: 870 → "870", 1.920 → "1,9 mil", 12.400 → "12 mil". */
export function precoCurto(v: number): string {
  if (v < 1000) return String(Math.round(v));
  const mil = v / 1000;
  return `${mil < 10 ? mil.toFixed(1).replace(".", ",").replace(",0", "") : Math.round(mil)} mil`;
}

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string) => `${NOMES_MES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;

export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Semanas do mês (domingo a sábado); null nas casas antes do dia 1 e depois do último dia. */
export function gradeDoMes(mes: string): (string | null)[][] {
  const [a, m] = mes.split("-").map(Number);
  const primeiro = new Date(Date.UTC(a, m - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const casas: (string | null)[] = Array(primeiro).fill(null);
  for (let d = 1; d <= total; d++) casas.push(`${mes}-${String(d).padStart(2, "0")}`);
  while (casas.length % 7) casas.push(null);
  const semanas = [];
  for (let i = 0; i < casas.length; i += 7) semanas.push(casas.slice(i, i + 7));
  return semanas;
}

/** Preços INVENTADOS para a demonstração (sem login). Sempre marcados como simulado. */
export function calendarioSimulado(mes: string, destino: string, ida?: string): Calendario {
  const dias: Record<string, DiaPreco> = {};
  let semente = [...`${destino}${mes}${ida ?? ""}`].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  for (const semana of gradeDoMes(mes))
    for (const dia of semana) {
      if (!dia) continue;
      semente = (semente * 1103515245 + 12345) >>> 0;
      if (semente % 7 === 0) continue; // alguns dias sem preço, como na vida real
      const fimDeSemana = [0, 5, 6].includes(new Date(`${dia}T12:00:00Z`).getUTCDay());
      const preco = Math.round((1500 + (semente % 900) + (fimDeSemana ? 450 : 0)) / 10) * 10;
      dias[dia] = { preco, escalas: semente % 3 === 0 ? 1 : 0, companhia: "", ida: ida ?? dia, volta: ida ? dia : "" };
    }
  return { dias, tipo_dado: "simulado" };
}
