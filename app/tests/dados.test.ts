import { describe, expect, it } from "vitest";
import { lerCsv } from "../src/lib/csv";
import { melhorDisponivel, paraObservacoes, resumir, serieDaConsulta } from "../src/lib/dados";
import { montarDados } from "../src/lib/api";

// Mesmo formato que o monitor em Python grava (observacoes_monitor.csv).
const CAB = "coletado_em,consulta_id,fonte,tipo_dado,origem,destino,ida,volta,adultos,preco_total_brl,preco_por_adulto_brl,companhia,escalas,moeda_original,preco_original,link";
const obs = (linhas: string[]) => lerCsv([CAB, ...linhas].join("\n"));

describe("série de preços", () => {
  const real = paraObservacoes(obs([
    "2026-12-01T12:00:00+00:00,mar27_scl,travelpayouts,cache,GRU,SCL,2027-03-11,2027-03-18,2,4000,2000,LA,0,BRL,,",
    "2026-12-01T12:00:00+00:00,mar27_scl,travelpayouts,cache,GRU,SCL,2027-03-12,2027-03-19,2,3600,1800,JJ,0,BRL,,",
    "2026-12-01T15:00:00+00:00,mar27_scl,travelpayouts,cache,GRU,SCL,2027-03-11,2027-03-18,2,3300,1650,LA,1,BRL,,",
  ]), "real");

  it("pega o menor preço de cada execução, em ordem de tempo", () => {
    const s = serieDaConsulta(real, "mar27_scl", "real");
    expect(s.map((p) => p.preco)).toEqual([3600, 3300]);
    expect(s[0].ida).toBe("2027-03-12");
  });

  it("calcula variação, mínimo e mediana", () => {
    const r = resumir(serieDaConsulta(real, "mar27_scl", "real"))!;
    expect(r.minimo).toBe(3300);
    expect(r.mediana).toBe(3450);
    expect(r.variacao).toBeCloseTo(-300 / 3600);
  });

  it("nunca mistura real com simulado e prefere o real", () => {
    const sim = paraObservacoes(obs(["2026-12-02T12:00:00+00:00,mar27_scl,simulada,cache,GRU,SCL,2027-03-11,2027-03-18,2,100,50,X,0,BRL,,"]), "simulado");
    // Mesmo que o arquivo diga "cache", o que vem da pasta simulado/ vira simulado.
    expect(sim[0].tipo_dado).toBe("simulado");
    const m = melhorDisponivel([...real, ...sim], "mar27_scl")!;
    expect(m.modo).toBe("real");
    expect(m.resumo.minimo).toBe(3300);
  });

  it("cai para o simulado só quando não existe real, e marca", () => {
    const sim = paraObservacoes(obs(["2026-12-02T12:00:00+00:00,mar27_bue,simulada,simulado,GRU,BUE,2027-03-11,2027-03-18,2,100,50,X,0,BRL,,"]), "simulado");
    expect(melhorDisponivel([...real, ...sim], "mar27_bue")!.modo).toBe("simulado");
    expect(melhorDisponivel(real, "nada")).toBeNull();
  });
});

describe("montarDados", () => {
  it("avisa quando faltam arquivos no ramo e ignora alertas ambíguos", () => {
    const d = montarDados({
      "config/consultas.csv": null,
      "data/processed/observacoes_preco.csv":
        "recebido_em,mensagem_id,monitor_id,tipo,item,preco_brl,preco_anterior_brl,nota_google,passageiros,fonte,tipo_dado,origem_texto\n" +
        "2026-09-02T00:09:39+00:00,x,voo_puj,voo,para Punta Cana,1391.0,2034.0,,1,google_alertas_email,email_alerta,assunto\n" +
        "2026-08-30T01:24:23+00:00,y,ambiguo:voo_ba_gru|voo_ba_sp_cpq,voo,para Buenos Aires,6645.0,5534.0,,,google_alertas_email,email_alerta,assunto\n",
    }, "main");
    expect(d.consultas).toEqual([]);
    expect(d.google).toHaveLength(1);
    expect(d.avisos.join(" ")).toMatch(/config\/consultas.csv/);
    expect(d.avisos.join(" ")).toMatch(/Travelpayouts/);
  });
});
