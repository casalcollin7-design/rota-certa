import type { Ponto } from "../lib/dados";
import { dataCurta, reais } from "../lib/formato";

/** Gráfico de linha simples em SVG: preço ao longo do tempo, com o mínimo e o preço-alvo. */
export function Grafico({ pontos, alvo, simulado }: { pontos: Ponto[]; alvo?: number | null; simulado?: boolean }) {
  if (pontos.length < 2) return <p className="vazio">Ainda não há pontos suficientes para desenhar o gráfico.</p>;
  const L = 340, A = 170, m = { e: 8, d: 8, t: 14, b: 22 };
  const tempos = pontos.map((p) => new Date(p.quando).getTime());
  const precos = pontos.map((p) => p.preco);
  const valores = alvo ? [...precos, alvo] : precos;
  let min = Math.min(...valores), max = Math.max(...valores);
  const folga = (max - min) * 0.12 || max * 0.05;
  min -= folga; max += folga;
  const t0 = Math.min(...tempos), t1 = Math.max(...tempos) || t0 + 1;
  const x = (t: number) => m.e + ((t - t0) / (t1 - t0 || 1)) * (L - m.e - m.d);
  const y = (v: number) => m.t + (1 - (v - min) / (max - min)) * (A - m.t - m.b);
  const linha = pontos.map((p, i) => `${i ? "L" : "M"}${x(tempos[i]).toFixed(1)},${y(p.preco).toFixed(1)}`).join(" ");
  const menor = Math.min(...precos);
  const iMenor = precos.indexOf(menor);
  const ultimo = pontos.length - 1;
  return (
    <figure className={simulado ? "grafico grafico-simulado" : "grafico"}>
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={`Preço de ${reais(precos[0])} a ${reais(precos[ultimo])}; mínimo ${reais(menor)}`}>
        {alvo ? (
          <g className="g-alvo">
            <line x1={m.e} x2={L - m.d} y1={y(alvo)} y2={y(alvo)} />
            <text x={L - m.d} y={y(alvo) - 4} textAnchor="end">alvo {reais(alvo)}</text>
          </g>
        ) : null}
        <path className="g-linha" d={linha} />
        <circle className="g-min" cx={x(tempos[iMenor])} cy={y(menor)} r={4.5} />
        <circle className="g-ultimo" cx={x(tempos[ultimo])} cy={y(precos[ultimo])} r={4.5} />
        <text className="g-eixo" x={m.e} y={A - 6}>{dataCurta(pontos[0].quando)}</text>
        <text className="g-eixo" x={L - m.d} y={A - 6} textAnchor="end">{dataCurta(pontos[ultimo].quando)}</text>
      </svg>
      <figcaption>
        <span className="leg leg-min">menor: {reais(menor)}</span>
        <span className="leg leg-ultimo">último: {reais(precos[ultimo])}</span>
      </figcaption>
    </figure>
  );
}
