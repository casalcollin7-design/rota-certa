import { useMemo, useState } from "react";
import { Grafico } from "../componentes/Grafico";
import { Selo } from "../componentes/Selo";
import { cidadeDe, useAeroportos } from "../lib/aeroportos";
import { type Dados, itensDoMonitor, type Modo, type Ponto, resumir, serieDaConsulta, serieGoogle } from "../lib/dados";
import { dataCurta, dataHora, reais, trecho } from "../lib/formato";
import { emReais } from "../lib/links";

interface Opcao {
  chave: string; // c:<consulta_id> ou g:<monitor_id>
  nome: string;
  grupo: "Monitor" | "Alertas do Google";
}

export function Historico({ dados }: { dados: Dados }) {
  const base = useAeroportos();
  const opcoes: Opcao[] = useMemo(
    () => [
      ...dados.consultas.map((c) => ({ chave: `c:${c.consulta_id}`, nome: base ? `${c.origem}–${c.destino} (${cidadeDe(base, c.origem)} → ${cidadeDe(base, c.destino)})` : `${c.origem}–${c.destino}`, grupo: "Monitor" as const })),
      ...dados.monitoramentos
        .filter((m) => dados.google.some((g) => g.monitor_id === m.monitor_id))
        .map((m) => ({ chave: `g:${m.monitor_id}`, nome: m.descricao, grupo: "Alertas do Google" as const })),
    ],
    [dados, base],
  );
  const [sel, setSel] = useState(() => {
    const salvo = sessionStorage.getItem("fi.sel");
    return opcoes.some((o) => o.chave === salvo) ? salvo! : opcoes[0]?.chave ?? "";
  });
  const escolher = (k: string) => { setSel(k); sessionStorage.setItem("fi.sel", k); };

  if (!opcoes.length)
    return (
      <>
        <h1>Histórico</h1>
        <p className="vazio">Ainda não há histórico. Ele cresce a cada execução do monitor e a cada alerta do Google.</p>
      </>
    );

  return (
    <>
      <h1>Histórico</h1>
      <label className="seletor">
        Rota
        <select value={sel} onChange={(e) => escolher(e.target.value)}>
          {(["Monitor", "Alertas do Google"] as const).map((g) => {
            const os = opcoes.filter((o) => o.grupo === g);
            return os.length ? (
              <optgroup key={g} label={g}>
                {os.map((o) => <option key={o.chave} value={o.chave}>{o.nome}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
      {sel.startsWith("c:") ? <HistoricoConsulta key={sel} dados={dados} id={sel.slice(2)} /> : <HistoricoGoogle key={sel} dados={dados} id={sel.slice(2)} />}
    </>
  );
}

function HistoricoConsulta({ dados, id }: { dados: Dados; id: string }) {
  const c = dados.consultas.find((x) => x.consulta_id === id)!;
  const temReal = dados.observacoes.some((o) => o.consulta_id === id && o.modo === "real");
  const temSim = dados.observacoes.some((o) => o.consulta_id === id && o.modo === "simulado");
  const [modo, setModo] = useState<Modo>(temReal ? "real" : "simulado");
  const m: Modo = temReal && temSim ? modo : temReal ? "real" : "simulado";
  const serie = serieDaConsulta(dados.observacoes, id, m);
  return (
    <>
      <p className="intro">
        {c.descricao}. Preço total para {c.adultos} adulto(s), o melhor de cada execução do monitor entre todas as datas cadastradas.
      </p>
      {temReal && temSim && (
        <fieldset className="segmentado">
          <legend>Dados</legend>
          {(["real", "simulado"] as const).map((v) => (
            <label key={v}>
              <input type="radio" name="modo" checked={m === v} onChange={() => setModo(v)} />
              <span>{v === "real" ? "Reais" : "Simulados"}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Serie serie={serie} alvo={c.preco_alvo_brl} comDatas />
    </>
  );
}

function HistoricoGoogle({ dados, id }: { dados: Dados; id: string }) {
  const mon = dados.monitoramentos.find((x) => x.monitor_id === id)!;
  const itens = itensDoMonitor(dados.google, id);
  const [item, setItem] = useState(itens[0]);
  const hotel = mon.tipo !== "voo";
  const serie = serieGoogle(dados.google, id, hotel ? item : undefined);
  return (
    <>
      <p className="intro">
        Preços dos alertas do Google que chegaram por e-mail. {mon.passageiros ? `Rastreamento cadastrado para ${mon.passageiros} passageiro(s)` : ""}
        {mon.ida ? `, ${dataCurta(mon.ida)} a ${dataCurta(mon.volta)}` : ""}. O Google não diz se o preço é por pessoa ou total: confira no alerta original.
      </p>
      {hotel && itens.length > 1 && (
        <label className="seletor">
          Hospedagem
          <select value={item} onChange={(e) => setItem(e.target.value)}>
            {itens.map((i) => <option key={i}>{i}</option>)}
          </select>
        </label>
      )}
      <Serie serie={serie} />
    </>
  );
}

function Serie({ serie, alvo, comDatas }: { serie: Ponto[]; alvo?: number | null; comDatas?: boolean }) {
  const r = resumir(serie);
  if (!r) return <p className="vazio">Nenhum preço registrado ainda.</p>;
  const simulado = serie.some((p) => p.tipo_dado === "simulado");
  return (
    <>
      <dl className="numeros">
        <div><dt>Último</dt><dd>{reais(r.ultimo.preco)}</dd></div>
        <div><dt>Menor</dt><dd>{reais(r.minimo)}</dd></div>
        <div><dt>Mediana</dt><dd>{reais(r.mediana)}</dd></div>
        <div><dt>Registros</dt><dd>{r.pontos}</dd></div>
      </dl>
      <Selo tipo={r.ultimo.tipo_dado} />
      <Grafico pontos={serie} alvo={alvo} simulado={simulado} />
      <table className="tabela">
        <thead>
          <tr>
            <th scope="col">Quando</th>
            {comDatas && <th scope="col">Datas</th>}
            <th scope="col" className="num">Preço</th>
          </tr>
        </thead>
        <tbody>
          {[...serie].reverse().slice(0, 20).map((p) => (
            <tr key={p.quando + p.preco}>
              <td>{dataHora(p.quando)}</td>
              {comDatas && (
                <td>
                  {trecho(p.ida, p.volta)}
                  <small>{p.companhia && p.companhia !== "(simulado)" ? ` ${p.companhia}` : ""}{p.escalas === 0 ? ", direto" : `, ${p.escalas} escala(s)`}</small>
                </td>
              )}
              <td className="num">
                {p.link.startsWith("https://") ? <a href={emReais(p.link, p.ida, p.volta)} target="_blank" rel="noopener noreferrer">{reais(p.preco)}</a> : reais(p.preco)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {serie.length > 20 && <p className="nota">Mostrando os 20 registros mais recentes de {serie.length}.</p>}
    </>
  );
}
