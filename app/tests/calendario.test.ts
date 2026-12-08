import { describe, expect, it } from "vitest";
import { lerResposta, mesSeguinte, montarUrl } from "../worker/calendario";

describe("calendário (servidor)", () => {
  it("vira o ano no mês seguinte", () => {
    expect(mesSeguinte("2027-03")).toBe("2027-04");
    expect(mesSeguinte("2026-12")).toBe("2027-01");
  });

  it("calendário da volta agrupa pela data de volta, com a ida fixa", () => {
    const u = new URL(montarUrl({ origem: "GRU", destino: "SCL", mes: "2027-03", ida: "2027-03-11", soDiretos: true }, "2027-03"));
    expect(u.searchParams.get("group_by")).toBe("return_at");
    expect(u.searchParams.get("departure_at")).toBe("2027-03-11");
    expect(u.searchParams.get("direct")).toBe("true");
    expect(u.searchParams.get("currency")).toBe("brl");
    expect(u.searchParams.has("token")).toBe(false);
  });

  it("na volta, usa a data de volta como dia e descarta outra ida", () => {
    const p = { origem: "GRU", destino: "SCL", mes: "2027-03", ida: "2027-03-11", soDiretos: false };
    const dias = lerResposta({ success: true, data: {
      a: { price: 2000, departure_at: "2027-03-11T10:00", return_at: "2027-03-18T10:00", transfers: 1, return_transfers: 0 },
      b: { price: 1000, departure_at: "2027-03-12T10:00", return_at: "2027-03-19T10:00" },
    } }, p);
    expect(Object.keys(dias)).toEqual(["2027-03-18"]);
    expect(dias["2027-03-18"].escalas).toBe(1);
  });

  it("explica quando o Travelpayouts recusa", () => {
    expect(() => lerResposta({ success: false, error: "Unauthorized" }, { origem: "GRU", destino: "SCL", mes: "2027-03", soDiretos: false })).toThrow(/Unauthorized/);
  });
});
