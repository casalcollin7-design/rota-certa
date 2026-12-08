import { describe, expect, it } from "vitest";
import { calendarioSimulado, classificar, gradeDoMes, nomeMes, precoCurto, somarMeses } from "../src/lib/calendario";

describe("calendário (app)", () => {
  it("separa barato, médio e caro comparando os dias do mês", () => {
    const dias = Object.fromEntries([1000, 1100, 1200, 1500, 1600, 1700, 2200, 2300, 2400].map((p, i) => [`d${i}`, { preco: p }]));
    const f = classificar(dias);
    expect([f.d0, f.d1, f.d2]).toEqual(["barato", "barato", "barato"]);
    expect([f.d3, f.d4, f.d5]).toEqual(["medio", "medio", "medio"]);
    expect([f.d6, f.d7, f.d8]).toEqual(["caro", "caro", "caro"]);
  });

  it("não pinta nada com poucos dias ou preços todos iguais", () => {
    expect(classificar({ a: { preco: 1 }, b: { preco: 2 }, c: { preco: 3 } })).toEqual({});
    expect(classificar({ a: { preco: 5 }, b: { preco: 5 }, c: { preco: 5 }, d: { preco: 5 } })).toEqual({});
  });

  it("o menor preço do mês é sempre barato", () => {
    const f = classificar({ a: { preco: 100 }, b: { preco: 100 }, c: { preco: 100 }, d: { preco: 900 } });
    expect(f.a).toBe("barato");
  });

  it("escreve preço curto para caber na casinha", () => {
    expect(precoCurto(870)).toBe("870");
    expect(precoCurto(1920)).toBe("1,9 mil");
    expect(precoCurto(2000)).toBe("2 mil");
    expect(precoCurto(12400)).toBe("12 mil");
  });

  it("monta março de 2027 começando na segunda-feira", () => {
    const g = gradeDoMes("2027-03");
    expect(g[0].slice(0, 2)).toEqual([null, "2027-03-01"]);
    expect(g.flat().filter(Boolean)).toHaveLength(31);
    expect(nomeMes("2027-03")).toBe("março 2027");
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(somarMeses("2027-01", -1)).toBe("2026-12");
  });

  it("demonstração é sempre simulada", () => {
    expect(calendarioSimulado("2027-03", "SCL").tipo_dado).toBe("simulado");
  });
});
