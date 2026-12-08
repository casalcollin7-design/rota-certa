import { describe, expect, it } from "vitest";
import { lerCsv } from "../src/lib/csv";
import { melhorDisponivel, noPeriodoAtual, paraObservacoes } from "../src/lib/dados";
import { dataCurta, trecho } from "../src/lib/formato";

const CAB = "coletado_em,consulta_id,fonte,tipo_dado,origem,destino,ida,volta,adultos,preco_total_brl,preco_por_adulto_brl,companhia,escalas,moeda_original,preco_original,link";
const obs = (linhas: string[]) => paraObservacoes(lerCsv([CAB, ...linhas].join("\n")), "real");

describe("datas sempre com o ano", () => {
  it("mostra dia, mês e ano", () => {
    expect(dataCurta("2027-03-11")).toBe("11/03/2027");
    expect(trecho("2027-03-11", "2027-03-18")).toBe("11/03/2027 a 18/03/2027");
    expect(trecho("2027-03-11", "")).toBe("11/03/2027, só ida");
  });
});

describe("o painel não mostra preço de período que já passou nem de datas antigas", () => {
  const dados = obs([
    // pesquisa antiga de abril/2026: a viagem já passou
    "2026-03-01T12:00:00+00:00,scl,travelpayouts,cache,GRU,SCL,2026-04-08,2026-04-14,2,2000,1000,LA,0,BRL,,",
    // datas antigas da mesma pesquisa (antes de você mudar para março/2027)
    "2026-12-04T12:00:00+00:00,scl,travelpayouts,cache,GRU,SCL,2027-05-20,2027-05-27,2,2500,1250,LA,0,BRL,,",
    // datas atuais
    "2026-12-01T12:00:00+00:00,scl,travelpayouts,cache,GRU,SCL,2027-03-11,2027-03-18,2,3900,1950,H2,0,BRL,,",
    // "datas próximas" (até 3 dias de folga) também valem
    "2026-12-01T12:00:00+00:00,scl,travelpayouts,cache,GRU,SCL,2027-03-14,2027-03-21,2,3800,1900,H2,0,BRL,,",
  ]);
  const janela = { idas: ["2027-03-11", "2027-03-12"], hoje: "2026-12-06" };

  it("fica só com as idas futuras e dentro das datas atuais", () => {
    expect(noPeriodoAtual(dados, janela).map((o) => o.ida)).toEqual(["2027-03-11", "2027-03-14"]);
  });

  it("o último preço mostrado é das datas atuais, não das antigas", () => {
    const m = melhorDisponivel(dados, "scl", janela)!;
    // as datas de maio (R$ 2.500, coletadas depois) ficam de fora; vale o melhor das datas atuais
    expect(m.resumo.ultimo.ida).toBe("2027-03-14");
    expect(m.resumo.ultimo.preco).toBe(3800);
    expect(m.resumo.minimo).toBe(3800);
  });

  it("depois que a viagem passa, não sobra preço velho no painel", () => {
    expect(melhorDisponivel(dados, "scl", { idas: ["2027-03-11"], hoje: "2027-03-20" })).toBeNull();
  });
});
