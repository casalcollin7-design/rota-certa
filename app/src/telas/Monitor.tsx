import { useCallback, useEffect, useRef, useState } from "react";
import { ErroApi, execucoes as buscarExecucoes, type ExecucaoGitHub, monitorar } from "../lib/api";
import type { Dados } from "../lib/dados";
import { dataHora, haQuanto } from "../lib/formato";

const INTERVALO = 5000; // consulta o GitHub a cada 5 s enquanto acompanha uma execução
const LIMITE = 15 * 60_000; // desiste de acompanhar depois de 15 min (o workflow tem timeout de 15 min)

export function situacao(e: Pick<ExecucaoGitHub, "status" | "conclusao">): { texto: string; classe: string } {
  if (e.status !== "completed") {
    const t: Record<string, string> = { queued: "Na fila", in_progress: "Rodando", waiting: "Aguardando", requested: "Pedido recebido", pending: "Pendente" };
    return { texto: t[e.status] ?? e.status, classe: "st-andamento" };
  }
  const c: Record<string, [string, string]> = {
    success: ["Concluído", "st-ok"],
    failure: ["Falhou", "st-erro"],
    cancelled: ["Cancelado", "st-neutro"],
    skipped: ["Pulado (monitor desligado)", "st-neutro"],
    timed_out: ["Tempo esgotado", "st-erro"],
  };
  const [texto, classe] = c[e.conclusao ?? ""] ?? [e.conclusao ?? "Terminado", "st-neutro"];
  return { texto, classe };
}

/** Acha a execução que o nosso pedido criou: a mais nova manual criada depois do pedido. */
export function acharExecucao(lista: ExecucaoGitHub[], pedidoEm: string): ExecucaoGitHub | undefined {
  const t = new Date(pedidoEm).getTime() - 60_000; // folga para diferença de relógio
  return lista
    .filter((e) => e.evento === "workflow_dispatch" && new Date(e.criada).getTime() >= t)
    .sort((a, b) => b.criada.localeCompare(a.criada))[0];
}

export function Monitor({ dados, demo, aoTerminar }: { dados: Dados; demo: boolean; aoTerminar: () => void }) {
  const [simular, setSimular] = useState(false);
  const [resumo, setResumo] = useState(true);
  const [lista, setLista] = useState<ExecucaoGitHub[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pedido, setPedido] = useState<{ em: string; simular: boolean } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const timer = useRef<number>();

  const atualizar = useCallback(async () => {
    try {
      const l = await buscarExecucoes();
      setLista(l);
      setErro(null);
      return l;
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : String(e));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!demo) atualizar();
    return () => window.clearTimeout(timer.current);
  }, [demo, atualizar]);

  const acompanhada = pedido && lista ? acharExecucao(lista, pedido.em) : undefined;

  // Enquanto a execução pedida não termina, pergunta ao GitHub de novo a cada 5 s.
  useEffect(() => {
    if (!pedido) return;
    if (acompanhada?.status === "completed") {
      aoTerminar();
      return;
    }
    if (Date.now() - new Date(pedido.em).getTime() > LIMITE) return;
    timer.current = window.setTimeout(atualizar, INTERVALO);
    return () => window.clearTimeout(timer.current);
  }, [pedido, lista, acompanhada?.status, atualizar, aoTerminar]);

  async function disparar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await monitorar({ simular, resumo });
      setPedido({ em: r.pedidoEm, simular });
      await atualizar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  const ativas = dados.consultas.filter((c) => c.ativo);
  const buscas = ativas.reduce((n, c) => n + (c.voltas.length ? c.idas.reduce((k, i) => k + c.voltas.filter((v) => v > i).length, 0) : c.idas.length), 0);
  const emAndamento = acompanhada ? acompanhada.status !== "completed" : Boolean(pedido);

  return (
    <>
      <h1>Monitor</h1>
      <p className="intro">
        O monitor roda sozinho a cada 3 horas no GitHub. Este botão pede uma execução extra agora: {ativas.length} destinos,{" "}
        {buscas} pesquisas, cerca de 1 minuto. Custo zero com o Travelpayouts.
      </p>

      <div className="opcoes">
        <label className="interruptor">
          <input type="checkbox" checked={simular} onChange={(e) => setSimular(e.target.checked)} />
          <span>
            Simular
            <small>Usa preços inventados, marcados como SIMULADO. Bom para testar o Telegram sem chave de API.</small>
          </span>
        </label>
        <label className="interruptor">
          <input type="checkbox" checked={resumo} onChange={(e) => setResumo(e.target.checked)} />
          <span>
            Enviar resumo
            <small>Manda no Telegram ou e-mail o melhor preço de cada destino, mesmo sem queda.</small>
          </span>
        </label>
      </div>

      <button className="botao botao-grande" onClick={disparar} disabled={demo || enviando || emAndamento}>
        {enviando ? "Pedindo ao GitHub…" : emAndamento ? "Monitor rodando…" : simular ? "Monitorar agora (simulado)" : "Monitorar agora"}
      </button>
      {demo && <p className="aviso">Na demonstração o botão fica desligado: ele dispara o monitor de verdade. Entre com o GitHub para usar.</p>}
      {erro && <p className="aviso aviso-erro" role="alert">{erro}</p>}

      {pedido && (
        <div className="acompanha" aria-live="polite">
          {acompanhada ? (
            <>
              <p>
                <span className={`st ${situacao(acompanhada).classe}`}>{situacao(acompanhada).texto}</span>{" "}
                execução {pedido.simular ? "simulada " : ""}pedida {haQuanto(pedido.em)}.
              </p>
              {acompanhada.status === "completed" && acompanhada.conclusao === "success" && <p>Dados atualizados no painel.</p>}
              <a href={acompanhada.url} target="_blank" rel="noopener noreferrer">Ver o registro no GitHub</a>
            </>
          ) : (
            <p><span className="st st-andamento">Pedido enviado</span> esperando o GitHub criar a execução…</p>
          )}
        </div>
      )}

      {!demo && (
        <section aria-labelledby="t-exec">
          <div className="cabeca">
            <h2 id="t-exec">Execuções recentes</h2>
            <button className="botao-texto" onClick={atualizar}>Atualizar</button>
          </div>
          {lista == null && !erro && <p className="vazio">Buscando no GitHub…</p>}
          {lista && lista.length === 0 && <p className="vazio">Nenhuma execução ainda.</p>}
          {lista && lista.length > 0 && (
            <ul className="lista">
              {lista.map((e) => {
                const s = situacao(e);
                return (
                  <li key={e.id}>
                    <span>
                      <span className={`st ${s.classe}`}>{s.texto}</span>
                      <br />
                      <small>{dataHora(e.criada)}, {e.evento === "schedule" ? "agendada" : "manual"}</small>
                    </span>
                    <a href={e.url} target="_blank" rel="noopener noreferrer">Registro</a>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
