"""Regras de alerta: quando vale a pena avisar.

Objetivo: avisar só quando o preço cai de verdade, para não virar spam.
Um alerta dispara quando o melhor preço desta execução:
  1. fica abaixo do preço-alvo que você cadastrou; ou
  2. é o menor já visto, com folga mínima (padrão 3%); ou
  3. caiu bastante desde a última consulta (padrão 8%).
E não repetimos o aviso se já avisamos um preço igual ou menor nas últimas 12 h.

Ideia para aprender: as regras são funções "puras" (só recebem dados e
devolvem uma resposta, sem internet nem arquivos). Por isso são fáceis de testar.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..fontes.modelo import SIMULADO, Cotacao


@dataclass
class Parametros:
    folga_menor_preco: float = 0.03
    queda_desde_ultima: float = 0.08
    silencio_horas: int = 12


@dataclass
class Alerta:
    consulta_id: str
    descricao: str
    cotacao: Cotacao
    motivos: list[str]
    menor_anterior: float | None
    ultimo_anterior: float | None
    confirmacao: Cotacao | None = None
    confirmacao_nota: str = ""
    extras: dict = field(default_factory=dict)


def mesmo_modo(tipo_dado: str, simulado: bool) -> bool:
    """Preço simulado só se compara com simulado; real só com real."""
    return (tipo_dado == SIMULADO) == simulado


def brl(v: float) -> str:
    return "R$ " + f"{v:,.0f}".replace(",", ".")


def avaliar(*, consulta_id: str, descricao: str, melhor: Cotacao, preco_alvo: float | None,
            historico: list[dict], alertas_enviados: list[dict], agora: datetime,
            p: Parametros = Parametros()) -> Alerta | None:
    simulado = melhor.tipo_dado == SIMULADO
    hist = [h for h in historico
            if h["consulta_id"] == consulta_id and mesmo_modo(h["tipo_dado"], simulado)
            and h["fonte"] != "duffel"]  # Duffel só confirma; a base de comparação é a fonte principal
    preco = melhor.preco_total_brl
    motivos: list[str] = []

    menor_anterior = min((float(h["preco_total_brl"]) for h in hist), default=None)
    ultimo_anterior = None
    if hist:
        ultima_exec = max(h["coletado_em"] for h in hist)
        ultimo_anterior = min(float(h["preco_total_brl"]) for h in hist if h["coletado_em"] == ultima_exec)

    if preco_alvo is not None and preco <= preco_alvo:
        motivos.append(f"abaixo do seu alvo de {brl(preco_alvo)}")
    if menor_anterior is not None and preco <= menor_anterior * (1 - p.folga_menor_preco):
        motivos.append(f"menor preço já visto pelo monitor (antes {brl(menor_anterior)})")
    if ultimo_anterior is not None and preco <= ultimo_anterior * (1 - p.queda_desde_ultima):
        queda = 1 - preco / ultimo_anterior
        motivos.append(f"caiu {queda:.0%} desde a última consulta ({brl(ultimo_anterior)})")
    if not motivos:
        return None

    limite = agora - timedelta(hours=p.silencio_horas)
    for a in alertas_enviados:
        if (a["consulta_id"] == consulta_id and mesmo_modo(a["tipo_dado"], simulado)
                and datetime.fromisoformat(a["enviado_em"]) >= limite
                and float(a["preco_total_brl"]) <= preco * 1.01):
            return None  # já avisamos um preço igual ou melhor há pouco

    return Alerta(consulta_id=consulta_id, descricao=descricao, cotacao=melhor, motivos=motivos,
                  menor_anterior=menor_anterior, ultimo_anterior=ultimo_anterior)
