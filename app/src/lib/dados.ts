// Modelo dos dados que o app mostra e as contas feitas sobre eles.
// Tudo vem de arquivos CSV do repositório; nada é inventado aqui.
import type { Linha } from "./csv";

export type Modo = "real" | "simulado";

export interface Consulta {
  consulta_id: string;
  descricao: string;
  origem: string;
  destino: string;
  idas: string[];
  voltas: string[];
  adultos: number;
  diretos: string;
  preco_alvo_brl: number | null;
  ativo: boolean;
  observacao?: string;
}

export interface Observacao {
  coletado_em: string;
  consulta_id: string;
  fonte: string;
  tipo_dado: string; // cache | ao_vivo | simulado
  ida: string;
  volta: string;
  adultos: number;
  preco_total_brl: number;
  companhia: string;
  escalas: number;
  link: string;
  modo: Modo;
}

export interface AlertaGoogle {
  recebido_em: string;
  monitor_id: string;
  tipo: string;
  item: string;
  preco_brl: number;
  passageiros: string;
  tipo_dado: string;
}

export interface Monitoramento {
  monitor_id: string;
  tipo: string;
  descricao: string;
  ida: string;
  volta: string;
  passageiros: string;
  ativo: boolean;
}

export interface Execucao {
  inicio: string;
  modo: string;
  consultas: number;
  buscas: number;
  cotacoes: number;
  erros: number;
  alertas: number;
}

export interface AlertaEnviado {
  enviado_em: string;
  consulta_id: string;
  tipo_dado: string;
  preco_total_brl: number;
  motivos: string;
  canais: string;
}

export interface Dados {
  consultas: Consulta[];
  monitoramentos: Monitoramento[];
  google: AlertaGoogle[];
  observacoes: Observacao[];
  execucoes: (Execucao & { pasta: Modo })[];
  alertas: (AlertaEnviado & { pasta: Modo })[];
  avisos: string[]; // arquivos que não existem ainda, explicados em português
  demonstracao: boolean;
}

const num = (s: string | undefined) => {
  const v = parseFloat((s ?? "").trim());
  return Number.isFinite(v) ? v : NaN;
};
const lista = (s: string) => s.split("|").map((x) => x.trim()).filter(Boolean);

export function paraConsultas(linhas: Linha[]): Consulta[] {
  return linhas.map((r) => ({
    consulta_id: r.consulta_id.trim(),
    descricao: (r.descricao ?? "").trim(),
    origem: r.origem.trim().toUpperCase(),
    destino: r.destino.trim().toUpperCase(),
    idas: lista(r.idas ?? ""),
    voltas: lista(r.voltas ?? ""),
    adultos: parseInt(r.adultos || "1", 10),
    diretos: (r.diretos || "preferir").trim().toLowerCase(),
    preco_alvo_brl: r.preco_alvo_brl?.trim() ? num(r.preco_alvo_brl) : null,
    ativo: (r.ativo || "sim").trim().toLowerCase() === "sim",
    observacao: (r.observacao ?? "").trim(),
  }));
}

export function paraObservacoes(linhas: Linha[], modo: Modo): Observacao[] {
  return linhas
    .map((r) => ({
      coletado_em: r.coletado_em,
      consulta_id: r.consulta_id,
      fonte: r.fonte,
      // Proteção extra: tudo o que veio da pasta simulado/ é simulado, diga o arquivo o que disser.
      tipo_dado: modo === "simulado" ? "simulado" : r.tipo_dado,
      ida: r.ida,
      volta: r.volta,
      adultos: parseInt(r.adultos || "1", 10),
      preco_total_brl: num(r.preco_total_brl),
      companhia: r.companhia ?? "",
      escalas: parseInt(r.escalas || "0", 10),
      link: r.link ?? "",
      modo,
    }))
    .filter((o) => Number.isFinite(o.preco_total_brl));
}

export function paraGoogle(linhas: Linha[]): AlertaGoogle[] {
  return linhas
    .map((r) => ({
      recebido_em: r.recebido_em,
      monitor_id: r.monitor_id,
      tipo: r.tipo,
      item: r.item,
      preco_brl: num(r.preco_brl),
      passageiros: r.passageiros ?? "",
      tipo_dado: r.tipo_dado || "email_alerta",
    }))
    .filter((a) => Number.isFinite(a.preco_brl) && !a.monitor_id.startsWith("ambiguo"));
}

export function paraMonitoramentos(linhas: Linha[]): Monitoramento[] {
  return linhas.map((r) => ({
    monitor_id: r.monitor_id,
    tipo: r.tipo,
    descricao: r.descricao,
    ida: r.ida,
    volta: r.volta,
    passageiros: r.passageiros,
    ativo: (r.ativo || "sim").toLowerCase() === "sim",
  }));
}

export function paraExecucoes(linhas: Linha[], pasta: Modo) {
  return linhas.map((r) => ({
    inicio: r.inicio, modo: r.modo, pasta,
    consultas: num(r.consultas), buscas: num(r.buscas), cotacoes: num(r.cotacoes),
    erros: num(r.erros), alertas: num(r.alertas),
  }));
}

export function paraAlertas(linhas: Linha[], pasta: Modo) {
  return linhas.map((r) => ({
    enviado_em: r.enviado_em, consulta_id: r.consulta_id, pasta,
    tipo_dado: pasta === "simulado" ? "simulado" : r.tipo_dado,
    preco_total_brl: num(r.preco_total_brl), motivos: r.motivos, canais: r.canais,
  }));
}

/** Um ponto da série: o melhor preço encontrado numa execução do monitor. */
export interface Ponto {
  quando: string;
  preco: number;
  ida: string;
  volta: string;
  companhia: string;
  escalas: number;
  link: string;
  tipo_dado: string;
}

/** Melhor preço de cada execução para uma consulta, só de um modo (real ou simulado). */
export function serieDaConsulta(obs: Observacao[], consultaId: string, modo: Modo): Ponto[] {
  const porExecucao = new Map<string, Observacao>();
  for (const o of obs) {
    if (o.consulta_id !== consultaId || o.modo !== modo) continue;
    const atual = porExecucao.get(o.coletado_em);
    if (!atual || o.preco_total_brl < atual.preco_total_brl) porExecucao.set(o.coletado_em, o);
  }
  return [...porExecucao.values()]
    .sort((a, b) => a.coletado_em.localeCompare(b.coletado_em))
    .map((o) => ({
      quando: o.coletado_em, preco: o.preco_total_brl, ida: o.ida, volta: o.volta,
      companhia: o.companhia, escalas: o.escalas, link: o.link, tipo_dado: o.tipo_dado,
    }));
}

export interface Resumo {
  ultimo: Ponto;
  anterior: Ponto | null;
  minimo: number;
  mediana: number;
  pontos: number;
  variacao: number | null; // fração: -0.08 = caiu 8% desde a execução anterior
}

export function resumir(serie: Ponto[]): Resumo | null {
  if (serie.length === 0) return null;
  const precos = serie.map((p) => p.preco).sort((a, b) => a - b);
  const meio = Math.floor(precos.length / 2);
  const mediana = precos.length % 2 ? precos[meio] : (precos[meio - 1] + precos[meio]) / 2;
  const ultimo = serie[serie.length - 1];
  const anterior = serie.length > 1 ? serie[serie.length - 2] : null;
  return {
    ultimo, anterior, minimo: precos[0], mediana, pontos: serie.length,
    variacao: anterior ? (ultimo.preco - anterior.preco) / anterior.preco : null,
  };
}

/** As datas que a pesquisa tem HOJE (podem ter mudado pelo app) e a data de hoje (Brasília). */
export interface JanelaAtual {
  idas: string[];
  hoje: string; // AAAA-MM-DD
}

const somaDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/**
 * Tira do painel os preços que não valem mais:
 * - viagens com ida que já passou (ex.: uma pesquisa de abril vista em maio);
 * - preços de datas antigas, de antes de você mudar as datas da pesquisa.
 * Aceita até 3 dias antes ou depois das idas atuais, como o monitor faz nas "datas próximas".
 */
export function noPeriodoAtual(obs: Observacao[], j: JanelaAtual): Observacao[] {
  if (!j.idas.length) return obs.filter((o) => !o.ida || o.ida >= j.hoje);
  const ordenadas = [...j.idas].sort();
  const de = somaDias(ordenadas[0], -3);
  const ate = somaDias(ordenadas[ordenadas.length - 1], 3);
  return obs.filter((o) => !o.ida || (o.ida >= j.hoje && o.ida >= de && o.ida <= ate));
}

/**
 * O que mostrar no painel para uma consulta: dado real quando existe.
 * Só cai para o simulado quando não há nenhum preço real, e avisa.
 */
export function melhorDisponivel(obs: Observacao[], consultaId: string, janela?: JanelaAtual) {
  if (janela) obs = noPeriodoAtual(obs, janela);
  const real = serieDaConsulta(obs, consultaId, "real");
  if (real.length) return { modo: "real" as Modo, serie: real, resumo: resumir(real)! };
  const sim = serieDaConsulta(obs, consultaId, "simulado");
  if (sim.length) return { modo: "simulado" as Modo, serie: sim, resumo: resumir(sim)! };
  return null;
}

/** Série de um rastreamento do Google (Fase 1). Para hotéis, um item por hotel. */
export function serieGoogle(google: AlertaGoogle[], monitorId: string, item?: string): Ponto[] {
  return google
    .filter((a) => a.monitor_id === monitorId && (item == null || a.item === item))
    .sort((a, b) => a.recebido_em.localeCompare(b.recebido_em))
    .map((a) => ({
      quando: a.recebido_em, preco: a.preco_brl, ida: "", volta: "", companhia: a.item,
      escalas: 0, link: "", tipo_dado: a.tipo_dado,
    }));
}

export function itensDoMonitor(google: AlertaGoogle[], monitorId: string): string[] {
  return [...new Set(google.filter((a) => a.monitor_id === monitorId).map((a) => a.item))];
}

export const ehSimulado = (tipo: string) => tipo === "simulado";

export const rotuloTipo: Record<string, string> = {
  cache: "Real, visto nas últimas 48 h",
  ao_vivo: "Real, ao vivo",
  email_alerta: "Real, alerta do Google",
  simulado: "SIMULADO",
};
