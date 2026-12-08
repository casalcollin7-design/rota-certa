"""Memória do monitor: arquivos CSV que crescem a cada execução.

- observacoes_monitor.csv: o melhor preço de cada combinação de datas, a cada execução.
- alertas_enviados.csv: cada alerta disparado (evita repetir o mesmo aviso).
- execucoes.csv: um resumo de cada execução (quantas buscas, erros, custo).

No GitHub Actions estes arquivos ficam no ramo `dados-monitor`, separado do
código. Mais tarde viram tabelas no PostgreSQL.
"""
from __future__ import annotations

import csv
from dataclasses import asdict
from pathlib import Path

from ..fontes.modelo import Cotacao

OBS = "observacoes_monitor.csv"
ALERTAS = "alertas_enviados.csv"
EXECUCOES = "execucoes.csv"

CAMPOS_OBS = [
    "coletado_em", "consulta_id", "fonte", "tipo_dado", "origem", "destino", "ida", "volta",
    "adultos", "preco_total_brl", "preco_por_adulto_brl", "companhia", "escalas",
    "moeda_original", "preco_original", "link", "datas",
]
CAMPOS_ALERTAS = ["enviado_em", "consulta_id", "tipo_dado", "preco_total_brl", "motivos", "canais"]
CAMPOS_EXEC = ["inicio", "modo", "consultas", "buscas", "cotacoes", "erros", "buscas_duffel",
               "custo_duffel_usd", "alertas"]


def ler(pasta: Path, nome: str) -> list[dict]:
    caminho = Path(pasta) / nome
    if not caminho.exists():
        return []
    with open(caminho, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _atualizar_cabecalho(caminho: Path, campos: list[str]) -> None:
    """Quando uma coluna nova entra no programa (ex.: "datas"), o arquivo antigo continuava com o
    cabeçalho velho e a coluna nova ficava "sem nome" (o app e o monitor não a liam). Aqui o
    cabeçalho é reescrito; cada linha é lida pela posição das colunas que ela realmente tem."""
    with open(caminho, encoding="utf-8", newline="") as f:
        linhas = list(csv.reader(f))
    if not linhas or linhas[0] == campos:
        return
    velho = linhas[0]
    novas = []
    for r in linhas[1:]:
        nomes = campos if len(r) == len(campos) else velho
        novas.append(dict(zip(nomes, r)))
    with open(caminho, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos, extrasaction="ignore")
        w.writeheader()
        w.writerows(novas)


def acrescentar(pasta: Path, nome: str, campos: list[str], linhas: list[dict]) -> None:
    if not linhas:
        return
    caminho = Path(pasta) / nome
    caminho.parent.mkdir(parents=True, exist_ok=True)
    novo = not caminho.exists()
    if not novo:
        _atualizar_cabecalho(caminho, campos)
    with open(caminho, "a", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos, extrasaction="ignore")
        if novo:
            w.writeheader()
        w.writerows(linhas)


def cotacao_para_linha(c: Cotacao) -> dict:
    linha = asdict(c)
    linha["preco_por_adulto_brl"] = c.preco_por_adulto_brl
    return linha
