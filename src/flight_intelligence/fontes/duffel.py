"""Duffel: preço ao vivo, direto das companhias.

CUSTO: quem não emite passagens pela Duffel paga US$ 0,005 por busca
(https://duffel.com/pricing, "excess search"). Por isso o monitor só usa a
Duffel para CONFIRMAR um alerta, com limite de buscas por execução, e só se o
dono cadastrar a chave DUFFEL_TOKEN. Chaves de teste (duffel_test_...) são
grátis, mas devolvem voos fictícios: o monitor marca esses como "simulado".
"""
from __future__ import annotations

import json

from .modelo import API_AO_VIVO, SIMULADO, Cotacao, Http, http_json

URL = "https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=20000"
FONTE = "duffel"
CUSTO_POR_BUSCA_USD = 0.005


def montar_pedido(origem: str, destino: str, ida: str, volta: str, adultos: int,
                  so_diretos: bool) -> dict:
    slices = [{"origin": origem, "destination": destino, "departure_date": ida}]
    if volta:  # volta vazia = só ida
        slices.append({"origin": destino, "destination": origem, "departure_date": volta})
    pedido = {
        "slices": slices,
        "passengers": [{"type": "adult"} for _ in range(adultos)],
        "cabin_class": "economy",
    }
    if so_diretos:
        pedido["max_connections"] = 0
    return {"data": pedido}


def ler_resposta(resposta: dict, *, consulta_id: str, adultos: int, coletado_em: str,
                 ida: str, volta: str, cambio: dict[str, float], teste: bool) -> list[Cotacao]:
    cotacoes = []
    for oferta in resposta.get("data", {}).get("offers", []):
        moeda = oferta["total_currency"]
        valor = float(oferta["total_amount"])
        if moeda != "BRL" and moeda not in cambio:
            continue  # sem cotação do câmbio, não arriscamos converter
        brl = valor if moeda == "BRL" else valor * cambio[moeda]
        fatias = oferta.get("slices", [])
        escalas = sum(max(len(f.get("segments", [])) - 1, 0) for f in fatias)
        orig = fatias[0]["origin"]["iata_code"] if fatias else ""
        dest = fatias[0]["destination"]["iata_code"] if fatias else ""
        cotacoes.append(Cotacao(
            coletado_em=coletado_em, consulta_id=consulta_id, fonte=FONTE,
            tipo_dado=SIMULADO if teste else API_AO_VIVO,
            origem=orig, destino=dest, ida=ida, volta=volta, adultos=adultos,
            preco_total_brl=round(brl, 2), companhia=oferta.get("owner", {}).get("name", ""),
            escalas=escalas, moeda_original=moeda, preco_original=valor,
        ))
    return cotacoes


def buscar(token: str, *, consulta_id: str, origem: str, destino: str, ida: str, volta: str,
           adultos: int, so_diretos: bool, coletado_em: str, cambio: dict[str, float],
           http: Http = http_json) -> list[Cotacao]:
    corpo = json.dumps(montar_pedido(origem, destino, ida, volta, adultos, so_diretos)).encode()
    cab = {"Authorization": f"Bearer {token}", "Duffel-Version": "v2",
           "Content-Type": "application/json", "Accept": "application/json"}
    resposta = http("POST", URL, cab, corpo)
    return ler_resposta(resposta, consulta_id=consulta_id, adultos=adultos, coletado_em=coletado_em,
                        ida=ida, volta=volta, cambio=cambio, teste=token.startswith("duffel_test"))
