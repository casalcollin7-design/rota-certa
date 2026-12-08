import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Base, buscar, cidadeDe, descrever, normalizar } from "../src/lib/aeroportos";

// A lista de verdade, a mesma que o app baixa.
const base: Base = JSON.parse(readFileSync(new URL("../public/aeroportos.json", import.meta.url), "utf-8"));
const codigos = (texto: string) => buscar(base, texto).map((o) => o.codigo);

describe("normalizar", () => {
  it("ignora acento, maiúscula e pontuação", () => {
    expect(normalizar("  São Paulo/Guarulhos ")).toBe("sao paulo guarulhos");
    expect(normalizar("BOGOTÁ")).toBe("bogota");
  });
});

describe("buscar aeroporto", () => {
  it("São Paulo traz a opção de todos os aeroportos e depois GRU, Congonhas e Viracopos", () => {
    const r = codigos("São Paulo");
    expect(r.slice(0, 4)).toEqual(["SAO", "GRU", "CGH", "VCP"]);
  });

  it("funciona sem acento e em minúsculas", () => {
    expect(codigos("sao paulo")[0]).toBe("SAO");
    expect(codigos("bogota")).toContain("BOG");
    expect(codigos("montevideu")).toContain("MVD");
  });

  it("acha pelo código, pelo nome do aeroporto e por apelido", () => {
    expect(codigos("gru")[0]).toBe("GRU");
    expect(codigos("congonhas")[0]).toBe("CGH");
    expect(codigos("cumbica")).toContain("GRU");
    expect(codigos("Punta Cana")[0]).toBe("PUJ");
  });

  it("aceita cidade em inglês e em português", () => {
    expect(codigos("Nova York")[0]).toBe("NYC");
    expect(codigos("New York")).toContain("JFK");
  });

  it("não procura com menos de 2 letras e limita a 8 opções", () => {
    expect(buscar(base, "s")).toEqual([]);
    expect(buscar(base, "san").length).toBeLessThanOrEqual(8);
  });
});

describe("descrever e cidadeDe", () => {
  it("descreve código de aeroporto e de cidade", () => {
    expect(descrever(base, "SCL")?.detalhe).toBe("Santiago, Chile");
    expect(descrever(base, "BUE")?.detalhe).toContain("EZE, AEP");
    expect(descrever(base, "XXX")).toBeNull();
  });

  it("dá o nome da cidade, ou o próprio código se não souber", () => {
    expect(cidadeDe(base, "EZE")).toBe("Buenos Aires");
    expect(cidadeDe(base, "SAO")).toBe("São Paulo");
    expect(cidadeDe(base, "ZZZ")).toBe("ZZZ");
    expect(cidadeDe(null, "GRU")).toBe("GRU");
  });

  it("os aeroportos do cenário de homologação estão todos na lista", () => {
    for (const c of ["GRU", "BUE", "SCL", "PUJ", "CTG", "ADZ"]) expect(descrever(base, c), c).not.toBeNull();
  });
});
