"""Travelpayouts / Aviasales Data API: preços em cache, gratuitos.

São os menores preços que usuários da Aviasales encontraram nas últimas 48 h.
Não é o preço "ao vivo", mas é grátis e ótimo para vigiar tendência.
Documentação: https://support.travelpayouts.com/hc/en-us/articles/203956163

Atenção: o preço vem por adulto. Multiplicamos pela quantidade de adultos.
"""
from __future__ import annotations

import urllib.parse
from datetime import date, timedelta

from .modelo import API_CACHE, Cotacao, Http, http_json

URL = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates"
FONTE = "travelpayouts"


def montar_url(origem: str, destino: str, ida: str, volta: str, so_diretos: bool) -> str:
    # volta vazia = passagem só de ida (one_way=true, sem return_at).
    params = {
        "origin": origem, "destination": destino, "departure_at": ida,
        **({"return_at": volta, "one_way": "false"} if volta else {"one_way": "true"}),
        "direct": "true" if so_diretos else "false",
        "currency": "brl", "market": "br", "sorting": "price",
        "unique": "false", "limit": 10, "page": 1,
    }
    return f"{URL}?{urllib.parse.urlencode(params)}"


def _dia(texto: str) -> date:
    return date.fromisoformat(str(texto)[:10])


def ler_resposta(resposta: dict, *, consulta_id: str, adultos: int, coletado_em: str,
                 ida: str, volta: str, janela: tuple[date, date, date, date] | None = None
                 ) -> list[Cotacao]:
    """Sem `janela`, aceita só as datas exatas pedidas. Com `janela`
    (ida mínima, ida máxima, volta mínima, volta máxima), aceita qualquer
    data dentro dela e marca a cotação como datas "proximas". Na janela de
    só ida, volta mínima e máxima são None."""
    if not resposta.get("success", False):
        raise RuntimeError(f"Travelpayouts recusou o pedido: {resposta.get('error')}")
    cotacoes = []
    for item in resposta.get("data", []):
        d_ida, d_volta = str(item.get("departure_at", ""))[:10], str(item.get("return_at", ""))[:10]
        if janela is None:
            # O cache pode trazer datas vizinhas; ficamos só com as datas pedidas.
            if d_ida != ida or d_volta != volta:
                continue
        else:
            so_ida = janela[2] is None
            if not d_ida or (not so_ida and not d_volta):
                continue
            i = _dia(d_ida)
            if not janela[0] <= i <= janela[1]:
                continue
            if so_ida:
                d_volta = ""
            else:
                v = _dia(d_volta)
                if not (janela[2] <= v <= janela[3] and v > i):
                    continue
        por_adulto = float(item["price"])
        cotacoes.append(Cotacao(
            coletado_em=coletado_em, consulta_id=consulta_id, fonte=FONTE, tipo_dado=API_CACHE,
            origem=item.get("origin_airport") or item.get("origin", ""),
            destino=item.get("destination_airport") or item.get("destination", ""),
            ida=d_ida if janela else ida, volta=d_volta if janela else volta, adultos=adultos,
            preco_total_brl=round(por_adulto * adultos, 2),
            companhia=item.get("airline", ""),
            escalas=int(item.get("transfers", 0) or 0) + int(item.get("return_transfers", 0) or 0),
            moeda_original="BRL", preco_original=por_adulto,
            link=("https://www.aviasales.com" + item["link"]) if item.get("link") else "",
            datas="exatas" if (d_ida, d_volta) == (ida, volta) else "proximas",
        ))
    return cotacoes


def buscar(token: str, *, consulta_id: str, origem: str, destino: str, ida: str, volta: str,
           adultos: int, so_diretos: bool, coletado_em: str, http: Http = http_json) -> list[Cotacao]:
    url = montar_url(origem, destino, ida, volta, so_diretos)
    resposta = http("GET", url, {"X-Access-Token": token, "Accept": "application/json"}, None)
    return ler_resposta(resposta, consulta_id=consulta_id, adultos=adultos,
                        coletado_em=coletado_em, ida=ida, volta=volta)


def buscar_mes(token: str, *, consulta_id: str, origem: str, destino: str, idas: list[str],
               voltas: list[str], adultos: int, coletado_em: str, folga_dias: int = 3,
               http: Http = http_json) -> list[Cotacao]:
    """Plano B para rotas pouco pesquisadas: pede o mês inteiro, com ou sem
    conexão, e aceita datas até `folga_dias` antes ou depois das pedidas."""
    folga = timedelta(days=folga_dias)
    janela = (_dia(min(idas)) - folga, _dia(max(idas)) + folga,
              (_dia(min(voltas)) - folga) if voltas else None, (_dia(max(voltas)) + folga) if voltas else None)
    url = montar_url(origem, destino, min(idas)[:7], min(voltas)[:7] if voltas else "", so_diretos=False)
    url = url.replace("limit=10", "limit=100")
    resposta = http("GET", url, {"X-Access-Token": token, "Accept": "application/json"}, None)
    return ler_resposta(resposta, consulta_id=consulta_id, adultos=adultos, coletado_em=coletado_em,
                        ida="", volta="", janela=janela)
