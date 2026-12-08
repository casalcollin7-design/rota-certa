import { describe, expect, it } from "vitest";
import { nomeDe, type Env } from "../worker/index";

const env = (NOMES?: string) => ({ NOMES } as unknown as Env);

describe("nome de exibição", () => {
  it("acha o nome do login, sem ligar para maiúsculas", () => {
    expect(nomeDe(env("usuario-exemplo=Maria Silva"), "Usuario-Exemplo")).toBe("Maria Silva");
    expect(nomeDe(env("ana=Ana Souza, bia = Bia Lima"), "bia")).toBe("Bia Lima");
  });
  it("sem nome cadastrado, devolve vazio (o app mostra o login)", () => {
    expect(nomeDe(env(), "ana")).toBeUndefined();
    expect(nomeDe(env("ana="), "ana")).toBeUndefined();
    expect(nomeDe(env("ana=Ana"), "outra")).toBeUndefined();
  });
});
