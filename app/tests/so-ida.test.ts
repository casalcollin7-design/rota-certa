import { describe, expect, it } from "vitest";
import { combinacoes, type Formulario, montarLinha, validar } from "../src/lib/consulta";
import { proximaSelecao } from "../src/componentes/CalendarioPrecos";
import { montarUrl } from "../worker/calendario";

const base: Formulario = {
  origem: "GRU", destino: "SCL", soIda: true, idas: ["2027-03-11"], voltas: [], adultos: 2,
  diretos: "preferir", precoAlvo: "", descricao: "", observacao: "",
};

describe("só ida", () => {
  it("vale sem volta e grava a coluna voltas em branco", () => {
    expect(validar(base, "2026-12-05")).toEqual([]);
    expect(combinacoes(base)).toBe(1);
    expect(montarLinha(base, "mar27_scl")).toContain(",2027-03-11,,2,");
  });
  it("ida e volta continua exigindo a volta", () => {
    expect(validar({ ...base, soIda: false }, "2026-12-05")).toContain("Escolha a data de volta (ou marque “Só ida”).");
  });
  it("calendário só ida pede one_way e não manda volta", () => {
    const u = new URL(montarUrl({ origem: "GRU", destino: "SCL", mes: "2027-03", soDiretos: false, soIda: true }, "2027-03"));
    expect(u.searchParams.get("one_way")).toBe("true");
    expect(u.searchParams.has("return_at")).toBe(false);
  });
});

describe("calendário único: 1º toque ida, 2º volta", () => {
  it("escolhe ida, depois volta, e recomeça no terceiro toque", () => {
    let [i, v] = proximaSelecao(false, [], [], "2027-03-11");
    expect([i, v]).toEqual([["2027-03-11"], []]);
    [i, v] = proximaSelecao(false, i, v, "2027-03-19");
    expect([i, v]).toEqual([["2027-03-11"], ["2027-03-19"]]);
    [i, v] = proximaSelecao(false, i, v, "2027-03-20");
    expect([i, v]).toEqual([["2027-03-20"], []]);
  });
  it("toque antes da ida troca a ida", () => {
    expect(proximaSelecao(false, ["2027-03-11"], [], "2027-03-08")).toEqual([["2027-03-08"], []]);
  });
  it("só ida: cada toque é a ida", () => {
    expect(proximaSelecao(true, ["2027-03-11"], [], "2027-03-19")).toEqual([["2027-03-19"], []]);
  });
});
