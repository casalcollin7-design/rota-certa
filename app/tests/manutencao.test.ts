// Avisos de manutenção: token do servidor perto de vencer e "hoje" no horário de Brasília.
import { describe, expect, it } from "vitest";
import { avisoToken, diasParaVencer, montarDados } from "../src/lib/api";
import { hojeBrasilia } from "../src/lib/consulta";

const VENCE = "2027-12-04 00:00:00 UTC"; // formato do cabeçalho github-authentication-token-expiration

describe("token do servidor perto de vencer", () => {
  it("conta os dias até o vencimento", () => {
    expect(diasParaVencer(VENCE, Date.parse("2027-11-24T00:00:00Z"))).toBe(10);
    expect(diasParaVencer(null)).toBeNull();
    expect(diasParaVencer("formato estranho")).toBeNull();
  });

  it("só avisa nos últimos 45 dias, com a data", () => {
    expect(avisoToken(VENCE, Date.parse("2027-06-01T00:00:00Z"))).toBeNull();
    const aviso = avisoToken(VENCE, Date.parse("2027-11-24T00:00:00Z"));
    expect(aviso).toContain("vence em 10 dias (04/12/2027)");
    expect(aviso).toContain("Renovar o token");
    expect(avisoToken(VENCE, Date.parse("2027-12-05T00:00:00Z"))).toContain("venceu");
  });

  it("o aviso aparece no Painel junto dos outros", () => {
    const d = montarDados({ "config/consultas.csv": "consulta_id\n", "data/processed/observacoes_preco.csv": "x\n" }, "main", "2020-01-01 00:00:00 UTC");
    expect(d.avisos[0]).toContain("venceu");
    expect(d.avisos.join(" ")).not.toMatch(/PR \d/); // nada de "faça o merge do PR 2" (já foi feito)
  });
});

describe("hoje no horário de Brasília", () => {
  it("às 22 h de Brasília ainda é o mesmo dia (em UTC já seria amanhã)", () => {
    expect(hojeBrasilia(new Date("2027-03-11T01:00:00Z"))).toBe("2027-03-10");
    expect(hojeBrasilia(new Date("2027-03-11T12:00:00Z"))).toBe("2027-03-11");
  });
});
