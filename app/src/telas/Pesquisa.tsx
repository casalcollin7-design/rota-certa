import { useEffect, useMemo, useState } from "react";
import { editarConsulta, ErroApi, execucoes, mudarConsulta, novaConsulta, type PesquisaSalva } from "../lib/api";
import { combinacoes, type Formulario, hojeBrasilia, validar } from "../lib/consulta";
import { type Consulta, type Dados, melhorDisponivel, serieDaConsulta } from "../lib/dados";
import { dataCurta, reais, trecho } from "../lib/formato";
import { Selo } from "../componentes/Selo";
import { CampoAeroporto } from "../componentes/CampoAeroporto";
import { cidadeDe, useAeroportos } from "../lib/aeroportos";
import { CalendarioPrecos } from "../componentes/CalendarioPrecos";
import { emReais } from "../lib/links";

const vazio: Formulario = {
  origem: "GRU", destino: "", soIda: false, idas: [], voltas: [], adultos: 2, diretos: "preferir", precoAlvo: "", descricao: "", observacao: "",
};

// Outra tela pode abrir uma pesquisa direto para mudar: sessionStorage.setItem(ABRIR_PESQUISA, id) e ir("pesquisa").
export const ABRIR_PESQUISA = "fi.editar";

/** Formulário preenchido com uma pesquisa que já existe. Datas que já passaram ficam de fora. */
function formularioDe(c: Consulta): { form: Formulario; tiradas: number } {
  const h = hoje();
  const idas = c.idas.filter((d) => d >= h);
  const voltas = c.voltas.filter((d) => d > h);
  return {
    form: {
      origem: c.origem, destino: c.destino, soIda: c.voltas.length === 0, idas, voltas, adultos: c.adultos,
      diretos: (["sim", "nao", "preferir"] as const).find((d) => d === c.diretos) ?? "preferir",
      precoAlvo: c.preco_alvo_brl != null ? String(c.preco_alvo_brl) : "",
      descricao: c.descricao, observacao: c.observacao ?? "",
    },
    tiradas: c.idas.length + c.voltas.length - idas.length - voltas.length,
  };
}

export function Pesquisa({ dados, demo, atualizar }: { dados: Dados; demo: boolean; atualizar: () => Promise<void> }) {
  const base = useAeroportos();
  const [editando, setEditando] = useState<Consulta | null>(
    () => dados.consultas.find((c) => c.consulta_id === sessionStorage.getItem(ABRIR_PESQUISA)) ?? null,
  );
  useEffect(() => sessionStorage.removeItem(ABRIR_PESQUISA), []);
  const [f, setF] = useState<Formulario>(() => (editando ? formularioDe(editando).form : vazio));
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<PesquisaSalva | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [recado, setRecado] = useState<string | null>(null); // "Pesquisa pausada." etc., mostrado na lista

  const erros = validar(f);
  const n = combinacoes(f);
  const mudar = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setF((x) => ({ ...x, [k]: v }));

  // O que o histórico já sabe sobre este destino (mesmo antes de salvar).
  const conhecidas = useMemo(
    () => dados.consultas.filter((c) => f.destino.length === 3 && c.destino === f.destino && c.consulta_id !== editando?.consulta_id),
    [dados.consultas, f.destino, editando],
  );

  function abrir(c: Consulta | null) {
    setEditando(c);
    setF(c ? formularioDe(c).form : vazio);
    setTentou(false);
    setErro(null);
    setRecado(null);
    window.scrollTo(0, 0);
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setTentou(true);
    if (erros.length || demo) return;
    setEnviando(true);
    setErro(null);
    try {
      setResultado(editando ? await editarConsulta(editando.consulta_id, f) : await novaConsulta(f));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : String(e));
    } finally {
      setEnviando(false);
    }
  }

  if (resultado)
    return (
      <AcompanharPreco
        salva={resultado}
        dados={dados}
        atualizar={atualizar}
        outra={() => { setResultado(null); abrir(null); }}
      />
    );

  const tiradas = editando ? formularioDe(editando).tiradas : 0;

  return (
    <>
      {editando ? (
        <>
          <button className="botao-texto voltar" onClick={() => abrir(null)}>‹ Suas pesquisas</button>
          <h1>Mudar pesquisa</h1>
          <p className="rota-fixa">
            <span className="iata">{f.origem}<span className="seta" aria-hidden="true">–</span>{f.destino}</span>
            {base && <span>{cidadeDe(base, f.origem)} → {cidadeDe(base, f.destino)}</span>}
            {!editando.ativo && <span className="etiqueta">Pausada</span>}
          </p>
          <p className="intro">
            Toque no dia da ida e depois no da volta. O preço já coletado continua no histórico desta pesquisa. Ao salvar, o
            monitor busca o preço das datas novas e mostra aqui em cerca de 1 minuto.
          </p>
          {tiradas > 0 && <p className="aviso">{tiradas === 1 ? "Uma data já passou e saiu" : `${tiradas} datas já passaram e saíram`} da seleção.</p>}
        </>
      ) : (
        <>
          <SuasPesquisas consultas={dados.consultas} dados={dados} base={base} abrir={abrir} recado={recado} />
          <h1>Nova pesquisa</h1>
          <p className="intro">
            Escolha a rota e as datas. Cada dia do calendário mostra o preço visto nos últimos 2 dias, em verde quando está
            mais barato e em vermelho quando está mais caro. Ao salvar, o monitor busca o preço e mostra aqui em cerca de 1 minuto.
          </p>
        </>
      )}
      <form className="form" onSubmit={enviar} noValidate key={editando?.consulta_id ?? "nova"}>
        {!editando && (
          <>
            <CampoAeroporto rotulo="Origem" valor={f.origem} mudar={(v) => mudar("origem", v)} base={base} exemplo="São Paulo" />
            <CampoAeroporto rotulo="Destino" valor={f.destino} mudar={(v) => mudar("destino", v)} base={base} exemplo="Santiago" />
            <p className="dica">
              Digite a cidade e escolha na lista. A opção “todos os aeroportos” (ex.: SAO) faz o monitor olhar GRU, Congonhas e
              Viracopos juntos.
            </p>
          </>
        )}

        <fieldset className="segmentado">
          <legend>Tipo de viagem</legend>
          {([[false, "Ida e volta"], [true, "Só ida"]] as const).map(([v, nome]) => (
            <label key={nome}>
              <input type="radio" name="tipo" checked={f.soIda === v}
                onChange={() => setF((x) => ({ ...x, soIda: v, voltas: v ? [] : x.voltas }))} />
              <span>{nome}</span>
            </label>
          ))}
        </fieldset>

        <CalendarioPrecos
          origem={f.origem} destino={f.destino} diretos={f.diretos} demo={demo} soIda={f.soIda}
          idas={f.idas} voltas={f.voltas} minimo={hoje()}
          mudar={(idas, voltas) => setF((x) => ({ ...x, idas, voltas }))}
        />

        <div className="par">
          <label>
            Adultos
            <input type="number" inputMode="numeric" min={1} max={9} value={f.adultos}
              onChange={(e) => mudar("adultos", parseInt(e.target.value || "0", 10))} />
          </label>
          <label>
            Preço-alvo (R$, total)
            <input inputMode="decimal" value={f.precoAlvo} placeholder="opcional"
              onChange={(e) => mudar("precoAlvo", e.target.value.replace(/[^\d,.]/g, ""))} />
          </label>
        </div>

        <fieldset className="segmentado">
          <legend>Voos diretos</legend>
          {([["preferir", "Preferir"], ["sim", "Só diretos"], ["nao", "Tanto faz"]] as const).map(([v, nome]) => (
            <label key={v}>
              <input type="radio" name="diretos" checked={f.diretos === v} onChange={() => mudar("diretos", v)} />
              <span>{nome}</span>
            </label>
          ))}
        </fieldset>

        <label>
          Nome (opcional)
          <input value={f.descricao} maxLength={120} placeholder={f.destino ? `${f.origem} → ${f.destino}` : "ex.: Lua de mel em Santiago"}
            onChange={(e) => mudar("descricao", e.target.value)} />
        </label>

        {n > 0 && (
          <p className="resumo-form">
            {n === 1 ? "1 combinação de datas: o monitor faz 1 pesquisa a mais a cada 3 horas." : `${n} combinações de datas: o monitor faz ${n} pesquisas a mais a cada 3 horas.`}
            {n > 12 && " Muitas combinações deixam o monitor mais lento; considere menos datas."}
          </p>
        )}

        {conhecidas.length > 0 && (
          <div className="ja-sabe">
            <p>O monitor já acompanha este destino:</p>
            {conhecidas.map((c) => {
              const m = melhorDisponivel(dados.observacoes, c.consulta_id, { idas: c.idas, hoje: hojeBrasilia() });
              return (
                <p key={c.consulta_id}>
                  <strong>{c.descricao}</strong>{" "}
                  {m ? <>último {reais(m.resumo.ultimo.preco)} ({trecho(m.resumo.ultimo.ida, m.resumo.ultimo.volta)}) <Selo tipo={m.resumo.ultimo.tipo_dado} /></> : "sem preço ainda"}
                </p>
              );
            })}
          </div>
        )}

        {tentou && erros.length > 0 && (
          <ul className="aviso aviso-erro" role="alert">
            {erros.map((x) => <li key={x}>{x}</li>)}
          </ul>
        )}
        {erro && <p className="aviso aviso-erro" role="alert">{erro}</p>}
        {demo && <p className="aviso">Na demonstração o botão não envia nada. Entre com o GitHub para adicionar pesquisas de verdade.</p>}

        <button className="botao" type="submit" disabled={enviando || demo}>
          {enviando ? "Salvando…" : editando ? "Salvar e buscar preço" : "Pesquisar e acompanhar"}
        </button>
      </form>
      {editando && (
        <OutrasAcoes
          consulta={editando}
          demo={demo}
          feito={async (texto) => {
            await atualizar();
            abrir(null);
            setRecado(texto);
          }}
        />
      )}
    </>
  );
}

/** Lista das pesquisas cadastradas. Tocar em uma abre para mudar datas, pausar ou excluir. */
function SuasPesquisas({ consultas, dados, base, abrir, recado }: {
  consultas: Consulta[]; dados: Dados; base: ReturnType<typeof useAeroportos>; abrir: (c: Consulta) => void; recado: string | null;
}) {
  if (consultas.length === 0 && !recado) return null;
  const ordem = [...consultas].sort((a, b) => Number(b.ativo) - Number(a.ativo));
  return (
    <section className="suas" aria-labelledby="t-suas">
      <h1 id="t-suas">Suas pesquisas</h1>
      {recado && <p className="aviso aviso-ok" role="status">{recado}</p>}
      <p className="intro">Toque numa pesquisa para mudar as datas, pausar ou excluir.</p>
      <ul className="suas-lista">
        {ordem.map((c) => {
          const m = melhorDisponivel(dados.observacoes, c.consulta_id, { idas: c.idas, hoje: hojeBrasilia() });
          return (
            <li key={c.consulta_id}>
              <button onClick={() => abrir(c)} aria-label={`Mudar ${c.descricao}`}>
                <span className="suas-rota">
                  <span className="iata">{c.origem}<span className="seta" aria-hidden="true">–</span>{c.destino}</span>
                  {base && <span className="suas-cidade">{cidadeDe(base, c.destino)}</span>}
                  {!c.ativo && <span className="etiqueta">Pausada</span>}
                </span>
                <span className="suas-datas">
                  Ida {datas(c.idas)}{c.voltas.length ? <> · volta {datas(c.voltas)}</> : " · só ida"}
                  {m && <> · último {reais(m.resumo.ultimo.preco)}</>}
                </span>
                <span className="suas-mudar" aria-hidden="true">Mudar ›</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "11 ou 12/03": dias juntos quando o mês é o mesmo. */
function datas(lista: string[]): string {
  if (lista.length === 0) return "—";
  const ord = [...lista].sort();
  const mesmoMes = ord.every((d) => d.slice(0, 7) === ord[0].slice(0, 7));
  const partes = mesmoMes ? ord.map((d, i) => (i === ord.length - 1 ? dataCurta(d) : d.slice(8, 10))) : ord.map(dataCurta);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} ou ${partes[partes.length - 1]}` : partes[0];
}

/** Pausar, retomar e excluir. Excluir pede um segundo toque para confirmar. */
function OutrasAcoes({ consulta, demo, feito }: { consulta: Consulta; demo: boolean; feito: (texto: string) => Promise<void> }) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function fazer(acao: "pausar" | "retomar" | "excluir") {
    setOcupado(acao);
    setErro(null);
    try {
      await mudarConsulta(consulta.consulta_id, acao);
      await feito(
        acao === "pausar" ? `“${consulta.descricao}” pausada. O monitor para de buscar até você retomar.`
        : acao === "retomar" ? `“${consulta.descricao}” retomada. Entra na próxima execução do monitor.`
        : `“${consulta.descricao}” excluída. O histórico de preços já coletado continua guardado.`,
      );
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : String(e));
      setOcupado(null);
    }
  }

  return (
    <section className="outras-acoes" aria-label="Outras ações">
      {erro && <p className="aviso aviso-erro" role="alert">{erro}</p>}
      {consulta.ativo ? (
        <button className="botao botao-claro" disabled={demo || !!ocupado} onClick={() => fazer("pausar")}>
          {ocupado === "pausar" ? "Pausando…" : "Pausar pesquisa"}
        </button>
      ) : (
        <button className="botao" disabled={demo || !!ocupado} onClick={() => fazer("retomar")}>
          {ocupado === "retomar" ? "Retomando…" : "Retomar pesquisa"}
        </button>
      )}
      {!confirmar ? (
        <button className="botao-texto perigo" disabled={demo || !!ocupado} onClick={() => setConfirmar(true)}>
          Excluir pesquisa
        </button>
      ) : (
        <div className="confirmar-exclusao" role="alert">
          <p>Excluir “{consulta.descricao}”? O monitor para de buscar. O histórico de preços fica guardado.</p>
          <button className="botao botao-perigo" disabled={!!ocupado} onClick={() => fazer("excluir")}>
            {ocupado === "excluir" ? "Excluindo…" : "Sim, excluir"}
          </button>
          <button className="botao-texto" disabled={!!ocupado} onClick={() => setConfirmar(false)}>Cancelar</button>
        </div>
      )}
      {demo && <p className="dica">Na demonstração estes botões não fazem nada.</p>}
    </section>
  );
}

const hoje = () => hojeBrasilia(); // AAAA-MM-DD no horário de Brasília (o mesmo que o servidor usa)

type Fase = "buscando" | "pronto" | "sem-preco" | "ocupado" | "falhou" | "demorou";

/**
 * Depois de salvar: acompanha a execução do monitor pedida para esta pesquisa
 * e mostra o preço assim que ele chega (normalmente em 1 a 2 minutos).
 */
function AcompanharPreco({ salva, dados, atualizar, outra }: { salva: PesquisaSalva; dados: Dados; atualizar: () => Promise<void>; outra: () => void }) {
  const [fase, setFase] = useState<Fase>(salva.aviso ? "demorou" : "buscando");
  const [execucaoUrl, setExecucaoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (salva.aviso) return;
    let vivo = true;
    const inicio = Date.now();
    const pedido = new Date(salva.pedidoEm).getTime() - 60_000; // folga para relógios diferentes
    async function olhar() {
      if (!vivo) return;
      try {
        const lista = await execucoes();
        const minha = lista.find((e) => e.titulo.includes(salva.id))
          ?? lista.find((e) => e.evento === "workflow_dispatch" && new Date(e.criada).getTime() >= pedido);
        if (minha) setExecucaoUrl(minha.url);
        if (minha?.status === "completed") {
          if (minha.conclusao === "success") {
            await atualizar();
            if (vivo) setFase("pronto"); // "pronto" decide abaixo se veio preço ou não
          } else setFase(minha.conclusao === "cancelled" ? "ocupado" : "falhou");
          return;
        }
      } catch {
        /* sem internet por um instante: tenta de novo */
      }
      if (Date.now() - inicio > 6 * 60_000) return vivo && setFase("demorou");
      setTimeout(olhar, 10_000);
    }
    const t = setTimeout(olhar, 15_000);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [salva, atualizar]);

  // Só conta preço coletado depois do pedido: numa pesquisa alterada, o histórico antigo é de outras datas.
  const desde = new Date(salva.pedidoEm).getTime() - 60_000;
  const serie = serieDaConsulta(dados.observacoes, salva.id, "real").filter((p) => new Date(p.quando).getTime() >= desde);
  const preco = serie[serie.length - 1];
  const fim = fase === "pronto" ? (preco ? "pronto" : "sem-preco") : fase;
  const adultos = Number(salva.linha.split(",")[6]) || 1;

  return (
    <>
      <h1>{fim === "pronto" ? "Preço encontrado" : salva.editada ? "Datas atualizadas" : "Pesquisa salva"}</h1>
      <div className="confirmacao">
        <ol className="etapas">
          <li className="feito">{salva.editada ? "Datas novas salvas" : "Pesquisa salva no monitor"} (<a href={salva.commit} target="_blank" rel="noopener noreferrer">ver no GitHub</a>)</li>
          <li className={fim === "buscando" ? "andando" : "feito"}>
            {fim === "buscando" ? "Buscando o preço agora… leva cerca de 1 minuto" : "Busca do preço"}
          </li>
          <li className={fim === "pronto" ? "feito" : ""}>Preço na tela</li>
        </ol>

        {fim === "pronto" && preco && (
          <div className="preco-novo">
            <p className="preco-grande">{reais(preco.preco)}</p>
            <p>
              {reais(preco.preco / adultos)} por pessoa · {preco.volta ? `${dataCurta(preco.ida)} → ${dataCurta(preco.volta)}` : `${dataCurta(preco.ida)}, só ida`} ·{" "}
              {preco.escalas === 0 ? "direto" : "com conexão"}
            </p>
            <p><Selo tipo={preco.tipo_dado} /></p>
            {preco.link && <a className="botao" href={emReais(preco.link, preco.ida, preco.volta)} target="_blank" rel="noopener noreferrer">Ver em reais</a>}
            <p className="dica">O monitor continua acompanhando a cada 3 h e avisa no Telegram se o preço cair.</p>
          </div>
        )}
        {fim === "sem-preco" && (
          <p className="aviso">
            O cache grátis ainda não tem preço para essas datas (rota pouco pesquisada). A pesquisa fica salva e o monitor tenta
            de novo a cada 3 h; quando aparecer preço, ele chega aqui e no Telegram.
          </p>
        )}
        {fim === "ocupado" && (
          <p className="aviso">O monitor estava ocupado com outra execução. A pesquisa está salva e entra na próxima execução, em até 3 h.</p>
        )}
        {fim === "falhou" && (
          <p className="aviso aviso-erro">
            A busca do preço falhou. A pesquisa está salva e o monitor tenta de novo em até 3 h.
            {execucaoUrl && <> <a href={execucaoUrl} target="_blank" rel="noopener noreferrer">Ver o erro no GitHub</a></>}
          </p>
        )}
        {fim === "demorou" && (
          <p className="aviso">{salva.aviso ?? "O monitor está demorando mais que o normal. A pesquisa está salva; o preço aparece no Painel assim que ele terminar."}</p>
        )}

        <button className="botao-texto" onClick={outra}>{salva.editada ? "Voltar às suas pesquisas" : "Fazer outra pesquisa"}</button>
      </div>
    </>
  );
}
