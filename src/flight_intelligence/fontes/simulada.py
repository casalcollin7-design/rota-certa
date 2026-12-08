"""Fonte simulada: preços inventados, sempre marcados como "simulado".

Serve para testar o caminho inteiro (agendamento, histórico e alertas no
Telegram/e-mail) antes de ter chaves de API. Nunca usar para decidir compra.
"""
from __future__ import annotations

import hashlib

from .modelo import SIMULADO, Cotacao

BASE_POR_ADULTO = {"BUE": 1900, "SCL": 2100, "PUJ": 4200, "CTG": 3600, "ADZ": 4000}


def buscar(*, consulta_id: str, origem: str, destino: str, ida: str, volta: str, adultos: int,
           coletado_em: str, semente: str = "") -> list[Cotacao]:
    # Variação de até ±15%, que muda a cada execução (semente = horário).
    h = int(hashlib.sha256(f"{consulta_id}{ida}{volta}{semente}".encode()).hexdigest()[:8], 16)
    fator = 0.85 + (h % 3000) / 10000
    por_adulto = round(BASE_POR_ADULTO.get(destino, 3000) * fator, 0)
    return [Cotacao(
        coletado_em=coletado_em, consulta_id=consulta_id, fonte="simulada", tipo_dado=SIMULADO,
        origem=origem, destino=destino, ida=ida, volta=volta, adultos=adultos,
        preco_total_brl=por_adulto * adultos, companhia="(simulado)",
    )]
