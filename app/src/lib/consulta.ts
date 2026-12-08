// Monta e confere uma linha nova de config/consultas.csv a partir do formulário.
import { lerCsv, linhaCsv } from "./csv";

export const COLUNAS = [
  "consulta_id", "descricao", "origem", "destino", "idas", "voltas",
  "adultos", "diretos", "preco_alvo_brl", "ativo", "observacao",
] as const;

export interface Formulario {
  origem: string;
  destino: string;
  soIda: boolean; // passagem só de ida: voltas fica vazio (coluna "voltas" em branco no CSV)
  idas: string[];
  voltas: string[];
  adultos: number;
  diretos: "sim" | "nao" | "preferir";
  precoAlvo: string;
  descricao: string;
  observacao: string;
}

const IATA = /^[A-Z]{3}$/;

/** Lê valor em reais como o brasileiro escreve: "3.500", "3500", "3.500,90" ou "3500,90". */
export function lerReais(texto: string): number {
  let t = texto.trim().replace(/\s|R\$/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return t ? Number(t) : NaN;
}
const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Hoje (AAAA-MM-DD) no horário de Brasília. Em UTC, depois das 21 h já seria "amanhã". */
export const hojeBrasilia = (agora = new Date()) => agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

export function validar(f: Formulario, hoje = hojeBrasilia()): string[] {
  const erros: string[] = [];
  if (!IATA.test(f.origem)) erros.push("Origem: digite a cidade e escolha um aeroporto da lista.");
  if (!IATA.test(f.destino)) erros.push("Destino: digite a cidade e escolha um aeroporto da lista.");
  if (f.origem && f.origem === f.destino) erros.push("Origem e destino são iguais.");
  if (f.idas.length === 0) erros.push("Escolha pelo menos uma data de ida.");
  if (!f.soIda && f.voltas.length === 0) erros.push("Escolha a data de volta (ou marque “Só ida”).");
  if (f.soIda && f.voltas.length > 0) erros.push("Só ida não leva data de volta.");
  if ([...f.idas, ...f.voltas].some((d) => !DATA.test(d))) erros.push("Há uma data em formato inválido.");
  if (f.idas.some((d) => d < hoje)) erros.push("Há data de ida no passado.");
  if (!f.soIda && f.idas.length && f.voltas.length && !f.idas.some((i) => f.voltas.some((v) => v > i)))
    erros.push("Nenhuma volta cai depois de alguma ida.");
  if (!Number.isInteger(f.adultos) || f.adultos < 1 || f.adultos > 9) erros.push("Adultos: de 1 a 9.");
  if (f.precoAlvo.trim() && !(lerReais(f.precoAlvo) > 0)) erros.push("Preço-alvo: só números, em reais, para todos os adultos.");
  return erros;
}

/** Quantas pesquisas a consulta acrescenta em cada execução do monitor (a cada 3 h). */
export const combinacoes = (f: Pick<Formulario, "idas" | "voltas"> & { soIda?: boolean }) =>
  f.soIda ? f.idas.length : f.idas.reduce((n, i) => n + f.voltas.filter((v) => v > i).length, 0);

const mesAbrev = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Identificador curto e único, no mesmo estilo dos existentes (ex.: mar27_scl). */
export function gerarId(f: Formulario, existentes: string[]): string {
  const primeira = [...f.idas].sort()[0] ?? "";
  const mes = primeira ? `${mesAbrev[parseInt(primeira.slice(5, 7), 10) - 1]}${primeira.slice(2, 4)}` : "data";
  const base = `${mes}_${f.origem !== "GRU" ? f.origem.toLowerCase() + "_" : ""}${f.destino.toLowerCase()}`;
  let id = base;
  for (let n = 2; existentes.includes(id); n++) id = `${base}_${n}`;
  return id;
}

export function montarLinha(f: Formulario, id: string): string {
  const valores: Record<(typeof COLUNAS)[number], string> = {
    consulta_id: id,
    descricao: f.descricao.trim() || `${f.origem} → ${f.destino}`,
    origem: f.origem,
    destino: f.destino,
    idas: [...f.idas].sort().join("|"),
    voltas: f.soIda ? "" : [...f.voltas].sort().join("|"),
    adultos: String(f.adultos),
    diretos: f.diretos,
    preco_alvo_brl: f.precoAlvo.trim() ? String(Math.round(lerReais(f.precoAlvo))) : "",
    ativo: "sim",
    observacao: f.observacao.trim(),
  };
  return linhaCsv(COLUNAS.map((c) => valores[c]));
}

/** Acrescenta a linha no fim do CSV, conferindo o cabeçalho e evitando id repetido. */
export function acrescentarLinha(csvAtual: string, linha: string): string {
  const cabecalho = csvAtual.split(/\r?\n/, 1)[0].replace(/^﻿/, "");
  if (cabecalho !== COLUNAS.join(",")) {
    throw new Error("O cabeçalho de config/consultas.csv mudou. Atualize o app antes de adicionar pesquisas.");
  }
  const novoId = lerCsv(`${cabecalho}\n${linha}\n`)[0].consulta_id;
  if (lerCsv(csvAtual).some((r) => r.consulta_id === novoId)) throw new Error(`Já existe uma pesquisa com o id ${novoId}.`);
  const base = csvAtual.endsWith("\n") ? csvAtual : csvAtual + "\n";
  return `${base}${linha}\n`;
}

// ---------- Mudar uma pesquisa que já existe ----------
// O id (consulta_id) nunca muda: é ele que liga a pesquisa ao histórico de preços já coletado.

function conferirCabecalho(csvAtual: string): string {
  const cabecalho = csvAtual.split(/\r?\n/, 1)[0].replace(/^﻿/, "");
  if (cabecalho !== COLUNAS.join(",")) {
    throw new Error("O cabeçalho de config/consultas.csv mudou. Atualize o app antes de mudar pesquisas.");
  }
  return cabecalho;
}

/** Reescreve o CSV linha a linha, mudando só a pesquisa do id (null = apagar). */
function mudarLinha(csvAtual: string, id: string, mudar: (r: Record<string, string>) => Record<string, string> | null): string {
  const cabecalho = conferirCabecalho(csvAtual);
  const linhas = lerCsv(csvAtual);
  if (!linhas.some((r) => r.consulta_id === id)) throw new Error(`Não achei a pesquisa ${id}. Atualize o app e tente de novo.`);
  const saida = linhas.flatMap((r) => {
    if (r.consulta_id !== id) return [r];
    const novo = mudar(r);
    return novo ? [novo] : [];
  });
  return [cabecalho, ...saida.map((r) => linhaCsv(COLUNAS.map((c) => r[c] ?? "")))].join("\n") + "\n";
}

/** Troca datas, adultos, diretos, preço-alvo e nome. Origem, destino, id e ativo ficam como estão. */
export function editarLinha(csvAtual: string, id: string, f: Formulario): string {
  return mudarLinha(csvAtual, id, (r) => {
    if (r.origem.trim().toUpperCase() !== f.origem || r.destino.trim().toUpperCase() !== f.destino)
      throw new Error("Para mudar a origem ou o destino, crie uma pesquisa nova.");
    const nova = lerCsv(`${COLUNAS.join(",")}\n${montarLinha(f, id)}\n`)[0];
    return { ...nova, ativo: r.ativo || "sim" };
  });
}

/** Pausa (ativo = nao) ou retoma (ativo = sim). O monitor só pesquisa as ativas. */
export const marcarAtivo = (csvAtual: string, id: string, ativo: boolean) =>
  mudarLinha(csvAtual, id, (r) => ({ ...r, ativo: ativo ? "sim" : "nao" }));

/** Tira a pesquisa do cadastro. O histórico de preços (ramo dados-monitor) não é apagado. */
export const removerLinha = (csvAtual: string, id: string) => mudarLinha(csvAtual, id, () => null);
