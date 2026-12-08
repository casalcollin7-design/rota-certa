"""Pesquisas só de ida: coluna "voltas" em branco em config/consultas.csv."""
import sys
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from flight_intelligence import notificar  # noqa: E402
from flight_intelligence.fontes import duffel, travelpayouts  # noqa: E402
from flight_intelligence.monitor.consultas import carregar_consultas  # noqa: E402

CABECALHO = "consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos,preco_alvo_brl,ativo,observacao\n"


def test_consulta_so_ida(tmp_path):
    arq = tmp_path / "c.csv"
    arq.write_text(CABECALHO + "mar27_scl,GRU → SCL,GRU,SCL,2027-03-11|2027-03-12,,2,preferir,,sim,\n", encoding="utf-8")
    c = carregar_consultas(arq)[0]
    assert c.so_ida
    assert c.combinacoes() == [("2027-03-11", ""), ("2027-03-12", "")]


def test_travelpayouts_so_ida_pede_one_way():
    q = parse_qs(urlparse(travelpayouts.montar_url("GRU", "SCL", "2027-03-11", "", False)).query)
    assert q["one_way"] == ["true"] and "return_at" not in q
    q = parse_qs(urlparse(travelpayouts.montar_url("GRU", "SCL", "2027-03-11", "2027-03-18", False)).query)
    assert q["one_way"] == ["false"] and q["return_at"] == ["2027-03-18"]


def test_travelpayouts_so_ida_le_resposta():
    resp = {"success": True, "data": [
        {"departure_at": "2027-03-11T08:00:00-03:00", "price": 900, "airline": "LA", "transfers": 0, "origin": "GRU", "destination": "SCL"},
        {"departure_at": "2027-03-20T08:00:00-03:00", "price": 700, "airline": "LA", "transfers": 0, "origin": "GRU", "destination": "SCL"},
    ]}
    exatas = travelpayouts.ler_resposta(resp, consulta_id="x", adultos=2, coletado_em="t", ida="2027-03-11", volta="")
    assert [(c.ida, c.volta, c.preco_total_brl) for c in exatas] == [("2027-03-11", "", 1800.0)]
    janela = (date(2027, 3, 8), date(2027, 3, 15), None, None)
    proximas = travelpayouts.ler_resposta(resp, consulta_id="x", adultos=2, coletado_em="t", ida="", volta="", janela=janela)
    assert [(c.ida, c.volta) for c in proximas] == [("2027-03-11", "")]


def test_duffel_so_ida_um_trecho():
    pedido = duffel.montar_pedido("GRU", "SCL", "2027-03-11", "", 2, False)
    assert len(pedido["data"]["slices"]) == 1


def test_links_so_ida():
    assert notificar.link_aviasales("GRU", "SCL", "2027-03-11", "", 2) == "https://www.aviasales.com/search/GRU1103SCL2"
    assert "one+way" in notificar.link_google_voos("GRU", "SCL", "2027-03-11", "", 2)
