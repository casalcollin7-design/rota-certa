import { describe, expect, it } from "vitest";
import { emReais, linkKayak } from "../src/lib/links";

describe("links em reais", () => {
  it("monta o Kayak Brasil com rota, datas e pessoas", () => {
    expect(linkKayak("GRU", "SCL", "2027-03-11", "2027-03-18", 2)).toBe("https://www.kayak.com.br/flights/GRU-SCL/2027-03-11/2027-03-18/2adults");
    expect(linkKayak("GRU", "BUE", "2027-03-11", "", 1)).toBe("https://www.kayak.com.br/flights/GRU-BUE/2027-03-11/1adults");
  });

  it("troca o link da Aviasales (dólar) pelo do Kayak (reais)", () => {
    const av = "https://www.aviasales.com/search/GRU1203BUE19031?t=AC1804&expected_price=2057";
    expect(emReais(av, "2027-03-12", "2027-03-19")).toBe("https://www.kayak.com.br/flights/GRU-BUE/2027-03-12/2027-03-19/1adults");
    expect(emReais("https://www.aviasales.com/search/GRU1103SCL2", "2027-03-11", "")).toBe("https://www.kayak.com.br/flights/GRU-SCL/2027-03-11/2adults");
  });

  it("link que não é da Aviasales fica como está", () => {
    expect(emReais("https://exemplo.com/x", "2027-03-11", "2027-03-18")).toBe("https://exemplo.com/x");
  });
});
