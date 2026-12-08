import { useEffect, useMemo, useState } from "react";
import { calendario as buscarCalendario, ErroApi } from "../lib/api";
import {
  type Calendario, calendarioSimulado, classificar, type Faixa, gradeDoMes, nomeMes, precoCurto, somarMeses,
} from "../lib/calendario";
import { dataCurta, reais } from "../lib/formato";

// Guarda os meses já vistos enquanto o app está aberto (o servidor também guarda por 6 h).
const memoria = new Map<string, Promise<Calendario>>();

const NOME_FAIXA: Record<Faixa, string> = { barato: "mais barato", medio: "médio", caro: "mais caro" };
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

interface Props {
  origem: string;
  destino: string;
  diretos: string;
  soIda: boolean;
  idas: string[];
  voltas: string[];
  mudar: (idas: string[], voltas: string[]) => void;
  minimo: string;
  demo: boolean;
}

/** Diferença em dias entre duas datas AAAA-MM-DD. */
const noites = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

/**
 * O que um toque faz, num calendário só:
 * - só ida: o dia tocado é a ida;
 * - ida e volta: o 1º toque é a ida e o 2º, a volta. Um toque antes da ida troca a ida.
 *   Com as duas escolhidas, o próximo toque começa de novo (nova ida).
 * Pesquisas antigas com várias datas aparecem todas marcadas até o primeiro toque.
 */
export function proximaSelecao(soIda: boolean, idas: string[], voltas: string[], dia: string): [string[], string[]] {
  const ida = idas.length === 1 ? idas[0] : undefined;
  if (soIda || !ida || voltas.length > 0 || dia <= ida) return [[dia], []];
  return [[ida], [dia]];
}

export function CalendarioPrecos({ origem, destino, diretos, soIda, idas, voltas, mudar, minimo, demo }: Props) {
  const varias = idas.length > 1 || voltas.length > 1; // pesquisa antiga com datas flexíveis
  const ida = !varias ? idas[0] : undefined;
  const volta = !varias ? voltas[0] : undefined;
  // Escolhida a ida, os preços passam a ser os da volta para aquela ida.
  const idaFixa = !soIda && ida ? ida : undefined;
  const tocar = (dia: string) => mudar(...proximaSelecao(soIda, varias ? [] : idas, varias ? [] : voltas, dia));
  const [mes, setMes] = useState(() => (idas[0] ?? minimo).slice(0, 7));
  const [cal, setCal] = useState<Calendario | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const rotaPronta = /^[A-Z]{3}$/.test(origem) && /^[A-Z]{3}$/.test(destino) && origem !== destino;

  // Se a data mínima passar do mês mostrado (ex.: escolheu a ida em abril), acompanha.
  useEffect(() => {
    if (mes < minimo.slice(0, 7)) setMes(minimo.slice(0, 7));
  }, [minimo, mes]);

  useEffect(() => {
    if (!rotaPronta) {
      setCal(null);
      return;
    }
    let vivo = true;
    const chave = [origem, destino, mes, idaFixa ?? "", diretos, demo, soIda].join("|");
    if (!memoria.has(chave)) {
      memoria.set(
        chave,
        demo
          ? Promise.resolve(calendarioSimulado(mes, destino, idaFixa))
          : buscarCalendario({ origem, destino, mes, ida: idaFixa, diretos, soIda }).catch((e) => {
              memoria.delete(chave); // erro não fica guardado: tenta de novo na próxima
              throw e;
            }),
      );
    }
    setCarregando(true);
    setErro(null);
    memoria
      .get(chave)!
      .then((c) => vivo && setCal(c))
      .catch((e) => vivo && (setCal(null), setErro(e instanceof ErroApi ? e.message : String(e))))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [rotaPronta, origem, destino, mes, idaFixa, diretos, demo, soIda]);

  const dias = useMemo(() => cal?.dias ?? {}, [cal]);
  const faixas = useMemo(() => classificar(dias), [dias]);
  const maisBarato = useMemo(
    () => Object.entries(dias).filter(([d]) => d >= minimo && (!idaFixa || d > idaFixa)).sort((a, b) => a[1].preco - b[1].preco)[0],
    [dias, minimo, idaFixa],
  );
  const simulado = cal?.tipo_dado === "simulado";
  const podeVoltar = mes > minimo.slice(0, 7);

  return (
    <fieldset className="calendario">
      <legend>{soIda ? "Data da ida" : "Datas da viagem"}</legend>
      <p className="cal-passo" aria-live="polite">
        {varias ? "Toque num dia para escolher datas novas."
          : soIda ? (ida ? "Para trocar, toque em outro dia." : "Toque no dia da ida.")
          : !ida ? "Toque no dia da ida."
          : !volta ? "Agora toque no dia da volta."
          : "Para trocar, toque num novo dia de ida."}
      </p>
      <div className="cal-topo">
        <button type="button" className="cal-seta" onClick={() => setMes(somarMeses(mes, -1))} disabled={!podeVoltar} aria-label="Mês anterior">‹</button>
        <strong className="cal-mes">{nomeMes(mes)}</strong>
        <button type="button" className="cal-seta" onClick={() => setMes(somarMeses(mes, 1))} aria-label="Próximo mês">›</button>
      </div>

      <table className="cal-grade" aria-busy={carregando}>
        <thead>
          <tr>{SEMANA.map((s, i) => <th key={i} scope="col">{s}</th>)}</tr>
        </thead>
        <tbody>
          {gradeDoMes(mes).map((semana, i) => (
            <tr key={i}>
              {semana.map((dia, j) => {
                if (!dia) return <td key={j} />;
                const p = dias[dia];
                const faixa = p ? faixas[dia] : undefined;
                const ehIda = idas.includes(dia);
                const ehVolta = voltas.includes(dia);
                const marcado = ehIda || ehVolta;
                const entre = !!ida && !!volta && dia > ida && dia < volta;
                const passado = dia < minimo;
                // Mostrando preços da volta: dias antes da ida não têm preço (tocar troca a ida).
                const semPreco = passado || (!!idaFixa && dia <= idaFixa);
                const rotuloDia = [
                  `${Number(dia.slice(8))} de ${nomeMes(mes).split(" ")[0]}`,
                  p ? `${reais(p.preco)} por pessoa` : "",
                  faixa ? NOME_FAIXA[faixa] : "",
                  ehIda ? "ida escolhida" : ehVolta ? "volta escolhida" : "",
                ].filter(Boolean).join(", ");
                return (
                  <td key={j}>
                    <button
                      type="button"
                      className={`cal-dia${faixa && !semPreco ? ` cal-${faixa}` : ""}${marcado ? " cal-marcado" : ""}${entre ? " cal-entre" : ""}`}
                      disabled={passado}
                      aria-pressed={marcado}
                      aria-label={rotuloDia}
                      onClick={() => tocar(dia)}
                    >
                      <span className="cal-num">{Number(dia.slice(8))}</span>
                      <span className="cal-preco">
                        {!varias && ehIda ? "ida" : !varias && ehVolta ? "volta" : p && !semPreco ? precoCurto(p.preco) : carregando && !semPreco ? "…" : ""}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {!rotaPronta && <p className="cal-nota">Escolha origem e destino para ver o preço de cada dia.</p>}
      {erro && <p className="cal-nota cal-erro">Não consegui os preços deste mês: {erro}</p>}
      {cal?.indisponivel && <p className="cal-nota">{cal.indisponivel}</p>}
      {rotaPronta && cal && !cal.indisponivel && (
        <>
          <ul className="cal-legenda" aria-label="Legenda">
            <li><i className="cal-barato" /> mais barato</li>
            <li><i className="cal-medio" /> médio</li>
            <li><i className="cal-caro" /> mais caro</li>
          </ul>
          {maisBarato && (
            <p className="cal-melhor">
              {idaFixa ? "Volta mais barata no mês" : "Ida mais barata no mês"}: <strong>{dataCurta(maisBarato[0])}</strong> · {reais(maisBarato[1].preco)} por pessoa
            </p>
          )}
          {!Object.keys(dias).length && !carregando && (
            <p className="cal-nota">Ninguém pesquisou esta rota neste mês nos últimos 2 dias, então não há preço para mostrar. Você ainda pode escolher as datas.</p>
          )}
          <p className="cal-nota">
            {simulado ? (
              <><span className="selo selo-simulado">SIMULADO</span> Preços inventados da demonstração.</>
            ) : (
              <>Preço por pessoa, {soIda ? "só ida" : `ida e volta${idaFixa ? `, saindo em ${dataCurta(idaFixa)}` : ""}`}. É o menor visto por outros viajantes nas últimas 48 h (dado grátis, em cache): na hora da compra pode estar diferente.</>
            )}
          </p>
        </>
      )}

      {varias && (
        <p className="cal-resumo">
          Datas atuais: ida {idas.map(dataCurta).join(", ")}{voltas.length > 0 && <> · volta {voltas.map(dataCurta).join(", ")}</>}
        </p>
      )}
      {!varias && ida && (
        <p className="cal-resumo">
          <span>Ida <strong>{dataCurta(ida)}</strong></span>
          {!soIda && <span>Volta <strong>{volta ? dataCurta(volta) : "—"}</strong></span>}
          {volta && <span>{noites(ida, volta)} {noites(ida, volta) === 1 ? "noite" : "noites"}</span>}
          <button type="button" className="botao-texto" onClick={() => mudar([], [])}>Limpar</button>
        </p>
      )}
    </fieldset>
  );
}
