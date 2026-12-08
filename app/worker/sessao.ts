// Sessão de login: um cookie assinado com HMAC-SHA256.
// O cookie diz "quem entrou" e "até quando vale"; a assinatura impede que alguém
// o falsifique sem conhecer o segredo SESSION_SECRET, que só o servidor tem.

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function deB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function chave(segredo: string) {
  return crypto.subtle.importKey("raw", enc.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export interface Sessao {
  login: string;
  exp: number; // segundos desde 1970
}

export async function assinar(dados: Sessao, segredo: string): Promise<string> {
  const corpo = b64url(enc.encode(JSON.stringify(dados)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await chave(segredo), enc.encode(corpo)));
  return `${corpo}.${b64url(sig)}`;
}

export async function verificar(valor: string | undefined, segredo: string, agora = Date.now()): Promise<Sessao | null> {
  if (!valor || segredo.length < 32) return null;
  const [corpo, sig] = valor.split(".");
  if (!corpo || !sig) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", await chave(segredo), deB64url(sig), enc.encode(corpo));
  } catch {
    return null;
  }
  if (!ok) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(deB64url(corpo))) as Sessao;
    return typeof s.login === "string" && s.exp * 1000 > agora ? s : null;
  } catch {
    return null;
  }
}

export function lerCookie(req: Request, nome: string): string | undefined {
  const c = req.headers.get("Cookie") ?? "";
  for (const parte of c.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === nome) return v.join("=");
  }
  return undefined;
}

export function cookie(nome: string, valor: string, maxIdade: number): string {
  // HttpOnly: o JavaScript da página não consegue ler. Secure: só via HTTPS.
  // SameSite=Lax: outros sites não conseguem usar a sessão para fazer pedidos POST.
  return `${nome}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxIdade}`;
}

export function aleatorio(bytes = 24): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Comparação em tempo constante, para o "state" do OAuth. */
export function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
