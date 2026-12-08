// O app só conversa com o próprio servidor (/api/...). Quem fala com o GitHub é o servidor.
import { lerCsv } from "./csv";
import {
  type Dados, type Modo, paraAlertas, paraConsultas, paraExecucoes, paraGoogle,
  paraMonitoramentos, paraObservacoes,
} from "./dados";
import type { Formulario } from "./consulta";
import type { Calendario } from "./calendario";

export class ErroApi extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

async function pedir<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(caminho, {
      ...init,
      credentials: "same-origin",
      headers: init.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ErroApi(0, "Sem conexão com o servidor. Confira a internet e tente de novo.");
  }
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new ErroApi(resp.status, corpo.erro ?? `Erro ${resp.status} no servidor.`);
  return corpo as T;
}

export interface Sessao {
  login: string;
  nome?: string; // nome de exibição padrão (variável NOMES do servidor)
  repositorio: string;
  ramoCodigo: string;
  ramoDados: string;
}

export const sessao = () => pedir<Sessao>("/api/sessao");
export const sair = () => pedir<{ ok: true }>("/api/sair", { method: "POST" });
export const repositorio = () =>
  pedir<{ nome: string; privado: boolean; ramoPadrao: string; podeEscrever: boolean }>("/api/repositorio");

export interface ExecucaoGitHub {
  id: number;
  status: string;
  conclusao: string | null;
  evento: string;
  criada: string;
  atualizada: string;
  url: string;
  titulo: string;
  ramo: string;
}

export const execucoes = () => pedir<{ execucoes: ExecucaoGitHub[] }>("/api/execucoes").then((r) => r.execucoes);

export const monitorar = (opcoes: { simular: boolean; resumo: boolean }) =>
  pedir<{ ok: true; pedidoEm: string }>("/api/monitorar", { method: "POST", body: JSON.stringify(opcoes) });

export interface PesquisaSalva {
  id: string;
  linha: string;
  combinacoes: number;
  commit: string; // link do commit no GitHub
  pedidoEm: string; // quando o app pediu o preço ao monitor
  aviso?: string; // salvo, mas o monitor não foi chamado
  editada?: boolean; // true quando mudou as datas de uma pesquisa que já existia
}

export const novaConsulta = (f: Formulario) =>
  pedir<PesquisaSalva>("/api/consultas", {
    method: "POST",
    body: JSON.stringify(f),
  });

/** Dias até o token do servidor vencer (null se o GitHub não informou o prazo). */
export function diasParaVencer(tokenExpira: string | null | undefined, agora = Date.now()): number | null {
  if (!tokenExpira) return null;
  const quando = Date.parse(tokenExpira.replace(" UTC", "Z").replace(" ", "T"));
  return Number.isFinite(quando) ? Math.floor((quando - agora) / 86_400_000) : null;
}

/** Aviso amigável quando faltam 45 dias ou menos para o token do servidor vencer. */
export function avisoToken(tokenExpira: string | null | undefined, agora = Date.now()): string | null {
  const dias = diasParaVencer(tokenExpira, agora);
  if (dias == null || dias > 45) return null;
  const quando = new Date(Date.parse(tokenExpira!.replace(" UTC", "Z").replace(" ", "T"))).toLocaleDateString("pt-BR", { timeZone: "UTC" });
  const prazo = dias <= 0 ? "venceu" : dias === 1 ? "vence amanhã" : `vence em ${dias} dias (${quando})`;
  return `A chave que o app usa para falar com o GitHub ${prazo}. Sem ela, o app para de salvar pesquisas e de ler os preços. Renove seguindo docs/app.md (parte "Renovar o token").`;
}

export function montarDados(arquivos: Record<string, string | null>, ramoCodigo: string, tokenExpira?: string | null): Dados {
  const csv = (c: string) => lerCsv(arquivos[c] ?? "");
  const avisos: string[] = [];
  const token = avisoToken(tokenExpira);
  if (token) avisos.push(token);
  if (arquivos["config/consultas.csv"] == null)
    avisos.push(`Não achei as pesquisas do monitor (config/consultas.csv) no ramo ${ramoCodigo}.`);
  if (arquivos["data/processed/observacoes_preco.csv"] == null)
    avisos.push(`Não achei o histórico dos alertas do Google (data/processed/observacoes_preco.csv) no ramo ${ramoCodigo}.`);
  const pastas: Modo[] = ["real", "simulado"];
  const observacoes = pastas.flatMap((p) => paraObservacoes(csv(`${p}/observacoes_monitor.csv`), p));
  if (!observacoes.some((o) => o.modo === "real"))
    avisos.push("Ainda não há preço real do monitor. Ele aparece depois que o token do Travelpayouts for cadastrado e o monitor rodar.");
  return {
    consultas: paraConsultas(csv("config/consultas.csv")),
    monitoramentos: paraMonitoramentos(csv("config/monitoramentos.csv")),
    google: paraGoogle(csv("data/processed/observacoes_preco.csv")),
    observacoes,
    execucoes: pastas.flatMap((p) => paraExecucoes(csv(`${p}/execucoes.csv`), p)),
    alertas: pastas.flatMap((p) => paraAlertas(csv(`${p}/alertas_enviados.csv`), p)),
    avisos,
    demonstracao: false,
  };
}

export const dados = () =>
  pedir<{ arquivos: Record<string, string | null>; ramoCodigo: string; tokenExpira?: string | null }>("/api/dados").then((r) =>
    montarDados(r.arquivos, r.ramoCodigo, r.tokenExpira),
  );

export function calendario(p: { origem: string; destino: string; mes: string; ida?: string; diretos: string; soIda?: boolean }) {
  const q = new URLSearchParams({ origem: p.origem, destino: p.destino, mes: p.mes, diretos: p.diretos });
  if (p.ida) q.set("ida", p.ida);
  if (p.soIda) q.set("tipo", "so_ida");
  return pedir<Calendario>(`/api/calendario?${q}`);
}

// ---------- Cartões-postais da tela inicial ----------

export interface Periodo {
  preco: number; // por pessoa, ida e volta (preço em cache do Travelpayouts)
  ida: string;
  volta: string;
  escalas: number;
  companhia: string;
  link: string;
}

export interface Postais {
  tipo_dado: string; // "cache" (real, até 48 h) ou "simulado"
  origem?: string;
  destinos: Record<string, { melhor: Periodo | null; outros: Periodo[] } | null>;
  descobertas: (Periodo & { destino: string })[];
  indisponivel?: string;
  erros?: string[];
  consultadoEm?: string;
}

export const postais = (origem: string, destinos: string[], descobrir = true) =>
  pedir<Postais>(`/api/postais?${new URLSearchParams({ origem, destinos: destinos.join(","), descobrir: descobrir ? "sim" : "nao" })}`);

export interface Foto {
  url: string;
  autor: string;
  licenca: string;
  pagina: string;
}

export const foto = (nome: string, pais = "") => pedir<{ foto: Foto | null }>(`/api/foto?${new URLSearchParams({ nome, pais })}`).then((r) => r.foto);

// ---------- Mudar uma pesquisa que já existe ----------
export const editarConsulta = (id: string, f: Formulario) =>
  pedir<PesquisaSalva>("/api/consultas/editar", { method: "POST", body: JSON.stringify({ ...f, id }) });

export const mudarConsulta = (id: string, acao: "pausar" | "retomar" | "excluir") =>
  pedir<{ id: string; acao: string; commit: string }>(`/api/consultas/${acao}`, { method: "POST", body: JSON.stringify({ id }) });
