import { describe, expect, it } from "vitest";
import { editarLinha, type Formulario, marcarAtivo, removerLinha } from "../src/lib/consulta";
import { lerCsv } from "../src/lib/csv";

const CSV = `consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos,preco_alvo_brl,ativo,observacao
mar27_bue,São Paulo (GRU) → Buenos Aires (EZE/AEP),GRU,BUE,2027-03-11|2027-03-12,2027-03-18|2027-03-19,2,preferir,,sim,BUE = todos os aeroportos
mar27_scl,"GRU → SCL, com vírgula",GRU,SCL,2027-03-11,2027-03-18,2,preferir,,sim,
`;

const f: Formulario = {
  origem: "GRU", destino: "BUE", soIda: false, idas: ["2027-04-02"], voltas: ["2027-04-09", "2027-04-10"], adultos: 2,
  diretos: "sim", precoAlvo: "4.000", descricao: "São Paulo (GRU) → Buenos Aires (EZE/AEP)", observacao: "BUE = todos os aeroportos",
};

describe("mudar pesquisa existente", () => {
  it("troca as datas mantendo o id, o estado e as outras pesquisas", () => {
    const r = lerCsv(editarLinha(CSV, "mar27_bue", f));
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ consulta_id: "mar27_bue", idas: "2027-04-02", voltas: "2027-04-09|2027-04-10", diretos: "sim", preco_alvo_brl: "4000", ativo: "sim" });
    expect(r[1]).toEqual(lerCsv(CSV)[1]);
  });

  it("não deixa trocar a rota (o histórico é dessa rota)", () => {
    expect(() => editarLinha(CSV, "mar27_bue", { ...f, destino: "MVD" })).toThrow(/pesquisa nova/);
  });

  it("mantém pausada uma pesquisa pausada ao mudar as datas", () => {
    const pausado = marcarAtivo(CSV, "mar27_bue", false);
    expect(lerCsv(pausado)[0].ativo).toBe("nao");
    expect(lerCsv(editarLinha(pausado, "mar27_bue", f))[0].ativo).toBe("nao");
    expect(lerCsv(marcarAtivo(pausado, "mar27_bue", true))[0].ativo).toBe("sim");
  });

  it("exclui só a pesquisa pedida e avisa se ela não existe", () => {
    const r = lerCsv(removerLinha(CSV, "mar27_bue"));
    expect(r.map((x) => x.consulta_id)).toEqual(["mar27_scl"]);
    expect(() => removerLinha(CSV, "nao_existe")).toThrow(/Não achei/);
  });

  it("sem mudança nenhuma, o arquivo sai idêntico", () => {
    expect(marcarAtivo(CSV, "mar27_scl", true)).toBe(CSV);
  });
});
