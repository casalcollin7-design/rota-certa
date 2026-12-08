// Dados de DEMONSTRAÇÃO: inventados, só para ver o app funcionando sem entrar.
import type { Periodo, Postais } from "./api";
// Não usam nenhum dado seu e são todos marcados como "simulado".
import type { AlertaGoogle, Consulta, Dados, Observacao } from "./dados";

function sorteio(semente: number) {
  let s = semente;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const consultas: Consulta[] = [
  { consulta_id: "demo_mvd", descricao: "São Paulo (GRU) → Montevidéu (MVD)", origem: "GRU", destino: "MVD", idas: ["2027-04-08"], voltas: ["2027-04-14"], adultos: 2, diretos: "preferir", preco_alvo_brl: 2600, ativo: true },
  { consulta_id: "demo_lim", descricao: "São Paulo (GRU) → Lima (LIM)", origem: "GRU", destino: "LIM", idas: ["2027-04-08"], voltas: ["2027-04-15"], adultos: 2, diretos: "sim", preco_alvo_brl: null, ativo: true },
  { consulta_id: "demo_bog", descricao: "São Paulo (GRU) → Bogotá (BOG)", origem: "GRU", destino: "BOG", idas: ["2027-04-09"], voltas: ["2027-04-16"], adultos: 2, diretos: "preferir", preco_alvo_brl: null, ativo: true },
];

export function dadosDemonstracao(agora = Date.now()): Dados {
  const r = sorteio(42);
  const observacoes: Observacao[] = [];
  const execucoes: Dados["execucoes"] = [];
  const bases: Record<string, number> = { demo_mvd: 2900, demo_lim: 3700, demo_bog: 4300 };
  for (let k = 23; k >= 0; k--) {
    const quando = new Date(agora - k * 3 * 3600_000).toISOString().slice(0, 19) + "+00:00";
    execucoes.push({ inicio: quando, modo: "simulado", pasta: "simulado", consultas: 3, buscas: 3, cotacoes: 3, erros: 0, alertas: 0 });
    for (const c of consultas) {
      const tendencia = 1 - (23 - k) * 0.006;
      const preco = Math.round(bases[c.consulta_id] * tendencia * (0.94 + r() * 0.12));
      observacoes.push({
        coletado_em: quando, consulta_id: c.consulta_id, fonte: "demonstracao", tipo_dado: "simulado",
        ida: c.idas[0], volta: c.voltas[0] ?? "", adultos: 2, preco_total_brl: preco,
        companhia: "(exemplo)", escalas: r() > 0.6 ? 1 : 0, link: "", modo: "simulado",
      });
    }
  }
  const google: AlertaGoogle[] = Array.from({ length: 14 }, (_, i) => ({
    recebido_em: new Date(agora - (14 - i) * 5 * 86400_000).toISOString(),
    monitor_id: "demo_google_mvd", tipo: "voo", item: "São Paulo para Montevidéu",
    preco_brl: Math.round(1500 + r() * 500), passageiros: "1", tipo_dado: "simulado",
  }));
  return {
    consultas, google, observacoes, execucoes,
    monitoramentos: [{ monitor_id: "demo_google_mvd", tipo: "voo", descricao: "Alerta do Google: GRU → MVD (exemplo)", ida: "2027-04-08", volta: "2027-04-14", passageiros: "1", ativo: true }],
    alertas: [{ enviado_em: execucoes[execucoes.length - 4].inicio, consulta_id: "demo_mvd", tipo_dado: "simulado", preco_total_brl: 2580, motivos: "abaixo do preço-alvo", canais: "telegram", pasta: "simulado" }],
    avisos: [],
    demonstracao: true,
  };
}

/** Cartões-postais de demonstração: preços inventados, marcados como simulados. */
export function postaisDemonstracao(): Postais {
  const p = (preco: number, ida: string, volta: string): Periodo => ({ preco, ida, volta, escalas: 0, companhia: "(exemplo)", link: "" });
  return {
    tipo_dado: "simulado",
    destinos: {
      MVD: { melhor: p(980, "2027-02-03", "2027-02-09"), outros: [p(1120, "2027-03-10", "2027-03-15")] },
      LIM: { melhor: p(1390, "2027-01-20", "2027-01-27"), outros: [] },
      BOG: { melhor: p(1650, "2027-03-02", "2027-03-09"), outros: [p(1810, "2027-04-14", "2027-04-20")] },
    },
    descobertas: [
      { destino: "LIS", ...p(3200, "2027-02-10", "2027-02-20") },
      { destino: "SCL", ...p(1250, "2027-01-15", "2027-01-21") },
    ],
  };
}
