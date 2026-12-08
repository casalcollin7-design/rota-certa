"""Câmbio oficial do Banco Central (PTAX), gratuito e sem cadastro.

Usado só para converter preços da Duffel que venham em dólar ou euro.
"""
from __future__ import annotations

from datetime import date, timedelta

from .modelo import Http, http_json

URL = ("https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/"
       "CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@di,dataFinalCotacao=@df)"
       "?@moeda='{moeda}'&@di='{di}'&@df='{df}'&$format=json&$orderby=dataHoraCotacao%20desc&$top=1")


def ptax_venda(moeda: str, hoje: date, http: Http = http_json) -> float | None:
    """Última cotação de venda dos últimos 7 dias (cobre fins de semana e feriados)."""
    di = (hoje - timedelta(days=7)).strftime("%m-%d-%Y")
    df = hoje.strftime("%m-%d-%Y")
    r = http("GET", URL.format(moeda=moeda, di=di, df=df), {"Accept": "application/json"}, None)
    valores = r.get("value", [])
    return float(valores[0]["cotacaoVenda"]) if valores else None
