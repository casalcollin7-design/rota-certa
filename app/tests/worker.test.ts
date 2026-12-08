// Testa o servidor sem internet: o "GitHub" aqui é uma imitação (fetch falso).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../worker/index";
import { assinar } from "../worker/sessao";

const ORIGEM = "https://app.exemplo";
const env: Env = {
  ASSETS: { fetch: async () => new Response("<html>app</html>") } as unknown as Fetcher,
  GITHUB_TOKEN: "token-do-servidor",
  GITHUB_CLIENT_ID: "cliente",
  GITHUB_CLIENT_SECRET: "segredo-cliente",
  SESSION_SECRET: "s".repeat(40),
  LOGINS_PERMITIDOS: "dona",
  REPOSITORIO: "dona/flight-intelligence",
};

const CONSULTAS = `consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos,preco_alvo_brl,ativo,observacao
mar27_scl,GRU → SCL,GRU,SCL,2027-03-11,2027-03-18,2,preferir,,sim,
`;

type Rota = (url: URL, init: RequestInit) => Response | undefined;
let rotas: Rota[] = [];
let chamadas: { url: string; init: RequestInit }[] = [];

beforeEach(() => {
  rotas = [];
  chamadas = [];
  vi.stubGlobal("fetch", async (entrada: string, init: RequestInit = {}) => {
    const url = new URL(entrada);
    chamadas.push({ url: entrada, init });
    for (const r of rotas) {
      const resp = r(url, init);
      if (resp) return resp;
    }
    return new Response("{}", { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const pedir = (caminho: string, init: RequestInit & { cookie?: string } = {}) => {
  const h = new Headers(init.headers);
  if (init.cookie) h.set("Cookie", init.cookie);
  if (init.method && init.method !== "GET") h.set("Origin", h.get("Origin") ?? ORIGEM);
  return worker.fetch(new Request(ORIGEM + caminho, { ...init, headers: h }), env);
};
const sessaoDe = async (login: string) =>
  `fi_sessao=${await assinar({ login, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET)}`;

describe("servidor", () => {
  it("serve o app fora de /api", async () => {
    expect(await (await pedir("/")).text()).toContain("app");
  });

  it("exige login e não vaza nada sem sessão", async () => {
    const r = await pedir("/api/dados");
    expect(r.status).toBe(401);
    expect(chamadas).toHaveLength(0);
  });

  it("recusa sessão de quem não está na lista", async () => {
    expect((await pedir("/api/sessao", { cookie: await sessaoDe("outra") })).status).toBe(401);
  });

  it("recusa POST vindo de outro site", async () => {
    const r = await pedir("/api/monitorar", { method: "POST", headers: { Origin: "https://malicioso.exemplo" }, cookie: await sessaoDe("dona") });
    expect(r.status).toBe(403);
  });

  it("avisa o que falta quando o servidor não está configurado", async () => {
    const r = await worker.fetch(new Request(ORIGEM + "/api/sessao"), { ...env, GITHUB_TOKEN: "" });
    expect(r.status).toBe(503);
    expect((await r.json()).erro).toMatch(/GITHUB_TOKEN/);
  });

  it("login: manda para o GitHub sem pedir acesso a repositórios", async () => {
    const r = await pedir("/api/entrar");
    const destino = new URL(r.headers.get("Location")!);
    expect(destino.host).toBe("github.com");
    expect(destino.searchParams.get("scope")).toBeNull();
    expect(r.headers.get("Set-Cookie")).toMatch(/fi_oauth_estado=.+HttpOnly; Secure/);
  });

  it("login: aceita a conta permitida e recusa as outras", async () => {
    let login = "dona";
    rotas.push((u) => (u.host === "github.com" ? Response.json({ access_token: "t" }) : undefined));
    rotas.push((u) => (u.pathname === "/user" ? Response.json({ login }) : undefined));

    const ok = await pedir("/api/retorno?code=c&state=abc", { cookie: "fi_oauth_estado=abc" });
    expect(ok.headers.get("Location")).toBe(`${ORIGEM}/`);
    expect(ok.headers.get("Set-Cookie")).toMatch(/fi_sessao=/);

    login = "intrusa";
    const negado = await pedir("/api/retorno?code=c&state=abc", { cookie: "fi_oauth_estado=abc" });
    expect(negado.headers.get("Location")).toBe(`${ORIGEM}/?login=negado`);
    expect(negado.headers.get("Set-Cookie")).not.toMatch(/fi_sessao=[^;]/);

    const estadoErrado = await pedir("/api/retorno?code=c&state=xyz", { cookie: "fi_oauth_estado=abc" });
    expect(estadoErrado.headers.get("Location")).toBe(`${ORIGEM}/?login=falha`);
  });

  it("dados: lê os CSVs com o token do servidor e devolve null para o que não existe", async () => {
    rotas.push((u) =>
      u.pathname.endsWith("/contents/config/consultas.csv")
        ? new Response(CONSULTAS, { headers: { "github-authentication-token-expiration": "2027-12-04 00:00:00 UTC" } })
        : undefined,
    );
    const r = await pedir("/api/dados", { cookie: await sessaoDe("dona") });
    const corpo = await r.json();
    expect(corpo.arquivos["config/consultas.csv"]).toBe(CONSULTAS);
    expect(corpo.tokenExpira).toBe("2027-12-04 00:00:00 UTC"); // só a data de validade, nunca o token
    expect(corpo.arquivos["real/observacoes_monitor.csv"]).toBeNull();
    const h = new Headers(chamadas[0].init.headers);
    expect(h.get("Authorization")).toBe("Bearer token-do-servidor");
    expect(chamadas.every((c) => c.url.startsWith("https://api.github.com/repos/dona/flight-intelligence/"))).toBe(true);
    // O token do servidor nunca aparece na resposta para o navegador.
    expect(JSON.stringify(corpo)).not.toContain("token-do-servidor");
  });

  it("monitorar: dispara o workflow no ramo certo e explica quando ele ainda não existe", async () => {
    let existe = true;
    rotas.push((u, i) => (u.pathname.endsWith("/dispatches") && i.method === "POST" ? new Response(null, { status: existe ? 204 : 404 }) : undefined));
    const cookie = await sessaoDe("dona");
    const r = await pedir("/api/monitorar", { method: "POST", body: JSON.stringify({ simular: true }), cookie });
    expect(r.status).toBe(200);
    expect(JSON.parse(chamadas[0].init.body as string)).toEqual({ ref: "main", inputs: { simular: "true", resumo: "true" } });

    existe = false;
    const r2 = await pedir("/api/monitorar", { method: "POST", body: "{}", cookie });
    expect(r2.status).toBe(409);
    expect((await r2.json()).erro).toMatch(/monitor.yml/);
  });

  it("nova pesquisa: salva direto no main e pede o preço só dela ao monitor", async () => {
    rotas.push((u, i) => {
      if (u.pathname.endsWith("/contents/config/consultas.csv") && (i.method ?? "GET") === "GET") {
        const raw = new Headers(i.headers).get("Accept")?.includes("raw");
        return raw ? new Response(CONSULTAS) : Response.json({ sha: "arq1", content: Buffer.from(CONSULTAS).toString("base64") });
      }
      if (u.pathname.endsWith("/contents/config/consultas.csv") && i.method === "PUT")
        return Response.json({ commit: { sha: "c1", html_url: "https://github.com/dona/flight-intelligence/commit/c1" } });
      if (u.pathname.endsWith("/dispatches")) return new Response(null, { status: 204 });
      return undefined;
    });
    const form = { origem: "gru", destino: "mvd", idas: ["2027-03-11"], voltas: ["2027-03-18"], adultos: 2, diretos: "preferir", precoAlvo: "", descricao: "", observacao: "" };
    const r = await pedir("/api/consultas", { method: "POST", body: JSON.stringify(form), cookie: await sessaoDe("dona") });
    const corpo = await r.json();
    expect(r.status).toBe(200);
    expect(corpo).toMatchObject({ id: "mar27_mvd", commit: "https://github.com/dona/flight-intelligence/commit/c1" });
    expect(corpo.aviso).toBeUndefined();
    expect(corpo.pedidoEm).toMatch(/^\d{4}-/);

    const put = chamadas.find((c) => c.init.method === "PUT")!;
    const enviado = JSON.parse(put.init.body as string);
    const conteudo = Buffer.from(enviado.content, "base64").toString("utf8");
    expect(conteudo.startsWith(CONSULTAS)).toBe(true);
    expect(conteudo.slice(CONSULTAS.length)).toBe("mar27_mvd,GRU → MVD,GRU,MVD,2027-03-11,2027-03-18,2,preferir,,sim,\n");
    expect(enviado.branch).toBe("main");
    expect(chamadas.some((c) => c.url.endsWith("/pulls"))).toBe(false);

    const disparo = JSON.parse(chamadas.find((c) => c.url.endsWith("/dispatches"))!.init.body as string);
    expect(disparo).toEqual({ ref: "main", inputs: { simular: "false", resumo: "false", consulta: "mar27_mvd" } });
  });

  it("nova pesquisa: se o monitor não responder, a pesquisa fica salva e o app avisa", async () => {
    rotas.push((u, i) => {
      if (u.pathname.endsWith("/contents/config/consultas.csv") && (i.method ?? "GET") === "GET") {
        const raw = new Headers(i.headers).get("Accept")?.includes("raw");
        return raw ? new Response(CONSULTAS) : Response.json({ sha: "arq1", content: Buffer.from(CONSULTAS).toString("base64") });
      }
      if (i.method === "PUT") return Response.json({ commit: { sha: "c1", html_url: "x" } });
      if (u.pathname.endsWith("/dispatches")) return new Response("{}", { status: 500 });
      return undefined;
    });
    const form = { origem: "GRU", destino: "MVD", idas: ["2027-03-11"], voltas: ["2027-03-18"], adultos: 2, diretos: "preferir", precoAlvo: "", descricao: "", observacao: "" };
    const r = await pedir("/api/consultas", { method: "POST", body: JSON.stringify(form), cookie: await sessaoDe("dona") });
    expect(r.status).toBe(200);
    expect((await r.json()).aviso).toMatch(/foi salva/);
  });

  it("mudar datas: troca a mesma linha (mesmo id) e pede o preço novo ao monitor", async () => {
    rotas.push((u, i) => {
      if (u.pathname.endsWith("/contents/config/consultas.csv") && (i.method ?? "GET") === "GET")
        return Response.json({ sha: "arq1", content: Buffer.from(CONSULTAS).toString("base64") });
      if (i.method === "PUT") return Response.json({ commit: { sha: "c2", html_url: "https://github.com/x/c2" } });
      if (u.pathname.endsWith("/dispatches")) return new Response(null, { status: 204 });
      return undefined;
    });
    const form = { id: "mar27_scl", origem: "GRU", destino: "SCL", idas: ["2027-04-01"], voltas: ["2027-04-08"], adultos: 2, diretos: "preferir", precoAlvo: "", descricao: "GRU → SCL", observacao: "" };
    const r = await pedir("/api/consultas/editar", { method: "POST", body: JSON.stringify(form), cookie: await sessaoDe("dona") });
    const corpo = await r.json();
    expect(r.status).toBe(200);
    expect(corpo).toMatchObject({ id: "mar27_scl", editada: true });
    const enviado = JSON.parse(chamadas.find((c) => c.init.method === "PUT")!.init.body as string);
    expect(Buffer.from(enviado.content, "base64").toString("utf8")).toBe(CONSULTAS.replace("2027-03-11,2027-03-18", "2027-04-01,2027-04-08"));
    const disparo = JSON.parse(chamadas.find((c) => c.url.endsWith("/dispatches"))!.init.body as string);
    expect(disparo.inputs.consulta).toBe("mar27_scl");
  });

  it("pausar e excluir: mudam o CSV; id inválido ou inexistente é recusado", async () => {
    let atual = CONSULTAS;
    rotas.push((u, i) => {
      if (u.pathname.endsWith("/contents/config/consultas.csv") && (i.method ?? "GET") === "GET")
        return Response.json({ sha: "arq1", content: Buffer.from(atual).toString("base64") });
      if (i.method === "PUT") {
        atual = Buffer.from(JSON.parse(i.body as string).content, "base64").toString("utf8");
        return Response.json({ commit: { sha: "c3", html_url: "x" } });
      }
      return undefined;
    });
    const cookie = await sessaoDe("dona");
    expect((await pedir("/api/consultas/pausar", { method: "POST", body: JSON.stringify({ id: "mar27_scl" }), cookie })).status).toBe(200);
    expect(atual).toContain(",sim".replace("sim", "nao") + ",");
    expect(chamadas.some((c) => c.url.endsWith("/dispatches"))).toBe(false);
    expect((await pedir("/api/consultas/excluir", { method: "POST", body: JSON.stringify({ id: "../etc" }), cookie })).status).toBe(400);
    const r = await pedir("/api/consultas/excluir", { method: "POST", body: JSON.stringify({ id: "nao_existe" }), cookie });
    expect(r.status).toBe(409);
    expect((await r.json()).erro).toMatch(/Não achei/);
    expect((await pedir("/api/consultas/excluir", { method: "POST", body: JSON.stringify({ id: "mar27_scl" }), cookie })).status).toBe(200);
    expect(atual.trim().split("\n")).toHaveLength(1);
  });

  it("calendário: sem a chave do Travelpayouts, responde desligado sem chamar ninguém", async () => {
    const r = await pedir("/api/calendario?origem=GRU&destino=BUE&mes=2027-03", { cookie: await sessaoDe("dona") });
    expect(r.status).toBe(200);
    expect((await r.json()).indisponivel).toMatch(/TRAVELPAYOUTS_TOKEN/);
    expect(chamadas).toHaveLength(0);
  });

  it("calendário: pede o mês com o token no cabeçalho e devolve o menor preço por dia", async () => {
    const comToken = { ...env, TRAVELPAYOUTS_TOKEN: "tp-segredo" };
    rotas.push((u) => {
      if (!u.hostname.endsWith("travelpayouts.com")) return undefined;
      const volta = u.searchParams.get("return_at");
      const preco = volta === "2027-03" ? 1500 : 1400;
      return Response.json({ success: true, data: {
        "2027-03-11": { price: preco, departure_at: "2027-03-11T08:00:00-03:00", return_at: `${volta}-18`, transfers: 0, return_transfers: 0, airline: "AR" },
        "2027-04-02": { price: 900, departure_at: "2027-04-02T08:00:00-03:00", return_at: "2027-04-09", transfers: 0, return_transfers: 0, airline: "AR" },
      } });
    });
    const req = new Request(`${ORIGEM}/api/calendario?origem=gru&destino=bue&mes=2027-03`, { headers: { Cookie: await sessaoDe("dona") } });
    const r = await worker.fetch(req, comToken);
    const corpo = await r.json();
    expect(r.status).toBe(200);
    expect(Object.keys(corpo.dias)).toEqual(["2027-03-11"]); // abril fica de fora
    expect(corpo.dias["2027-03-11"].preco).toBe(1400); // o menor entre volta em março e em abril
    expect(corpo).toMatchObject({ tipo_dado: "cache", porPessoa: true });
    const tp = chamadas.filter((c) => c.url.includes("travelpayouts"));
    expect(tp).toHaveLength(2);
    expect(tp[0].url).not.toContain("tp-segredo");
    expect(new Headers(tp[0].init.headers).get("X-Access-Token")).toBe("tp-segredo");
    expect(JSON.stringify(corpo)).not.toContain("tp-segredo");
  });

  it("calendário: recusa pedido malformado", async () => {
    const r = await pedir("/api/calendario?origem=GRU&destino=B&mes=2027-13", { cookie: await sessaoDe("dona") });
    expect(r.status).toBe(400);
  });

  it("nova pesquisa: devolve os erros de validação sem tocar no GitHub", async () => {
    const r = await pedir("/api/consultas", { method: "POST", body: JSON.stringify({ origem: "G", destino: "", idas: [], voltas: [], adultos: 0 }), cookie: await sessaoDe("dona") });
    expect(r.status).toBe(400);
    expect(chamadas).toHaveLength(0);
  });
});

describe("cartões-postais no servidor", () => {
  it("sem login, não responde", async () => {
    expect((await pedir("/api/postais?origem=GRU&destinos=PUJ")).status).toBe(401);
    expect((await pedir("/api/foto?nome=Lima")).status).toBe(401);
  });
  it("sem a chave do Travelpayouts, responde desligado sem chamar ninguém", async () => {
    const r = await pedir("/api/postais?origem=GRU&destinos=PUJ,BUE", { cookie: await sessaoDe("dona") });
    expect(r.status).toBe(200);
    expect((await r.json()).indisponivel).toMatch(/TRAVELPAYOUTS_TOKEN/);
    expect(chamadas).toHaveLength(0);
  });
  it("recusa códigos inválidos", async () => {
    const r = await pedir("/api/postais?origem=GRU&destinos=PU", { cookie: await sessaoDe("dona") });
    expect(r.status).toBe(400);
  });
});
