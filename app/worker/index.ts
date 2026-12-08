// Servidor do Flight Intelligence (Cloudflare Worker, plano gratuito).
//
// Faz três coisas:
// 1. Login pelo GitHub (OAuth), aceitando só as contas em LOGINS_PERMITIDOS.
// 2. Guarda o token do repositório (segredo GITHUB_TOKEN) e conversa com o GitHub
//    em nome do app. O navegador nunca vê esse token.
// 3. Libera só uma lista fechada de ações: ler os dados, ver e disparar o monitor,
//    salvar uma pesquisa nova (acrescenta uma linha em config/consultas.csv), mudar as
//    datas de uma pesquisa, pausar, retomar ou excluir (a mesma linha do CSV) e
//    mostrar o calendário de preços e os cartões-postais da tela inicial (Travelpayouts,
//    preços em cache; fotos da Wikipédia). Nada além disso.
//
// Os arquivos do app (HTML, JS, CSS) são servidos pelo próprio Cloudflare (pasta dist/).

import {
  acrescentarLinha, combinacoes, editarLinha, gerarId, marcarAtivo, montarLinha, removerLinha, validar, type Formulario,
} from "../src/lib/consulta";
import { lerCsv } from "../src/lib/csv";
import {
  dispararMonitor, ErroGitHub, gravarArquivo, lerArquivo, listarExecucoes, testarConexao, tokenExpiraEm, type Config,
} from "./github";
import { buscarCalendario, type PedidoCalendario, validarPedido } from "./calendario";
import { buscarDescobertas, buscarFoto, buscarPostal, type Postal, validarIata } from "./postais";
import { aleatorio, assinar, cookie, iguais, lerCookie, verificar } from "./sessao";

export interface Env {
  ASSETS: Fetcher;
  GITHUB_TOKEN: string; // segredo: token do repositório (fine-grained, só este repositório)
  GITHUB_CLIENT_ID: string; // do OAuth App usado só para login
  GITHUB_CLIENT_SECRET: string; // segredo
  SESSION_SECRET: string; // segredo: texto aleatório longo (32+ caracteres)
  LOGINS_PERMITIDOS: string; // ex.: "seu-login" (vários separados por vírgula)
  REPOSITORIO: string; // "dono/nome"
  RAMO_CODIGO?: string;
  RAMO_DADOS?: string;
  TRAVELPAYOUTS_TOKEN?: string; // segredo opcional: liga o calendário de preços (o mesmo token do monitor)
  NOMES?: string; // opcional: nome mostrado no app, ex.: "login=Nome Sobrenome" (vários separados por vírgula). Não muda quem pode entrar.
}

const SESSAO = "fi_sessao";
const ESTADO = "fi_oauth_estado";
const DIAS_SESSAO = 30;

export const ARQUIVOS_CODIGO = ["config/consultas.csv", "config/monitoramentos.csv", "data/processed/observacoes_preco.csv"];
export const ARQUIVOS_DADOS = ["observacoes_monitor.csv", "execucoes.csv", "alertas_enviados.csv"].flatMap((a) => [`real/${a}`, `simulado/${a}`]);

const json = (corpo: unknown, status = 200, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });

const erro = (mensagem: string, status: number) => json({ erro: mensagem }, status);

function config(env: Env): Config {
  return {
    token: env.GITHUB_TOKEN,
    repositorio: env.REPOSITORIO,
    ramoCodigo: env.RAMO_CODIGO || "main",
    ramoDados: env.RAMO_DADOS || "dados-monitor",
  };
}

function faltando(env: Env): string[] {
  const obrig: (keyof Env)[] = ["GITHUB_TOKEN", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "SESSION_SECRET", "LOGINS_PERMITIDOS", "REPOSITORIO"];
  const f: string[] = obrig.filter((k) => !env[k]);
  if (env.SESSION_SECRET && env.SESSION_SECRET.length < 32) f.push("SESSION_SECRET (mínimo 32 caracteres)");
  return f;
}

// Nome de exibição padrão de um login, vindo da variável NOMES. Só aparece na tela.
export const nomeDe = (env: Env, login: string): string | undefined => {
  for (const par of (env.NOMES ?? "").split(",")) {
    const i = par.indexOf("=");
    if (i > 0 && par.slice(0, i).trim().toLowerCase() === login.toLowerCase()) return par.slice(i + 1).trim() || undefined;
  }
  return undefined;
};

const permitidos = (env: Env) => env.LOGINS_PERMITIDOS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url);
    } catch (e) {
      if (e instanceof ErroGitHub) return erro(e.message, e.status === 404 ? 404 : 502);
      return erro(e instanceof Error ? e.message : "Erro inesperado no servidor.", 500);
    }
  },
};

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const f = faltando(env);
  if (f.length) return erro(`Servidor sem configuração: ${f.join(", ")}. Veja docs/app.md.`, 503);

  // Proteção contra pedidos vindos de outros sites (CSRF): todo POST precisa vir desta mesma origem.
  if (req.method !== "GET" && req.headers.get("Origin") !== url.origin) {
    return erro("Pedido recusado: origem diferente do app.", 403);
  }

  const rota = `${req.method} ${url.pathname}`;

  // ---------- Login ----------
  if (rota === "GET /api/entrar") {
    const estado = aleatorio();
    const destino = new URL("https://github.com/login/oauth/authorize");
    destino.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
    destino.searchParams.set("redirect_uri", `${url.origin}/api/retorno`);
    destino.searchParams.set("state", estado);
    destino.searchParams.set("allow_signup", "false");
    // Sem "scope": o login só serve para saber quem é você; não dá acesso a nenhum repositório.
    return new Response(null, { status: 302, headers: { Location: destino.toString(), "Set-Cookie": cookie(ESTADO, estado, 600) } });
  }

  if (rota === "GET /api/retorno") {
    const estado = url.searchParams.get("state") ?? "";
    const salvo = lerCookie(req, ESTADO) ?? "";
    const code = url.searchParams.get("code");
    if (!code || !salvo || !iguais(estado, salvo)) return voltar(url, "falha");

    const troca = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "flight-intelligence-app" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/api/retorno` }),
    });
    const { access_token } = (await troca.json()) as { access_token?: string };
    if (!access_token) return voltar(url, "falha");
    const eu = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${access_token}`, Accept: "application/vnd.github+json", "User-Agent": "flight-intelligence-app" },
    });
    const { login } = (await eu.json()) as { login?: string };
    // O token do login é descartado aqui: não é guardado em lugar nenhum.
    if (!login || !permitidos(env).includes(login.toLowerCase())) return voltar(url, "negado");

    const exp = Math.floor(Date.now() / 1000) + DIAS_SESSAO * 86400;
    const valor = await assinar({ login, exp }, env.SESSION_SECRET);
    const h = new Headers({ Location: `${url.origin}/` });
    h.append("Set-Cookie", cookie(SESSAO, valor, DIAS_SESSAO * 86400));
    h.append("Set-Cookie", cookie(ESTADO, "", 0));
    return new Response(null, { status: 302, headers: h });
  }

  if (rota === "POST /api/sair") {
    return json({ ok: true }, 200, { "Set-Cookie": cookie(SESSAO, "", 0) });
  }

  // ---------- Daqui para baixo, só com sessão válida ----------
  const sessao = await verificar(lerCookie(req, SESSAO), env.SESSION_SECRET);
  if (!sessao || !permitidos(env).includes(sessao.login.toLowerCase())) return erro("Entre com o GitHub para continuar.", 401);

  const cfg = config(env);

  if (rota === "GET /api/sessao") {
    return json({ login: sessao.login, nome: nomeDe(env, sessao.login), repositorio: cfg.repositorio, ramoCodigo: cfg.ramoCodigo, ramoDados: cfg.ramoDados });
  }

  if (rota === "GET /api/repositorio") return json(await testarConexao(cfg));

  if (rota === "GET /api/dados") {
    const ler = (ramo: string) => (c: string) => lerArquivo(cfg, c, ramo).then((t) => [c, t] as const);
    const pares = await Promise.all([
      ...ARQUIVOS_CODIGO.map(ler(cfg.ramoCodigo)),
      ...ARQUIVOS_DADOS.map(ler(cfg.ramoDados)),
    ]);
    return json({ arquivos: Object.fromEntries(pares), ramoCodigo: cfg.ramoCodigo, ramoDados: cfg.ramoDados, tokenExpira: tokenExpiraEm() });
  }

  if (rota === "GET /api/execucoes") {
    try {
      return json({ execucoes: await listarExecucoes(cfg, 10) });
    } catch (e) {
      if (e instanceof ErroGitHub && e.status === 404) {
        return erro(`Não achei o monitor (.github/workflows/monitor.yml) no ramo ${cfg.ramoCodigo}. Confira se o arquivo continua lá.`, 404);
      }
      throw e;
    }
  }

  if (rota === "POST /api/monitorar") {
    const corpo = (await req.json().catch(() => ({}))) as { simular?: unknown; resumo?: unknown };
    const pedido = { simular: corpo.simular === true, resumo: corpo.resumo !== false };
    try {
      await dispararMonitor(cfg, pedido);
    } catch (e) {
      if (e instanceof ErroGitHub && (e.status === 404 || e.status === 422)) {
        return erro(`O GitHub não encontrou o monitor (.github/workflows/monitor.yml) no ramo ${cfg.ramoCodigo}. Confira se o arquivo continua lá.`, 409);
      }
      throw e;
    }
    return json({ ok: true, pedidoEm: new Date().toISOString(), ...pedido });
  }

  if (rota === "POST /api/consultas") {
    const f = (await req.json().catch(() => null)) as Formulario | null;
    if (!f) return erro("Formulário vazio.", 400);
    const form = limparFormulario(f);
    const erros = validar(form);
    if (erros.length) return json({ erro: erros.join(" "), erros }, 400);

    const atual = (await lerArquivo(cfg, "config/consultas.csv", cfg.ramoCodigo)) ?? "";
    if (!atual) return erro(`config/consultas.csv não está no ramo ${cfg.ramoCodigo}.`, 409);
    const id = gerarId(form, lerCsv(atual).map((r) => r.consulta_id));
    const linha = montarLinha(form, id);
    const n = combinacoes(form);
    // 1) Salva direto no ramo principal (um commit). Fica no histórico do GitHub, dá para desfazer.
    const salvo = await gravarArquivo(cfg, {
      caminho: "config/consultas.csv",
      alterar: (texto) => acrescentarLinha(texto, linha),
      mensagem: `Nova pesquisa pelo app: ${form.origem} → ${form.destino} (${id})\n\nPedido por @${sessao.login}.`,
    });
    // 2) Pede ao monitor o preço só desta pesquisa, sem resumo no Telegram.
    const pedidoEm = new Date().toISOString();
    let aviso: string | undefined;
    try {
      await dispararMonitor(cfg, { simular: false, resumo: false, consulta: id });
    } catch (e) {
      aviso = `A pesquisa foi salva, mas não consegui chamar o monitor agora (${e instanceof Error ? e.message : "erro"}). O preço aparece na próxima execução, em até 3 h.`;
    }
    return json({ id, linha, combinacoes: n, commit: salvo.url, pedidoEm, aviso });
  }

  // ---------- Mudar uma pesquisa que já existe (mesma linha, mesmo id, histórico preservado) ----------
  if (rota === "POST /api/consultas/editar") {
    const corpo = (await req.json().catch(() => null)) as (Formulario & { id?: unknown }) | null;
    const id = idValido(corpo?.id);
    if (!corpo || !id) return erro("Pesquisa não informada.", 400);
    const form = limparFormulario(corpo);
    const erros = validar(form);
    if (erros.length) return json({ erro: erros.join(" "), erros }, 400);
    let ativa = true;
    const salvo = await gravarComErro(cfg, {
      caminho: "config/consultas.csv",
      alterar: (texto) => {
        ativa = (lerCsv(texto).find((r) => r.consulta_id === id)?.ativo || "sim").trim().toLowerCase() === "sim";
        return editarLinha(texto, id, form);
      },
      mensagem: `Pesquisa alterada pelo app: ${form.origem} → ${form.destino} (${id})\n\nPedido por @${sessao.login}.`,
    });
    if (salvo instanceof Response) return salvo;
    const pedidoEm = new Date().toISOString();
    let aviso: string | undefined;
    if (!ativa) aviso = "As datas foram salvas. A pesquisa está pausada: toque em Retomar para o monitor voltar a buscar.";
    else {
      try {
        await dispararMonitor(cfg, { simular: false, resumo: false, consulta: id });
      } catch (e) {
        aviso = `As datas foram salvas, mas não consegui chamar o monitor agora (${e instanceof Error ? e.message : "erro"}). O preço novo aparece na próxima execução, em até 3 h.`;
      }
    }
    return json({ id, linha: montarLinha(form, id), combinacoes: combinacoes(form), commit: salvo.url, pedidoEm, aviso, editada: true });
  }

  if (rota === "POST /api/consultas/pausar" || rota === "POST /api/consultas/retomar" || rota === "POST /api/consultas/excluir") {
    const corpo = (await req.json().catch(() => null)) as { id?: unknown } | null;
    const id = idValido(corpo?.id);
    if (!id) return erro("Pesquisa não informada.", 400);
    const acao = url.pathname.split("/").pop() as "pausar" | "retomar" | "excluir";
    const verbo = { pausar: "pausada", retomar: "retomada", excluir: "excluída" }[acao];
    const salvo = await gravarComErro(cfg, {
      caminho: "config/consultas.csv",
      alterar: (texto) => (acao === "excluir" ? removerLinha(texto, id) : marcarAtivo(texto, id, acao === "retomar")),
      mensagem: `Pesquisa ${verbo} pelo app (${id})\n\nPedido por @${sessao.login}.${acao === "excluir" ? " O histórico de preços continua no ramo de dados." : ""}`,
    });
    if (salvo instanceof Response) return salvo;
    return json({ id, acao, commit: salvo.url });
  }

  if (rota === "GET /api/calendario") {
    const q = url.searchParams;
    const pedido: PedidoCalendario = {
      origem: (q.get("origem") ?? "").toUpperCase(),
      destino: (q.get("destino") ?? "").toUpperCase(),
      mes: q.get("mes") ?? "",
      ida: q.get("ida") || undefined,
      soDiretos: q.get("diretos") === "sim",
      soIda: q.get("tipo") === "so_ida",
    };
    const problemas = validarPedido(pedido);
    if (problemas.length) return erro(`Calendário: ${problemas.join(", ")}.`, 400);
    const base = { tipo_dado: "cache", porPessoa: true, moeda: "BRL" };
    if (!env.TRAVELPAYOUTS_TOKEN)
      return json({ ...base, dias: {}, indisponivel: "Preços do calendário desligados: falta cadastrar o segredo TRAVELPAYOUTS_TOKEN no Cloudflare." });

    // Guarda a resposta por 6 h no cache do Cloudflare: o dado de origem já é de até 48 h,
    // e assim abrir o calendário várias vezes não gasta consultas.
    const chave = new Request(`https://cache.rota-certa.interno/calendario/v1/${pedido.origem}-${pedido.destino}/${pedido.mes}/${pedido.soIda ? "so-ida" : pedido.ida ?? "ida"}/${pedido.soDiretos ? "diretos" : "todos"}`);
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const guardado = await cache?.match(chave);
    if (guardado) return json(await guardado.json());
    try {
      const corpo = { ...base, dias: await buscarCalendario(env.TRAVELPAYOUTS_TOKEN, pedido), consultadoEm: new Date().toISOString() };
      await cache?.put(chave, new Response(JSON.stringify(corpo), { headers: { "Cache-Control": "max-age=21600" } }));
      return json(corpo);
    } catch (e) {
      return erro(e instanceof Error ? e.message : "Falha ao consultar o calendário.", 502);
    }
  }

  if (rota === "GET /api/postais") {
    // O período mais barato de cada destino vigiado + sugestões de destinos novos.
    const q = url.searchParams;
    const origem = (q.get("origem") ?? "").toUpperCase();
    const destinos = [...new Set((q.get("destinos") ?? "").toUpperCase().split(",").map((d) => d.trim()).filter(Boolean))];
    if (!validarIata(origem) || destinos.length > 12 || destinos.some((d) => !validarIata(d)))
      return erro("Postais: origem ou destinos inválidos (códigos de 3 letras, até 12 destinos).", 400);
    const base = { tipo_dado: "cache", porPessoa: true, moeda: "BRL" };
    if (!env.TRAVELPAYOUTS_TOKEN)
      return json({ ...base, destinos: {}, descobertas: [], indisponivel: "Preços desligados: falta cadastrar o segredo TRAVELPAYOUTS_TOKEN no Cloudflare." });
    const token = env.TRAVELPAYOUTS_TOKEN;
    const hoje = new Date().toISOString().slice(0, 10);
    const cache = typeof caches !== "undefined" ? caches.default : null;
    // Cada rota fica 6 h guardada no cache do Cloudflare (o dado de origem já é de até 48 h).
    const guardado = async <T>(chave: string, buscar: () => Promise<T>): Promise<T> => {
      const req = new Request(`https://cache.rota-certa.interno/postais/v1/${chave}/${hoje}`);
      const achado = await cache?.match(req);
      if (achado) return (await achado.json()) as T;
      const valor = await buscar();
      await cache?.put(req, new Response(JSON.stringify(valor), { headers: { "Cache-Control": "max-age=21600" } }));
      return valor;
    };
    const saida: Record<string, Postal | null> = {};
    const erros: string[] = [];
    await Promise.all(
      destinos.map(async (d) => {
        try {
          saida[d] = await guardado(`${origem}-${d}`, () => buscarPostal(token, origem, d, hoje));
        } catch (e) {
          saida[d] = null;
          erros.push(`${d}: ${e instanceof Error ? e.message : "falha"}`);
        }
      }),
    );
    let descobertas: unknown[] = [];
    if (q.get("descobrir") !== "nao") {
      try {
        descobertas = await guardado(`${origem}-populares`, () => buscarDescobertas(token, origem, [], hoje));
        descobertas = (descobertas as { destino: string }[]).filter((d) => !destinos.includes(d.destino)).slice(0, 6);
      } catch (e) {
        erros.push(`sugestões: ${e instanceof Error ? e.message : "falha"}`);
      }
    }
    return json({ ...base, origem, destinos: saida, descobertas, erros, consultadoEm: new Date().toISOString() });
  }

  if (rota === "GET /api/foto") {
    // Foto de uma cidade para o cartão-postal (Wikipédia, só licença livre, com crédito).
    const nome = (url.searchParams.get("nome") ?? "").trim();
    const pais = (url.searchParams.get("pais") ?? "").trim();
    if (!nome || nome.length > 60 || pais.length > 60) return erro("Foto: nome da cidade inválido.", 400);
    const req2 = new Request(`https://cache.rota-certa.interno/foto/v4/${encodeURIComponent(`${nome} ${pais}`.trim().toLowerCase())}`);
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const achado = await cache?.match(req2);
    if (achado) return json(await achado.json(), 200, { "Cache-Control": "private, max-age=86400" });
    try {
      const corpo = { foto: await buscarFoto(nome, fetch, pais) };
      // Foto achada: 30 dias. "Sem foto": só 1 dia, para tentar de novo logo.
      await cache?.put(req2, new Response(JSON.stringify(corpo), { headers: { "Cache-Control": `max-age=${corpo.foto ? 2592000 : 86400}` } }));
      return json(corpo, 200, { "Cache-Control": "private, max-age=86400" });
    } catch {
      return json({ foto: null });
    }
  }

  return erro("Rota desconhecida.", 404);
}

function voltar(url: URL, motivo: "falha" | "negado") {
  const h = new Headers({ Location: `${url.origin}/?login=${motivo}` });
  h.append("Set-Cookie", cookie(ESTADO, "", 0));
  return new Response(null, { status: 302, headers: h });
}

function limparFormulario(f: Formulario): Formulario {
  return {
    origem: String(f.origem ?? "").trim().toUpperCase(),
    destino: String(f.destino ?? "").trim().toUpperCase(),
    soIda: f.soIda === true,
    idas: Array.isArray(f.idas) ? f.idas.map(String).slice(0, 15) : [],
    voltas: f.soIda === true ? [] : Array.isArray(f.voltas) ? f.voltas.map(String).slice(0, 15) : [],
    adultos: Number(f.adultos),
    diretos: (["sim", "nao", "preferir"] as const).find((d) => d === f.diretos) ?? "preferir",
    precoAlvo: String(f.precoAlvo ?? ""),
    descricao: String(f.descricao ?? "").slice(0, 120),
    observacao: String(f.observacao ?? "").slice(0, 200),
  };
}

/** Só aceita ids no formato que o app gera (letras minúsculas, números e _). */
function idValido(id: unknown): string | null {
  const t = String(id ?? "").trim();
  return /^[a-z0-9_]{1,60}$/.test(t) ? t : null;
}

/** Grava no GitHub; erro de conteúdo (pesquisa não existe, cabeçalho mudou) vira resposta 409 em português. */
async function gravarComErro(cfg: Config, p: Parameters<typeof gravarArquivo>[1]) {
  try {
    return await gravarArquivo(cfg, p);
  } catch (e) {
    if (e instanceof ErroGitHub) throw e;
    return erro(e instanceof Error ? e.message : "Não consegui mudar a pesquisa.", 409);
  }
}
