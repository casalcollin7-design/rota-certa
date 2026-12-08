import { describe, expect, it } from "vitest";
import { assinar, iguais, verificar } from "../worker/sessao";

const SEGREDO = "x".repeat(40);

describe("sessão assinada", () => {
  it("aceita o cookie que o servidor assinou", async () => {
    const v = await assinar({ login: "ana", exp: Math.floor(Date.now() / 1000) + 60 }, SEGREDO);
    expect(await verificar(v, SEGREDO)).toMatchObject({ login: "ana" });
  });
  it("recusa cookie alterado, vencido ou com outro segredo", async () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const v = await assinar({ login: "ana", exp }, SEGREDO);
    const [, sig] = v.split(".");
    const falso = btoa(JSON.stringify({ login: "intruso", exp })).replace(/=+$/, "") + "." + sig;
    expect(await verificar(falso, SEGREDO)).toBeNull();
    expect(await verificar(v, "y".repeat(40))).toBeNull();
    const vencido = await assinar({ login: "ana", exp: 1 }, SEGREDO);
    expect(await verificar(vencido, SEGREDO)).toBeNull();
    expect(await verificar(undefined, SEGREDO)).toBeNull();
    expect(await verificar(v, "curto")).toBeNull();
  });
  it("compara textos sem atalho", () => {
    expect(iguais("abc", "abc")).toBe(true);
    expect(iguais("abc", "abd")).toBe(false);
    expect(iguais("abc", "ab")).toBe(false);
  });
});
