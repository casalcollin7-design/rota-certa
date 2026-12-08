"""Testes do monitor agendado. Nenhum teste acessa a internet: as respostas
das APIs são exemplos fixos e o envio de alertas é uma função falsa."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1]
# Cópia congelada do cenário de março. Os testes NÃO leem config/consultas.csv, porque esse
# arquivo é seu e muda sempre que você edita uma pesquisa pelo app.
CENARIO = Path(__file__).resolve().parent / "dados" / "consultas_cenario.csv"
sys.path.insert(0, str(RAIZ / "src"))

from flight_intelligence import notificar  # noqa: E402
from flight_intelligence.fontes import duffel, travelpayouts  # noqa: E402
from flight_intelligence.fontes.modelo import API_CACHE, SIMULADO, Cotacao  # noqa: E402
from flight_intelligence.monitor import estado  # noqa: E402
from flight_intelligence.monitor.consultas import carregar_consultas  # noqa: E402
from flight_intelligence.monitor.executar import executar  # noqa: E402
from flight_intelligence.monitor.regras import avaliar  # noqa: E402

AGORA = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)


# --- configuração -------------------------------------------------------------

def test_consultas_do_cenario_de_marco():
    cs = carregar_consultas(CENARIO)
    assert [c.destino for c in cs] == ["BUE", "SCL", "PUJ", "CTG", "ADZ"]
    assert all(c.origem == "GRU" and c.adultos == 2 for c in cs)
    # 2 idas x 4 voltas = 8 combinações por destino
    assert len(cs[0].combinacoes()) == 8


def test_consulta_nova_e_pausada(tmp_path):
    cfg = tmp_path / "c.csv"
    cfg.write_text(
        "consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos,preco_alvo_brl,ativo\n"
        "lis,GRU→Lisboa,gru,lis,2027-05-01,2027-05-10|2027-04-20,1,nao,4000,sim\n"
        "mia,GRU→Miami,GRU,MIA,2027-05-01,2027-05-10,1,sim,,nao\n", encoding="utf-8")
    cs = carregar_consultas(cfg)
    assert len(cs) == 1 and cs[0].origem == "GRU" and cs[0].preco_alvo_brl == 4000
    assert cs[0].combinacoes() == [("2027-05-01", "2027-05-10")]  # volta antes da ida é ignorada


def test_config_invalida(tmp_path):
    cfg = tmp_path / "c.csv"
    cfg.write_text("consulta_id,descricao,origem,destino,idas,voltas,adultos,diretos\n"
                   "x,x,GRU,SCL,2027-03-11,2027-03-18,2,talvez\n", encoding="utf-8")
    with pytest.raises(ValueError, match="diretos"):
        carregar_consultas(cfg)


# --- fontes ------------------------------------------------------------------

RESP_TP = {"success": True, "currency": "brl", "data": [
    {"origin": "SAO", "destination": "SCL", "origin_airport": "GRU", "destination_airport": "SCL",
     "price": 1850, "airline": "LA", "transfers": 0, "return_transfers": 0,
     "departure_at": "2027-03-11T08:00:00-03:00", "return_at": "2027-03-18T19:00:00-03:00",
     "link": "/search/GRU1103SCL18032"},
    {"origin": "SAO", "destination": "SCL", "origin_airport": "GRU", "destination_airport": "SCL",
     "price": 1500, "airline": "JA", "transfers": 0, "return_transfers": 0,
     "departure_at": "2027-03-10T08:00:00-03:00", "return_at": "2027-03-18T19:00:00-03:00"},
]}


def test_travelpayouts_multiplica_por_adulto_e_filtra_datas():
    cs = travelpayouts.ler_resposta(RESP_TP, consulta_id="scl", adultos=2, coletado_em="t",
                                    ida="2027-03-11", volta="2027-03-18")
    assert len(cs) == 1  # a de 10/03 não é a data pedida
    assert cs[0].preco_total_brl == 3700 and cs[0].preco_por_adulto_brl == 1850
    assert cs[0].tipo_dado == API_CACHE and cs[0].link.startswith("https://www.aviasales.com/")


def test_travelpayouts_monta_pedido_sem_token_na_url():
    chamadas = []

    def http(metodo, url, cab, corpo):
        chamadas.append((metodo, url, cab))
        return RESP_TP

    travelpayouts.buscar("SEGREDO", consulta_id="scl", origem="GRU", destino="SCL", ida="2027-03-11",
                         volta="2027-03-18", adultos=2, so_diretos=True, coletado_em="t", http=http)
    metodo, url, cab = chamadas[0]
    assert "SEGREDO" not in url and cab["X-Access-Token"] == "SEGREDO"
    assert "direct=true" in url and "currency=brl" in url


RESP_DUFFEL = {"data": {"offers": [
    {"total_amount": "700.00", "total_currency": "USD", "owner": {"name": "LATAM"},
     "slices": [{"origin": {"iata_code": "GRU"}, "destination": {"iata_code": "SCL"}, "segments": [{}]},
                {"origin": {"iata_code": "SCL"}, "destination": {"iata_code": "GRU"}, "segments": [{}]}]},
    {"total_amount": "3900.00", "total_currency": "BRL", "owner": {"name": "Sky"},
     "slices": [{"origin": {"iata_code": "GRU"}, "destination": {"iata_code": "SCL"}, "segments": [{}, {}]},
                {"origin": {"iata_code": "SCL"}, "destination": {"iata_code": "GRU"}, "segments": [{}]}]},
    {"total_amount": "500.00", "total_currency": "JPY", "owner": {"name": "X"}, "slices": []},
]}}


def test_duffel_converte_moeda_e_conta_escalas():
    cs = duffel.ler_resposta(RESP_DUFFEL, consulta_id="scl", adultos=2, coletado_em="t",
                             ida="2027-03-11", volta="2027-03-18", cambio={"USD": 5.5}, teste=False)
    assert [c.preco_total_brl for c in cs] == [3850, 3900]  # JPY sem câmbio é descartado
    assert cs[0].moeda_original == "USD" and cs[1].escalas == 1


def test_duffel_chave_de_teste_vira_simulado():
    cs = duffel.ler_resposta(RESP_DUFFEL, consulta_id="scl", adultos=2, coletado_em="t",
                             ida="2027-03-11", volta="2027-03-18", cambio={"USD": 5.5}, teste=True)
    assert all(c.tipo_dado == SIMULADO for c in cs)


def test_duffel_pedido_com_dois_adultos_e_so_diretos():
    p = duffel.montar_pedido("GRU", "SCL", "2027-03-11", "2027-03-18", 2, True)["data"]
    assert len(p["passengers"]) == 2 and p["max_connections"] == 0
    assert p["slices"][1] == {"origin": "SCL", "destination": "GRU", "departure_date": "2027-03-18"}


# --- regras de alerta -------------------------------------------------------

def cot(preco, tipo=API_CACHE, quando="2026-12-05T12:00:00+00:00"):
    return Cotacao(coletado_em=quando, consulta_id="scl", fonte="travelpayouts", tipo_dado=tipo,
                   origem="GRU", destino="SCL", ida="2027-03-11", volta="2027-03-18", adultos=2,
                   preco_total_brl=preco)


def hist(*precos_por_exec, tipo=API_CACHE):
    linhas = []
    for i, p in enumerate(precos_por_exec):
        q = cot(p, tipo, quando=(AGORA - timedelta(hours=3 * (len(precos_por_exec) - i))).isoformat())
        linhas.append(estado.cotacao_para_linha(q))
    return linhas


def av(preco, historico, alvo=None, enviados=(), tipo=API_CACHE):
    return avaliar(consulta_id="scl", descricao="GRU→SCL", melhor=cot(preco, tipo), preco_alvo=alvo,
                   historico=historico, alertas_enviados=list(enviados), agora=AGORA)


def test_primeira_execucao_so_registra():
    assert av(3000, []) is None


def test_menor_preco_ja_visto():
    a = av(3500, hist(4000, 3700, 3800))
    assert a and "menor preço já visto" in a.motivos[0]


def test_variacao_pequena_nao_alerta():
    assert av(3650, hist(4000, 3700, 3700)) is None  # só 1,4% abaixo do menor


def test_queda_forte_desde_a_ultima():
    a = av(3600, hist(3400, 4000))  # não é recorde, mas caiu 10% desde a última
    assert a and any("caiu 10%" in m for m in a.motivos)


def test_preco_alvo():
    a = av(3900, hist(3800), alvo=4000)
    assert a and "alvo" in a.motivos[0]


def test_nao_repete_alerta_em_12h():
    enviados = [{"enviado_em": (AGORA - timedelta(hours=3)).isoformat(), "consulta_id": "scl",
                 "tipo_dado": API_CACHE, "preco_total_brl": "3400"}]
    assert av(3420, hist(4000), enviados=enviados) is None
    assert av(3000, hist(4000), enviados=enviados) is not None  # preço ainda melhor avisa de novo


def test_simulado_nao_se_mistura_com_real():
    assert av(1000, hist(4000, tipo=SIMULADO)) is None  # real nunca compara com simulado


def test_texto_do_alerta_marca_simulado():
    a = av(1000, hist(4000, tipo=SIMULADO), tipo=SIMULADO)
    t = notificar.texto_alerta(a)
    assert "SIMULADO" in t and "R$ 1.000" in t and "R$ 500 por pessoa" in t


def test_canais_so_com_chaves():
    assert notificar.canais_configurados({}) == []
    assert notificar.canais_configurados({"TELEGRAM_BOT_TOKEN": "a", "TELEGRAM_CHAT_ID": "b"}) == ["telegram"]


# --- execução completa (sem internet) ----------------------------------------

def http_falso(precos_por_destino, duffel_resp=None, contador=None):
    def http(metodo, url, cab, corpo):
        if contador is not None:
            contador.append(url)
        if "travelpayouts" in url:
            q = dict(p.split("=") for p in url.split("?")[1].split("&"))
            preco = precos_por_destino.get(q["destination"])
            if preco is None or q["direct"] == "true" and q["destination"] == "ADZ":
                return {"success": True, "data": []}
            return {"success": True, "data": [{
                "origin_airport": "GRU", "destination_airport": q["destination"], "price": preco,
                "airline": "XX", "transfers": 0 if q["direct"] == "true" else 1, "return_transfers": 0,
                "departure_at": q["departure_at"] + "T08:00:00", "return_at": q["return_at"] + "T08:00:00"}]}
        if "duffel" in url:
            return duffel_resp
        if "bcb.gov.br" in url:
            return {"value": [{"cotacaoVenda": 5.5}]}
        raise AssertionError(url)
    return http


def test_execucao_completa_alerta_e_historico(tmp_path):
    enviados = []

    def enviar(assunto, texto, env, botoes=None, html=None):
        enviados.append(texto)
        return ["telegram"], []

    env = {"TRAVELPAYOUTS_TOKEN": "t"}
    base = {"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800, "ADZ": 2100}
    r1 = executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                  http=http_falso(base), agora=AGORA, enviar=enviar)
    assert r1["execucao"]["buscas"] == 40 and r1["execucao"]["cotacoes"] == 40
    assert not r1["alertas"] and not enviados  # primeira execução: só linha de base

    mais_barato = dict(base, SCL=900)  # Santiago caiu ~18%
    r2 = executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                  http=http_falso(mais_barato), agora=AGORA + timedelta(hours=3), enviar=enviar)
    assert [a.consulta_id for a in r2["alertas"]] == ["mar27_scl"]
    assert "R$ 1.800" in enviados[0]
    assert len(estado.ler(tmp_path, estado.OBS)) == 80
    assert estado.ler(tmp_path, estado.ALERTAS)[0]["canais"] == "telegram"

    # San Andrés: sem voo direto, o modo "preferir" aceita conexão
    adz = [o for o in estado.ler(tmp_path, estado.OBS) if o["consulta_id"] == "mar27_adz"]
    assert adz and all(o["escalas"] == "1" for o in adz)


def test_duffel_so_confirma_alertas_e_respeita_limite(tmp_path):
    env = {"TRAVELPAYOUTS_TOKEN": "t", "DUFFEL_TOKEN": "duffel_live_x"}
    base = {"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800, "ADZ": 2100}
    nada = lambda *a, **k: ([], [])  # noqa: E731
    executar(config=CENARIO, pasta_estado=tmp_path, env=env,
             http=http_falso(base), agora=AGORA, enviar=nada)
    urls = []
    tudo_caiu = {k: v * 0.7 for k, v in base.items()}
    r = executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                 http=http_falso(tudo_caiu, RESP_DUFFEL, urls), agora=AGORA + timedelta(hours=3),
                 enviar=nada, max_duffel=2)
    assert len(r["alertas"]) == 5
    assert sum("duffel" in u for u in urls) == 2  # limite de buscas pagas
    assert r["execucao"]["custo_duffel_usd"] == 0.01
    assert sum(1 for a in r["alertas"] if a.confirmacao) == 2


def test_modo_simulado_sem_chaves(tmp_path):
    r = executar(config=CENARIO, pasta_estado=tmp_path, env={},
                 simular=True, resumo=True, agora=AGORA, enviar=lambda *a, **k: ([], []))
    assert r["execucao"]["modo"] == "simulado"
    assert all(o["tipo_dado"] == "simulado" for o in estado.ler(tmp_path, estado.OBS))
    assert "SIMULADO" in r["resumo"]


def test_sem_chave_real_explica(tmp_path):
    with pytest.raises(SystemExit, match="TRAVELPAYOUTS_TOKEN"):
        executar(config=CENARIO, pasta_estado=tmp_path, env={})


def test_uma_falha_nao_derruba_as_outras(tmp_path):
    def http(metodo, url, cab, corpo):
        if "destination=PUJ" in url:
            raise TimeoutError()
        return http_falso({"BUE": 1000, "SCL": 1100, "CTG": 1800, "ADZ": 2100})(metodo, url, cab, corpo)

    r = executar(config=CENARIO, pasta_estado=tmp_path,
                 env={"TRAVELPAYOUTS_TOKEN": "t"}, http=http, agora=AGORA, enviar=lambda *a, **k: ([], []))
    assert len(r["erros"]) == 8 and r["execucao"]["cotacoes"] == 32 and not r["falhou_tudo"]


def test_explica_erros_do_telegram():
    assert "TELEGRAM_CHAT_ID" in notificar.explicar("HTTP 400 Bad Request: chat not found")
    assert "TELEGRAM_BOT_TOKEN" in notificar.explicar("HTTP 401 Unauthorized")


def test_resumo_sem_canal_falha_em_voz_alta(tmp_path, monkeypatch, capsys):
    from flight_intelligence.monitor import executar as ex
    for k in ("TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "SMTP_USUARIO", "SMTP_SENHA", "EMAIL_ALERTAS_PARA"):
        monkeypatch.delenv(k, raising=False)
    rc = ex.main(["--estado", str(tmp_path), "--simular", "--resumo"])
    saida = capsys.readouterr().out
    assert rc == 1 and "Nenhum canal configurado" in saida


def test_resumo_entregue_aparece_no_registro(tmp_path, monkeypatch, capsys):
    from flight_intelligence.monitor import executar as ex
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "x")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "1")
    monkeypatch.setattr(notificar, "enviar_telegram", lambda *a: None)
    rc = ex.main(["--estado", str(tmp_path), "--simular", "--resumo"])
    assert rc == 0 and "✅ telegram: enviado" in capsys.readouterr().out


def test_erro_da_api_aparece_agrupado_com_dica(tmp_path):
    from flight_intelligence.fontes.modelo import ErroHttp

    def http(metodo, url, cab, corpo):
        raise ErroHttp('HTTP 401 {"error":"Unauthorized"}')

    r = executar(config=CENARIO, pasta_estado=tmp_path,
                 env={"TRAVELPAYOUTS_TOKEN": "t"}, http=http, agora=AGORA, enviar=lambda *a, **k: ([], []))
    assert r["falhou_tudo"]
    assert "40x ErroHttp: HTTP 401" in r["resumo"] and "TRAVELPAYOUTS_TOKEN" in r["resumo"]


def test_http_json_envia_user_agent_e_le_o_erro(monkeypatch):
    import io
    import urllib.error
    import urllib.request
    from flight_intelligence.fontes import modelo
    vistos = {}

    def falso(req, timeout):
        vistos["ua"] = req.get_header("User-agent")
        raise urllib.error.HTTPError(req.full_url, 401, "x", {}, io.BytesIO(b'{"error": "Unauthorized"}'))

    monkeypatch.setattr(urllib.request, "urlopen", falso)
    with pytest.raises(modelo.ErroHttp, match="HTTP 401"):
        modelo.http_json("GET", "https://exemplo", {"X-Access-Token": "t"})
    assert vistos["ua"].startswith("flight-intelligence")


def test_rota_sem_preco_exato_usa_datas_proximas(tmp_path):
    """GRU→San Andrés: nada nas datas exatas, mas o cache do mês tem 10/03→20/03."""
    pedidos = []

    def http(metodo, url, cab, corpo):
        q = dict(p.split("=") for p in url.split("?")[1].split("&"))
        pedidos.append(q)
        if q["destination"] != "ADZ":
            return http_falso({"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800})(metodo, url, cab, corpo)
        if q["departure_at"] != "2027-03":
            return {"success": True, "data": []}
        return {"success": True, "data": [
            {"origin_airport": "GRU", "destination_airport": "ADZ", "price": 2500, "airline": "AV",
             "transfers": 1, "return_transfers": 1,
             "departure_at": "2027-03-10T06:00:00-03:00", "return_at": "2027-03-20T10:00:00-05:00"},
            {"origin_airport": "GRU", "destination_airport": "ADZ", "price": 1000, "airline": "AV",
             "transfers": 1, "return_transfers": 1,  # longe demais das datas: ignorada
             "departure_at": "2027-03-01T06:00:00-03:00", "return_at": "2027-03-05T10:00:00-05:00"},
        ]}

    r = executar(config=CENARIO, pasta_estado=tmp_path,
                 env={"TRAVELPAYOUTS_TOKEN": "t"}, http=http, agora=AGORA, enviar=lambda *a, **k: ([], []))
    adz = [o for o in estado.ler(tmp_path, estado.OBS) if o["consulta_id"] == "mar27_adz"]
    assert len(adz) == 1 and adz[0]["preco_total_brl"] == "5000.0" and adz[0]["datas"] == "proximas"
    assert adz[0]["ida"] == "2027-03-10" and adz[0]["escalas"] == "2"
    assert "✈️ San Andrés 🏆\n💰 R$ 5.000" in r["resumo"]  # primeiro preço visto
    assert "qua, 10/03/2027 → sáb, 20/03/2027 · com conexão" in r["resumo"]
    assert "datas próximas às que você pediu" in r["resumo"]
    assert sum(1 for q in pedidos if q["departure_at"] == "2027-03") == 1  # só para a rota sem preço


def test_links_de_oferta_preenchidos():
    c = cot(3700)
    assert notificar.link_aviasales("GRU", "SCL", "2027-03-11", "2027-03-18", 2) == \
        "https://www.aviasales.com/search/GRU1103SCL18032"
    g = notificar.link_google_voos("GRU", "SCL", "2027-03-11", "2027-03-18", 2)
    assert "2027-03-11" in g and "2+adults" in g and "curr=BRL" in g
    assert [r for r, _ in notificar.botoes_oferta(c)] == ["🔎 Ver oferta em reais (Kayak)", "🌐 Conferir no Google Voos"]
    # Botões sempre em reais: Kayak Brasil e Google Voos com curr=BRL (a Aviasales abre em dólar)
    kayak, google = [u for _, u in notificar.botoes_oferta(c)]
    assert kayak == "https://www.kayak.com.br/flights/GRU-SCL/2027-03-11/2027-03-18/2adults"
    assert "curr=BRL" in google and "hl=pt-BR" in google
    assert notificar.link_kayak("GRU", "BUE", "2027-03-11", "", 1) == "https://www.kayak.com.br/flights/GRU-BUE/2027-03-11/1adults"
    assert notificar.botoes_oferta(cot(3700, SIMULADO)) == []  # preço inventado não ganha link


def test_alerta_traz_botoes_e_aviso_de_cache(tmp_path):
    enviados = []

    def enviar(assunto, texto, env, botoes=None, html=None):
        enviados.append((texto, botoes))
        return ["telegram"], []

    env = {"TRAVELPAYOUTS_TOKEN": "t"}
    base = {"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800, "ADZ": 2100}
    executar(config=CENARIO, pasta_estado=tmp_path, env=env,
             http=http_falso(base), agora=AGORA, enviar=enviar)
    executar(config=CENARIO, pasta_estado=tmp_path, env=env,
             http=http_falso(dict(base, SCL=900)), agora=AGORA + timedelta(hours=3), enviar=enviar,
             resumo=True)
    texto, botoes = enviados[0]
    assert botoes[0][0] == "🔎 Ver oferta em reais (Kayak)" and "kayak.com.br/flights/GRU-" in botoes[0][1] and botoes[0][1].endswith("2adults")
    assert "pode estar diferente" in texto
    texto_res, botoes_res = enviados[1]
    assert len(botoes_res) == 5 and botoes_res[0][0] == "🔎 Santiago · R$ 1.800"  # do mais barato ao mais caro


def test_telegram_manda_botoes(monkeypatch):
    import urllib.parse
    import urllib.request
    capturado = {}

    class Resp:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"ok": true}'

    def falso(req, timeout):
        capturado.update(urllib.parse.parse_qs(req.data.decode()))
        return Resp()

    monkeypatch.setattr(urllib.request, "urlopen", falso)
    notificar.enviar_telegram("Oi\nVer oferta: https://x", "tok", "1", [("Ver oferta", "https://x")])
    teclado = json.loads(capturado["reply_markup"][0])
    assert teclado["inline_keyboard"][0][0] == {"text": "Ver oferta", "url": "https://x"}
    assert capturado["text"] == ["Oi"]  # o link vira botão, não fica repetido no texto


def test_alerta_formatado_para_celular():
    a = av(3000, hist(4000))
    h = notificar.html_alerta(a)
    assert "<b>SCL</b>" in h and "<b>R$ 3.000</b> ida e volta" in h
    assert "<b>Por que avisei</b>" in h and "• Menor preço já visto" in h
    t = notificar.texto_alerta(a)
    assert "<b>" not in t and "SCL" in t and "https://www.kayak.com.br" in t


def test_texto_do_destino_nao_quebra_o_html():
    a = av(3000, hist(4000))
    a.descricao = "São Paulo (GRU) → A<B & C (SCL)"
    h = notificar.html_alerta(a)
    assert "A&lt;B &amp; C" in h and "A<B" not in h


def test_dia_da_semana_e_companhia():
    assert notificar.dia_br("2027-03-11") == "qui, 11/03/2027"
    assert notificar.nome_companhia("LA") == "LATAM" and notificar.nome_companhia("ZZ") == "ZZ"


def test_telegram_formatado_usa_html(monkeypatch):
    import urllib.parse
    import urllib.request
    capturado = {}

    class Resp:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"ok": true}'

    def falso(req, timeout):
        capturado.update(urllib.parse.parse_qs(req.data.decode()))
        return Resp()

    monkeypatch.setattr(urllib.request, "urlopen", falso)
    notificar.enviar_telegram("Oi", "tok", "1", None, html="<b>Oi</b>")
    assert capturado["parse_mode"] == ["HTML"] and capturado["text"] == ["<b>Oi</b>"]


def test_email_ganha_versao_formatada_com_botoes():
    h = notificar.html_email("<b>Oi</b>\nlinha", [("🔎 Ver oferta", "https://x?a=1&b=2")])
    assert "<b>Oi</b><br>" in h and 'href="https://x?a=1&amp;b=2"' in h


def test_so_uma_consulta_pedido_do_app(tmp_path):
    """O app salva uma pesquisa nova e pede o preço só dela, sem refazer todas."""
    env = {"TRAVELPAYOUTS_TOKEN": "t"}
    base = {"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800, "ADZ": 2100}
    r = executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                 http=http_falso(base), agora=AGORA, enviar=lambda *a, **k: ([], []),
                 so_consulta="mar27_scl")
    assert r["execucao"]["consultas"] == 1 and r["execucao"]["buscas"] == 8
    assert {o["consulta_id"] for o in estado.ler(tmp_path, estado.OBS)} == {"mar27_scl"}
    with pytest.raises(SystemExit):
        executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                 http=http_falso(base), agora=AGORA, so_consulta="nao_existe")


def test_datas_que_ja_passaram_nao_sao_pesquisadas(tmp_path):
    """Depois da viagem, o monitor para de pesquisar datas no passado e avisa no resumo."""
    env = {"TRAVELPAYOUTS_TOKEN": "t"}
    base = {"BUE": 1000, "SCL": 1100, "PUJ": 2000, "CTG": 1800, "ADZ": 2100}
    nada = lambda *a, **k: ([], [])  # noqa: E731
    # 12/03/2027 às 9 h em Brasília: a ida de 11/03 já passou, a de 12/03 ainda vale
    urls = []
    r = executar(config=CENARIO, pasta_estado=tmp_path, env=env,
                 http=http_falso(base, contador=urls), agora=datetime(2027, 3, 12, 12, 0, tzinfo=timezone.utc),
                 enviar=nada)
    assert r["execucao"]["buscas"] == 20  # 5 destinos x 1 ida x 4 voltas
    assert not any("2027-03-11" in u for u in urls)
    # Em abril a viagem inteira passou: nenhuma busca, e o resumo explica o que fazer
    r = executar(config=CENARIO, pasta_estado=tmp_path / "abr", env=env,
                 http=http_falso(base), agora=datetime(2027, 4, 1, 12, 0, tzinfo=timezone.utc),
                 enviar=nada, resumo=True)
    assert r["execucao"]["buscas"] == 0 and not r["falhou_tudo"]
    assert "Datas já passaram" in r["resumo"] and "Santiago" in r["resumo"]


def test_consulta_do_app_so_aceita_id_simples(tmp_path):
    from flight_intelligence.monitor.executar import main
    with pytest.raises(SystemExit):
        main(["--estado", str(tmp_path), "--simular", "--consulta", "x; rm -rf /"])


# --- revisão de 05/12/2026 ---------------------------------------------------

def test_resumo_do_dia_sai_mesmo_com_execucao_atrasada(tmp_path):
    from flight_intelligence.monitor import executar as ex
    # 11:17 UTC (8:17 em Brasília): ainda não é hora
    assert not ex.resumo_do_dia_pendente(tmp_path, datetime(2026, 12, 5, 11, 17, tzinfo=timezone.utc))
    # O GitHub atrasou a execução das 12:17 para 13:23: o resumo sai mesmo assim
    atrasada = datetime(2026, 12, 5, 13, 23, tzinfo=timezone.utc)
    assert ex.resumo_do_dia_pendente(tmp_path, atrasada)
    ex.marcar_resumo_do_dia(tmp_path, atrasada)
    # Depois de enviado, não repete no mesmo dia
    assert not ex.resumo_do_dia_pendente(tmp_path, datetime(2026, 12, 5, 16, 0, tzinfo=timezone.utc))
    # 01:00 UTC do dia 6 ainda é noite do dia 5 em Brasília: não manda de novo
    assert not ex.resumo_do_dia_pendente(tmp_path, datetime(2026, 12, 6, 1, 0, tzinfo=timezone.utc))
    # No dia seguinte, a partir das 12 UTC, manda o novo
    assert ex.resumo_do_dia_pendente(tmp_path, datetime(2026, 12, 6, 12, 30, tzinfo=timezone.utc))


def test_resumo_diario_pelo_comando_marca_o_dia(tmp_path, monkeypatch):
    from flight_intelligence.monitor import executar as ex
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "x")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "1")
    enviados = []
    monkeypatch.setattr(notificar, "enviar_telegram", lambda *a: enviados.append(a))
    monkeypatch.setattr(ex, "resumo_do_dia_pendente", lambda *a: True)
    assert ex.main(["--estado", str(tmp_path), "--simular", "--resumo-diario", "--config", str(CENARIO)]) == 0
    assert enviados and (tmp_path / ex.ARQ_RESUMO_DIARIO).exists()


def test_cabecalho_antigo_ganha_coluna_nova(tmp_path):
    velho = estado.CAMPOS_OBS[:-1]  # arquivo criado antes da coluna "datas"
    linha_velha = ["2026-12-04T19:00:00+00:00", "x", "travelpayouts", "cache", "GRU", "SCL", "2027-03-11",
                   "2027-03-18", "2", "4000.0", "2000.0", "H2", "0", "BRL", "2000.0", ""]
    linha_nova = linha_velha + ["proximas"]
    arq = tmp_path / estado.OBS
    arq.write_text(",".join(velho) + "\n" + ",".join(linha_velha) + "\n" + ",".join(linha_nova) + "\n", encoding="utf-8")
    estado.acrescentar(tmp_path, estado.OBS, estado.CAMPOS_OBS, [dict(zip(estado.CAMPOS_OBS, linha_nova))])
    linhas = estado.ler(tmp_path, estado.OBS)
    assert [l["datas"] for l in linhas] == ["", "proximas", "proximas"]
    assert all(None not in l for l in linhas)
