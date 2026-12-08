// Leitura e escrita de CSV, no mesmo formato que o Python grava (módulo csv).
// Aceita campos entre aspas com vírgulas, aspas duplicadas ("") e quebras de linha.

export type Linha = Record<string, string>;

export function lerCsv(texto: string): Linha[] {
  const linhas = separar(texto.replace(/^﻿/, ""));
  if (linhas.length === 0) return [];
  const cabecalho = linhas[0];
  return linhas
    .slice(1)
    .filter((l) => !(l.length === 1 && l[0] === ""))
    .map((l) => Object.fromEntries(cabecalho.map((c, i) => [c, l[i] ?? ""])));
}

function separar(texto: string): string[][] {
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo !== "" || linha.length > 0) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

export function campoCsv(valor: string): string {
  return /[",\r\n]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor;
}

export function linhaCsv(valores: string[]): string {
  return valores.map(campoCsv).join(",");
}
