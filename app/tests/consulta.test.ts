import { describe, expect, it } from "vitest";
import { acrescentarLinha, combinacoes, type Formulario, gerarId, lerReais, montarLinha, validar } from "../src/lib/consulta";
import { lerCsv } from "../src/lib/csv";

const CSV = `consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos,preco_alvo_brl,ativo,observacao
mar27_scl,São Paulo (GRU) → Santiago (SCL),GRU,SCL,2027-03-11|2027-03-12,2027-03-18|2027-03-19,2,preferir,,sim,
`;

const f: Formulario = {
  origem: "GRU", destino: "MVD", soIda: false, idas: ["2027-03-12", "2027-03-11"], voltas: ["2027-03-18"],
  adultos: 2, diretos: "preferir", precoAlvo: "3.500", descricao: "", observacao: "Alternativa a Buenos Aires, com ferry",
};

describe("nova pesquisa", () => {
  it("entende valores em reais escritos do jeito brasileiro", () => {
    expect([lerReais("3.500"), lerReais("3500"), lerReais("3.500,90"), lerReais("R$ 12.000"), lerReais("3,5")]).toEqual([3500, 3500, 3500.9, 12000, 3.5]);
    expect(lerReais("")).toBeNaN();
  });

  it("valida códigos, datas e adultos", () => {
    expect(validar(f, "2026-12-04")).toEqual([]);
    const ruim = validar({ ...f, origem: "GR", destino: "GR", idas: ["2026-01-01"], voltas: ["2025-12-31"], adultos: 0 }, "2026-12-04");
    expect(ruim.length).toBeGreaterThanOrEqual(4);
    expect(validar({ ...f, idas: ["2027-03-20"], voltas: ["2027-03-18"] }, "2026-12-04")).toContain("Nenhuma volta cai depois de alguma ida.");
  });

  it("conta só as combinações com volta depois da ida", () => {
    expect(combinacoes({ idas: ["2027-03-11", "2027-03-12"], voltas: ["2027-03-12", "2027-03-18"] })).toBe(3);
  });

  it("gera id no padrão e não repete", () => {
    expect(gerarId(f, [])).toBe("mar27_mvd");
    expect(gerarId(f, ["mar27_mvd"])).toBe("mar27_mvd_2");
    expect(gerarId({ ...f, origem: "VCP" }, [])).toBe("mar27_vcp_mvd");
  });

  it("monta uma linha que o monitor em Python consegue ler", () => {
    const linha = montarLinha(f, "mar27_mvd");
    const novo = acrescentarLinha(CSV, linha);
    const r = lerCsv(novo);
    expect(r).toHaveLength(2);
    expect(r[1]).toMatchObject({
      consulta_id: "mar27_mvd", origem: "GRU", destino: "MVD", idas: "2027-03-11|2027-03-12",
      voltas: "2027-03-18", adultos: "2", diretos: "preferir", preco_alvo_brl: "3500", ativo: "sim",
      descricao: "GRU → MVD", observacao: "Alternativa a Buenos Aires, com ferry",
    });
    expect(novo.startsWith(CSV)).toBe(true); // não mexe nas linhas que já existiam
  });

  it("recusa id repetido e cabeçalho diferente", () => {
    expect(() => acrescentarLinha(CSV, montarLinha(f, "mar27_scl"))).toThrow(/Já existe/);
    expect(() => acrescentarLinha("a,b\n", montarLinha(f, "x"))).toThrow(/cabeçalho/);
  });
});
