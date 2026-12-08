// Conversa com a API do GitHub (https://docs.github.com/rest), do lado do servidor.
// O token fica num segredo do Cloudflare (GITHUB_TOKEN) e nunca chega ao navegador.
// Cada função faz uma coisa pequena e devolve erros em português.

export interface Config {
  token: string;
  repositorio: string; // "dono/nome"
  ramoCodigo: string; // onde ficam config/ e o workflow (normalmente main)
  ramoDados: string; // onde o monitor grava o histórico
}

export const WORKFLOW = "monitor.yml";

/**
 * Validade do token do servidor, lida do cabeçalho que o GitHub manda em toda resposta
 * para tokens com prazo (ex.: "2027-12-04 00:00:00 UTC"). O app usa para avisar antes de vencer.
 */
let validadeToken: string | null = null;
export const tokenExpiraEm = () => validadeToken;

export class ErroGitHub extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

function explicar(status: number, caminho: string, corpo: string): string {
  if (status === 401) return "O GitHub recusou o token do servidor. Ele pode ter expirado: crie outro e atualize o segredo GITHUB_TOKEN no Cloudflare.";
  if (status === 403 && /rate limit/i.test(corpo)) return "Limite de chamadas do GitHub atingido. Tente de novo em alguns minutos.";
  if (status === 403) return "O token do servidor não tem permissão para esta ação. Confira as permissões descritas em docs/app.md.";
  if (status === 404) return `Não encontrado no GitHub: ${caminho}`;
  if (status === 422) return `O GitHub não aceitou o pedido: ${corpo.slice(0, 200)}`;
  return `Erro ${status} do GitHub em ${caminho}`;
}

async function chamar(cfg: Config, caminho: string, init: RequestInit = {}, aceitar = "application/vnd.github+json") {
  const resp = await fetch(`https://api.github.com${caminho}`, {
    ...init,
    headers: {
      Accept: aceitar,
      Authorization: `Bearer ${cfg.token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "flight-intelligence-app",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const validade = resp.headers.get("github-authentication-token-expiration");
  if (validade) validadeToken = validade;
  if (!resp.ok) {
    const corpo = await resp.text().catch(() => "");
    throw new ErroGitHub(resp.status, explicar(resp.status, caminho, corpo));
  }
  return resp;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function chamarJson(cfg: Config, caminho: string, init: RequestInit = {}): Promise<any> {
  return (await chamar(cfg, caminho, init)).json();
}

const repo = (cfg: Config) => `/repos/${cfg.repositorio}`;
const caminhoUrl = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/** Conteúdo de um arquivo de texto. Devolve null se o arquivo ainda não existe. */
export async function lerArquivo(cfg: Config, caminho: string, ramo: string): Promise<string | null> {
  try {
    const r = await chamar(cfg, `${repo(cfg)}/contents/${caminhoUrl(caminho)}?ref=${encodeURIComponent(ramo)}`, {}, "application/vnd.github.raw+json");
    return await r.text();
  } catch (e) {
    if (e instanceof ErroGitHub && e.status === 404) return null;
    throw e;
  }
}

export interface InfoRepo {
  nome: string;
  privado: boolean;
  ramoPadrao: string;
  podeEscrever: boolean;
}

export async function testarConexao(cfg: Config): Promise<InfoRepo> {
  const r = await chamarJson(cfg, repo(cfg));
  return {
    nome: r.full_name,
    privado: r.private,
    ramoPadrao: r.default_branch,
    podeEscrever: Boolean(r.permissions?.push),
  };
}

export interface Execucao {
  id: number;
  status: string; // queued | in_progress | completed | waiting | requested | pending
  conclusao: string | null; // success | failure | cancelled | skipped | ...
  evento: string;
  criada: string;
  atualizada: string;
  url: string;
  titulo: string;
  ramo: string;
}

export async function listarExecucoes(cfg: Config, quantas = 10): Promise<Execucao[]> {
  const r = await chamarJson(cfg, `${repo(cfg)}/actions/workflows/${WORKFLOW}/runs?per_page=${quantas}`);
  return (r.workflow_runs ?? []).map((w: Record<string, unknown>) => ({
    id: w.id as number,
    status: w.status as string,
    conclusao: (w.conclusion as string | null) ?? null,
    evento: w.event as string,
    criada: w.created_at as string,
    atualizada: w.updated_at as string,
    url: w.html_url as string,
    titulo: (w.display_title as string) ?? "",
    ramo: (w.head_branch as string) ?? "",
  }));
}

/** Aperta o botão "Run workflow" do monitor. O GitHub responde só "recebido" (204), sem o número da execução. */
export async function dispararMonitor(cfg: Config, opcoes: { simular: boolean; resumo: boolean; consulta?: string }) {
  const inputs: Record<string, string> = { simular: String(opcoes.simular), resumo: String(opcoes.resumo) };
  if (opcoes.consulta) inputs.consulta = opcoes.consulta; // só essa pesquisa (pedido do app)
  await chamar(cfg, `${repo(cfg)}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: cfg.ramoCodigo, inputs }),
  });
}

/** Texto em UTF-8 para base64 (o formato que a API de conteúdo pede). */
export function paraBase64(texto: string): string {
  const bytes = new TextEncoder().encode(texto);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

export function deBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/**
 * Grava a mudança de um arquivo direto no ramo de código (um commit, sem pull request).
 * Se outra gravação acontecer no meio (conflito 409), lê de novo e tenta outra vez.
 */
export async function gravarArquivo(
  cfg: Config,
  p: { caminho: string; alterar: (atual: string) => string; mensagem: string },
): Promise<{ commit: string; url: string }> {
  for (let tentativa = 1; ; tentativa++) {
    const arquivo = await chamarJson(cfg, `${repo(cfg)}/contents/${caminhoUrl(p.caminho)}?ref=${encodeURIComponent(cfg.ramoCodigo)}`);
    const novo = p.alterar(deBase64(arquivo.content));
    try {
      const r = await chamarJson(cfg, `${repo(cfg)}/contents/${caminhoUrl(p.caminho)}`, {
        method: "PUT",
        body: JSON.stringify({ message: p.mensagem, content: paraBase64(novo), sha: arquivo.sha, branch: cfg.ramoCodigo }),
      });
      return { commit: r.commit?.sha ?? "", url: r.commit?.html_url ?? "" };
    } catch (e) {
      if (e instanceof ErroGitHub && e.status === 409 && tentativa < 3) continue;
      throw e;
    }
  }
}
