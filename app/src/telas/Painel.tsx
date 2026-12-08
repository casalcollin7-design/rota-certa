import { hojeBrasilia } from "../lib/consulta";
import { useEffect, useMemo, useState } from "react";
import type { Tela } from "../App";
import { Selo } from "../componentes/Selo";
import { Postal } from "../componentes/Postal";
import { cidadeDe, paisDe, useAeroportos } from "../lib/aeroportos";
import { type Postais, postais as buscarPostais } from "../lib/api";
import { type Consulta, type Dados, melhorDisponivel, serieGoogle } from "../lib/dados";
import { postaisDemonstracao } from "../lib/demo";
import { ABRIR_PESQUISA } from "./Pesquisa";
import { dataHora, haQuanto, reais, trecho } from "../lib/formato";


type EstadoPostais = { carregando: boolean; dados: Postais | null; erro?: string };

/** Busca os cartões-postais: uma chamada por cidade de origem; as sugestões vêm da origem mais usada. */
function usePostais(ativas: Consulta[], demo: boolean): EstadoPostais {
  const chave = ativas.map((c) => `${c.origem}-${c.destino}`).sort().join(",");
  const [estado, setEstado] = useState<EstadoPostais>({ carregando: true, dados: null });
  useEffect(() => {
    if (demo) {
      setEstado({ carregando: false, dados: postaisDemonstracao() });
      return;
    }
    if (!ativas.length) {
      setEstado({ carregando: false, dados: null });
      return;
    }
    let vivo = true;
    const porOrigem = new Map<string, string[]>();
    for (const c of ativas) porOrigem.set(c.origem, [...new Set([...(porOrigem.get(c.origem) ?? []), c.destino])]);
    const origens = [...porOrigem.entries()].sort((a, b) => b[1].length - a[1].length);
    setEstado((e) => ({ ...e, carregando: true }));
    Promise.all(origens.map(([o, ds], i) => buscarPostais(o, ds.slice(0, 12), i === 0)))
      .then((lista) => {
        if (!vivo) return;
        const junto: Postais = { ...lista[0], destinos: {}, descobertas: lista[0].descobertas, erros: [] };
        lista.forEach((p, i) => {
          for (const [d, v] of Object.entries(p.destinos)) junto.destinos[`${origens[i][0]}-${d}`] = v;
          junto.erros!.push(...(p.erros ?? []));
          if (p.indisponivel) junto.indisponivel = p.indisponivel;
        });
        setEstado({ carregando: false, dados: junto });
      })
      .catch((e) => vivo && setEstado({ carregando: false, dados: null, erro: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, demo]);
  return estado;
}

function saudacao(): string {
  const h = Number(new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }));
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

export function Painel({ dados, ir, atualizar, atualizando, nome, demo }: {
  dados: Dados; ir: (t: Tela) => void; atualizar: () => void; atualizando: boolean; nome?: string; demo: boolean;
}) {
  const base = useAeroportos();
  const ativas = useMemo(() => dados.consultas.filter((c) => c.ativo), [dados.consultas]);
  const cartoes = usePostais(ativas, demo);
  const ultimaExec = [...dados.execucoes].sort((a, b) => b.inicio.localeCompare(a.inicio))[0];
  const alertas = [...dados.alertas].sort((a, b) => b.enviado_em.localeCompare(a.enviado_em)).slice(0, 4);
  const google = dados.monitoramentos
    .filter((m) => m.tipo === "voo")
    .map((m) => ({ m, s: serieGoogle(dados.google, m.monitor_id) }))
    .filter((g) => g.s.length);
  const primeiroNome = nome?.trim().split(/\s+/)[0];
  const cidade = (codigo: string) => (base ? cidadeDe(base, codigo) : codigo);
  const simulado = cartoes.dados?.tipo_dado === "simulado";
  const origemDescobertas = cartoes.dados?.origem ?? ativas[0]?.origem ?? "";

  const postalDe = (c: Consulta) => cartoes.dados?.destinos[`${c.origem}-${c.destino}`] ?? cartoes.dados?.destinos[c.destino] ?? null;
  const linhas = ativas.map((c) => ({ c, p: postalDe(c), m: melhorDisponivel(dados.observacoes, c.consulta_id, { idas: c.idas, hoje: hojeBrasilia() }) }));
  // Os destinos com período barato encontrado vêm primeiro, do mais barato (por pessoa) para o mais caro.
  linhas.sort((a, b) => (a.p?.melhor?.preco ?? Infinity) - (b.p?.melhor?.preco ?? Infinity));
  const menor = linhas[0]?.p?.melhor?.preco;

  const editar = (c: Consulta) => {
    sessionStorage.setItem(ABRIR_PESQUISA, c.consulta_id);
    ir("pesquisa");
  };

  return (
    <>
      <div className="saudacao">
        <h1>
          {primeiroNome ? <>{saudacao()}, {primeiroNome}.<br /></> : null}
          <span>Para onde vamos?</span>
        </h1>
      </div>

      {dados.avisos.map((a) => <p key={a} className="aviso">{a}</p>)}

      <section aria-labelledby="t-destinos">
        <div className="secao-topo">
          <h2 id="t-destinos">Seus destinos</h2>
          <button className="botao-texto" onClick={() => ir("pesquisa")}>+ Adicionar</button>
        </div>
        {ativas.length === 0 ? (
          <div className="postal-vazio">
            <p>Nenhum destino vigiado ainda.</p>
            <button className="botao" onClick={() => ir("pesquisa")}>Escolher o primeiro destino</button>
          </div>
        ) : (
          <ul className="carrossel" aria-label="Cartões dos seus destinos. Deslize para o lado.">
            {linhas.map(({ c, p, m }) => {
              const r = m?.resumo;
              return (
                <li key={c.consulta_id}>
                  <Postal
                    nome={cidade(c.destino)}
                    pais={paisDe(base, c.destino)}
                    codigo={c.destino}
                    rota={`${c.origem} → ${c.destino}`}
                    destaque={p?.melhor != null && p.melhor.preco === menor && linhas.length > 1}
                    demo={demo}
                    periodo={p?.melhor ?? null}
                    outros={p?.outros ?? []}
                    adultos={c.adultos}
                    simulado={simulado}
                    carregando={cartoes.carregando}
                    semPreco={cartoes.dados?.indisponivel ? "Preços desligados no servidor" : undefined}
                    pesquisa={r ? {
                      texto: `Sua pesquisa, ${trecho(r.ultimo.ida, r.ultimo.volta)}`,
                      preco: r.ultimo.preco,
                      simulado: m!.modo === "simulado",
                    } : undefined}
                    aoTocar={() => editar(c)}
                    rotuloToque={`Editar a pesquisa de ${c.descricao}`}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {cartoes.erro && <p className="aviso aviso-erro">Não consegui buscar os períodos mais baratos agora: {cartoes.erro}</p>}
        {cartoes.dados?.indisponivel && <p className="nota">{cartoes.dados.indisponivel}</p>}
      </section>

      {(cartoes.dados?.descobertas.length ?? 0) > 0 && (
        <section aria-labelledby="t-descubra">
          <div className="secao-topo">
            <h2 id="t-descubra">Descubra</h2>
          </div>
          <p className="nota nota-topo">Destinos procurados por quem sai de {cidade(origemDescobertas)}, no período mais barato.</p>
          <ul className="carrossel carrossel-menor">
            {cartoes.dados!.descobertas.map((d) => (
              <li key={d.destino}>
                <Postal
                  pequeno
                  nome={cidade(d.destino)}
                  pais={paisDe(base, d.destino)}
                  codigo={d.destino}
                  rota={`${origemDescobertas} → ${d.destino}`}
                  demo={demo}
                  periodo={d}
                  outros={[]}
                  adultos={1}
                  simulado={simulado}
                  carregando={false}
                  aoTocar={() => ir("pesquisa")}
                  rotuloToque={`Vigiar ${cidade(d.destino)}: abrir Pesquisar`}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="nota nota-cache">
        {simulado
          ? "Preços dos cartões inventados (demonstração)."
          : "Preços dos cartões: os menores que viajantes encontraram nas últimas 48 h (cache do Travelpayouts), ida e volta. Podem mudar; confirme antes de comprar."}
      </p>

      <div className="status-linha">
        <span className={`ponto${ultimaExec ? "" : " ponto-off"}`} aria-hidden="true" />
        <span>
          {ultimaExec
            ? <>Monitor rodou {haQuanto(ultimaExec.inicio)}{ultimaExec.pasta === "simulado" ? " (simulado)" : ""} · {ultimaExec.buscas} buscas{ultimaExec.erros ? `, ${ultimaExec.erros} erros` : ""}</>
            : "O monitor ainda não rodou."}
        </span>
        <button className="botao-texto" onClick={atualizar} disabled={atualizando}>{atualizando ? "Atualizando…" : "Atualizar"}</button>
      </div>

      {alertas.length > 0 && (
        <section aria-labelledby="t-alertas">
          <h2 id="t-alertas">Alertas enviados</h2>
          <ul className="lista lista-cartao">
            {alertas.map((a) => (
              <li key={a.enviado_em + a.consulta_id}>
                <span>
                  <strong>{dados.consultas.find((c) => c.consulta_id === a.consulta_id)?.descricao ?? a.consulta_id}</strong>
                  <br />
                  <small>{dataHora(a.enviado_em)}: {a.motivos}</small>
                </span>
                <span className="lista-valor">
                  {reais(a.preco_total_brl)}
                  <Selo tipo={a.tipo_dado} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {google.length > 0 && (
        <section aria-labelledby="t-google">
          <h2 id="t-google">Alertas do Google Voos</h2>
          <ul className="lista lista-cartao">
            {google.map(({ m, s }) => {
              const u = s[s.length - 1];
              return (
                <li key={m.monitor_id}>
                  <span>
                    <strong>{m.descricao}</strong>
                    <br />
                    <small>Último alerta {haQuanto(u.quando)}, {m.passageiros || "?"} passageiro(s) no rastreamento</small>
                  </span>
                  <span className="lista-valor">
                    {reais(u.preco)}
                    <Selo tipo={u.tipo_dado} />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
