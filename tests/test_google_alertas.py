"""Testes do leitor de alertas do Google. Rodar com:  pytest"""
import sys
from datetime import datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "src"))

from flight_intelligence.ingest.google_alertas import (  # noqa: E402
    carregar_monitores, gmail_id_para_datetime, ler_alerta, parse_brl, processar,
)

MON = carregar_monitores(RAIZ / "config" / "monitoramentos.csv")


def test_parse_brl():
    assert parse_brl("6.186") == 6186
    assert parse_brl("906") == 906
    assert parse_brl("1.234,50") == 1234.5


def test_data_pelo_id_do_gmail():
    # E-mail real recebido em 2026-11-28 15:24:39 UTC
    d = gmail_id_para_datetime("1a222c22a8ebb021")
    assert d.replace(microsecond=0) == datetime(2026, 11, 28, 15, 24, 39, tzinfo=timezone.utc)


def test_voo_so_assunto_destino_unico():
    r = {"id": "1a23cb1d84408477", "body": "",
         "subject": "Agora, o preço do seu voo monitorado para Santiago é R$ 2.218 (o preço era R$ 1.909)"}
    [o] = ler_alerta(r, MON)
    assert (o.monitor_id, o.preco_brl, o.preco_anterior_brl, o.passageiros) == ("voo_scl", 2218, 1909, 1)
    assert o.tipo_dado == "email_alerta"


def test_voo_buenos_aires_so_assunto_fica_ambiguo():
    r = {"id": "1a1145f4cb4bdc8c", "body": "",
         "subject": "Agora, o preço do seu voo monitorado para Buenos Aires é R$ 5.840 (o preço era R$ 6.210)"}
    [o] = ler_alerta(r, MON)
    assert o.monitor_id.startswith("ambiguo:")


def test_voo_varios_destinos_no_corpo():
    corpo = (
        "São Paulo, Campinas para Buenos Aires\nqua., 30 de dez. – dom., 3 de jan.\n"
        "Ida e volta · 2 adultos\nR$ 6.342 (de R$ 9.166)\nhttps://x\n\n"
        "São Paulo para Punta Cana\nqui., 11 de mar. – qui., 18 de mar.\n"
        "Ida e volta · 1 adulto\nR$ 2.120 (aumentou de R$ 1.778)\n"
    )
    obs = ler_alerta({"id": "1a222c22a8ebb021", "subject": "...", "body": corpo}, MON)
    assert [(o.monitor_id, o.preco_brl, o.preco_anterior_brl, o.passageiros) for o in obs] == [
        ("voo_ba_sp_cpq", 6342, 9166, 2), ("voo_puj", 2120, 1778, 1)]


def test_hotel_especifico():
    r = {"id": "1a2395f277412572",
         "subject": "Os preços de Hotel Exemplo (qui., 11 de mar. – qui., 18 de mar.) diminuíram",
         "body": "Hotel Exemplo\n\n4.6\n\n(39335)\n\nHotel 4 estrelas\n\nR$ 1.348\n\nR$ 1.508\n\nVer preços"}
    [o] = ler_alerta(r, MON)
    assert (o.monitor_id, o.preco_brl, o.preco_anterior_brl) == ("hotel_exemplo_puj", 1348, 1508)


def test_lista_de_hoteis():
    corpo = ("Preços monitorados de hotéis\nPunta Cana · qui., 11 de mar. – qui., 18 de mar.\n\n"
             "[1] AC Hotel Punta Cana\nR$ 664 – era R$ 1.041\n\n"
             "[2] Larimar Punta Cana Resort\nR$ 842 – 59% mais barato que o normal\n")
    obs = ler_alerta({"id": "1a23430eca4c8424", "subject": "Os preços dos hotéis em Punta Cana diminuíram",
                      "body": corpo}, MON)
    assert [(o.item, o.preco_brl, o.preco_anterior_brl, o.nota_google) for o in obs] == [
        ("AC Hotel Punta Cana", 664, 1041, ""),
        ("Larimar Punta Cana Resort", 842, None, "59% mais barato que o normal")]


def test_corrente_de_precos_resolve_ambiguidade():
    corpo = ("São Paulo, Campinas para Buenos Aires\nqua., 30 de dez. – dom., 3 de jan.\n"
             "Ida e volta · 2 adultos\nR$ 7.535 (aumentou de R$ 6.852)\n")
    registros = [
        {"id": "1a173ac762047108", "body": "",
         "subject": "Agora, o preço do seu voo monitorado para Buenos Aires é R$ 6.852 (o preço era R$ 6.394)"},
        {"id": "1a17df95b1710b06", "subject": "...", "body": corpo},
    ]
    linhas = processar(registros, MON)
    assert {l["monitor_id"] for l in linhas} == {"voo_ba_sp_cpq"}


def test_arquivo_real_sem_perdas():
    import json
    import pytest
    arquivos = sorted((RAIZ / "data" / "raw").glob("alertas_google_*.jsonl"))
    if not arquivos:
        pytest.skip("os e-mails reais ficam fora da versão pública (dados pessoais)")
    registros = [json.loads(l) for l in open(arquivos[0], encoding="utf-8")]
    linhas = processar(registros, MON)
    ids_com_obs = {l["mensagem_id"] for l in linhas}
    assert ids_com_obs == {r["id"] for r in registros}, "todo e-mail deve gerar ao menos uma observação"
    assert all(l["tipo_dado"] == "email_alerta" for l in linhas)
