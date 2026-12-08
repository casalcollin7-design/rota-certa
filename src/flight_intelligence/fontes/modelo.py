"""Formato comum de um preço encontrado por qualquer fonte."""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Callable

# Tipos de dado, para nunca misturar preço real com preço de teste:
API_CACHE = "cache"        # preço real, visto por outros usuários nas últimas 48 h
API_AO_VIVO = "ao_vivo"    # preço real, consultado na companhia agora
SIMULADO = "simulado"          # inventado para teste; nunca usar para decidir


@dataclass
class Cotacao:
    coletado_em: str
    consulta_id: str
    fonte: str
    tipo_dado: str
    origem: str
    destino: str
    ida: str
    volta: str
    adultos: int
    preco_total_brl: float          # para todos os adultos, ida e volta
    companhia: str = ""
    escalas: int = 0
    moeda_original: str = "BRL"
    preco_original: float | None = None
    link: str = ""
    datas: str = "exatas"           # "exatas" ou "proximas" (achada fora das datas pedidas, mas perto)

    @property
    def preco_por_adulto_brl(self) -> float:
        return round(self.preco_total_brl / max(self.adultos, 1), 2)


# Uma função que faz o pedido HTTP. Nos testes trocamos por uma função falsa,
# assim nenhum teste acessa a internet.
Http = Callable[[str, str, dict, bytes | None], dict]


class ErroHttp(RuntimeError):
    """Erro de uma API com o código HTTP e a explicação que ela devolveu."""


def http_json(metodo: str, url: str, cabecalhos: dict, corpo: bytes | None = None) -> dict:
    # Alguns serviços recusam o "Python-urllib" padrão; nos identificamos.
    cabecalhos = {"User-Agent": "flight-intelligence-monitor/1.0", **cabecalhos}
    req = urllib.request.Request(url, data=corpo, method=metodo, headers=cabecalhos)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        # A explicação vem no corpo da resposta (nunca contém a nossa chave,
        # que vai no cabeçalho). Guardamos só o começo, numa linha.
        try:
            detalhe = e.read().decode("utf-8", "replace")
        except Exception:
            detalhe = ""
        detalhe = " ".join(detalhe.split())[:160]
        raise ErroHttp(f"HTTP {e.code} {detalhe}".strip()) from None
