import { describe, expect, it } from "vitest";
import { lerCsv, linhaCsv } from "../src/lib/csv";

describe("lerCsv", () => {
  it("lê campos com vírgula entre aspas, aspas duplicadas e BOM", () => {
    const t = '﻿a,b,c\n1,"São Paulo, Campinas","diz ""oi"""\n2,,x\n';
    expect(lerCsv(t)).toEqual([
      { a: "1", b: "São Paulo, Campinas", c: 'diz "oi"' },
      { a: "2", b: "", c: "x" },
    ]);
  });
  it("aceita CRLF e arquivo vazio", () => {
    expect(lerCsv("a,b\r\n1,2\r\n")).toEqual([{ a: "1", b: "2" }]);
    expect(lerCsv("")).toEqual([]);
  });
  it("escreve e relê a mesma coisa", () => {
    const valores = ["x", "a,b", 'q"q', ""];
    expect(lerCsv(`c1,c2,c3,c4\n${linhaCsv(valores)}\n`)[0]).toEqual({ c1: "x", c2: "a,b", c3: 'q"q', c4: "" });
  });
});
