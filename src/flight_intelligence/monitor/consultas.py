"""Leitura de config/consultas.csv: o que o monitor deve pesquisar.

Cada linha é uma pesquisa. Datas flexíveis ficam separadas por "|", e o
monitor testa todas as combinações de ida e volta. Com "voltas" em branco, a
pesquisa é só de ida. Para incluir um destino
novo, basta uma linha nova; para pausar, ativo = nao.
"""
from __future__ import annotations

import csv
from dataclasses import dataclass
from itertools import product
from pathlib import Path

DIRETOS_VALIDOS = {"sim", "nao", "preferir"}


@dataclass
class Consulta:
    consulta_id: str
    descricao: str
    origem: str
    destino: str
    idas: list[str]
    voltas: list[str]
    adultos: int
    diretos: str                 # sim | nao | preferir (tenta direto; se não houver, aceita conexão)
    preco_alvo_brl: float | None
    ativo: bool

    @property
    def so_ida(self) -> bool:
        return not self.voltas

    def combinacoes(self) -> list[tuple[str, str]]:
        """Todos os pares (ida, volta) com a volta depois da ida. Só ida: (ida, "")."""
        if self.so_ida:
            return [(i, "") for i in self.idas]
        return [(i, v) for i, v in product(self.idas, self.voltas) if v > i]


def _lista(texto: str) -> list[str]:
    return [p.strip() for p in texto.split("|") if p.strip()]


def carregar_consultas(caminho: str | Path, so_ativas: bool = True) -> list[Consulta]:
    consultas = []
    with open(caminho, encoding="utf-8") as f:
        for n, r in enumerate(csv.DictReader(f), start=2):
            diretos = (r.get("diretos") or "preferir").strip().lower()
            if diretos not in DIRETOS_VALIDOS:
                raise ValueError(f"Linha {n}: diretos deve ser sim, nao ou preferir (veio '{diretos}')")
            alvo = (r.get("preco_alvo_brl") or "").strip()
            c = Consulta(
                consulta_id=r["consulta_id"].strip(), descricao=r.get("descricao", "").strip(),
                origem=r["origem"].strip().upper(), destino=r["destino"].strip().upper(),
                idas=_lista(r["idas"]), voltas=_lista(r["voltas"]),
                adultos=int(r.get("adultos") or 1), diretos=diretos,
                preco_alvo_brl=float(alvo) if alvo else None,
                ativo=(r.get("ativo") or "sim").strip().lower() == "sim",
            )
            if not c.combinacoes():
                raise ValueError(f"Linha {n} ({c.consulta_id}): nenhuma volta depois da ida")
            if c.ativo or not so_ativas:
                consultas.append(c)
    return consultas
