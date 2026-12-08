"""Uma execução do monitor: pesquisa, guarda o histórico e dispara alertas.

Uso (na raiz do repositório):
    python -m flight_intelligence.monitor.executar --estado dados-monitor
    python -m flight_intelligence.monitor.executar --estado /tmp/teste --simular --resumo

Chaves lidas do ambiente (no GitHub ficam em Settings > Secrets):
    TRAVELPAYOUTS_TOKEN   fonte principal, gratuita (preço em cache)
    DUFFEL_TOKEN          opcional e PAGO: confirma ao vivo só os alertas
    TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
    SMTP_USUARIO, SMTP_SENHA, EMAIL_ALERTAS_PARA
"""
from __future__ import annotations

import argparse
import dataclasses
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from html import escape
from pathlib import Path

from .. import notificar
from ..fontes import cambio, duffel, simulada, travelpayouts
from ..fontes.modelo import Cotacao, Http, http_json
from . import estado
from .consultas import Consulta, carregar_consultas
from .regras import Alerta, Parametros, avaliar, brl

RAIZ = Path(__file__).resolve().parents[3]


def _buscar_combinacao(c: Consulta, ida: str, volta: str, *, modo: str, env: dict,
                       agora: str, http: Http) -> list[Cotacao]:
    def uma(so_diretos: bool) -> list[Cotacao]:
        if modo == "simulado":
            return simulada.buscar(consulta_id=c.consulta_id, origem=c.origem, destino=c.destino,
                                   ida=ida, volta=volta, adultos=c.adultos, coletado_em=agora,
                                   semente=agora[:13])
        return travelpayouts.buscar(env["TRAVELPAYOUTS_TOKEN"], consulta_id=c.consulta_id,
                                    origem=c.origem, destino=c.destino, ida=ida, volta=volta,
                                    adultos=c.adultos, so_diretos=so_diretos, coletado_em=agora,
                                    http=http)

    if c.diretos == "sim":
        return uma(True)
    if c.diretos == "nao":
        return uma(False)
    return uma(True) or uma(False)  # preferir: direto primeiro, conexão se não houver


def _confirmar_duffel(alerta: Alerta, c: Consulta, env: dict, agora: str, hoje: date,
                      http: Http, taxas: dict) -> int:
    """Consulta o preço ao vivo na Duffel. Devolve quantas buscas pagas fez."""
    k = alerta.cotacao
    if not taxas:
        for moeda in ("USD", "EUR"):
            try:
                v = cambio.ptax_venda(moeda, hoje, http)
                if v:
                    taxas[moeda] = v
            except Exception:
                pass
    try:
        ofertas = duffel.buscar(env["DUFFEL_TOKEN"], consulta_id=c.consulta_id, origem=k.origem,
                                destino=k.destino, ida=k.ida, volta=k.volta, adultos=c.adultos,
                                so_diretos=(k.escalas == 0), coletado_em=agora, cambio=taxas,
                                http=http)
    except Exception as e:
        alerta.confirmacao_nota = f"Não consegui confirmar na Duffel ({type(e).__name__})."
        return 1
    if ofertas:
        alerta.confirmacao = min(ofertas, key=lambda o: o.preco_total_brl)
    else:
        alerta.confirmacao_nota = "A Duffel não achou essa combinação ao vivo agora."
    return 1


_nome_curto = notificar.nome_curto


def hoje_brasilia(agora: datetime) -> str:
    """Data de hoje no horário de Brasília (UTC-3, sem horário de verão desde 2019)."""
    return (agora - timedelta(hours=3)).date().isoformat()


def so_datas_futuras(c: Consulta, hoje: str) -> Consulta | None:
    """Tira as idas que já passaram. Devolve None se a viagem inteira já passou.

    Sem isso, depois da viagem o monitor seguiria pesquisando datas no passado a cada 3 h,
    gastando consultas e mostrando "sem preço" para sempre.
    """
    idas = [i for i in c.idas if i >= hoje]
    if idas == c.idas:
        return c if c.combinacoes() else None
    nova = dataclasses.replace(c, idas=idas)
    return nova if idas and nova.combinacoes() else None


def descrever_erro(e: Exception) -> str:
    texto = str(e).strip()
    return f"{type(e).__name__}: {texto[:180]}" if texto else type(e).__name__


DICAS_ERRO = {
    "HTTP 401": "a chave TRAVELPAYOUTS_TOKEN foi recusada: confira se copiou o token inteiro, "
                "sem espaços, e se a Data API está liberada na sua conta",
    "HTTP 403": "o Travelpayouts bloqueou o acesso: a Data API pode ainda não estar liberada na conta",
    "HTTP 429": "muitas consultas seguidas: o limite do Travelpayouts foi atingido",
}


def resumir_erros(erros: list[str]) -> str:
    """Agrupa erros repetidos: "40x HTTP 401 ..." em vez de 40 linhas."""
    from collections import Counter
    motivos = Counter(e.split(": ", 1)[1] if ": " in e else e for e in erros)
    partes = []
    for motivo, n in motivos.most_common(3):
        dica = next((d for k, d in DICAS_ERRO.items() if k in motivo), "")
        partes.append(f"{n}x {motivo}" + (f" → provável causa: {dica}" if dica else ""))
    return "; ".join(partes)


def html_resumo(melhores: dict[str, Cotacao], consultas: dict[str, Consulta],
                historico: list[dict], erros: list[str], agora: datetime | None = None,
                passadas: list[Consulta] | None = None) -> str:
    """Resumo do dia para o Telegram: um bloco por destino, do mais barato ao mais caro."""
    e = escape
    agora = agora or datetime.now(timezone.utc)
    hoje_br = (agora - timedelta(hours=3)).date().isoformat()  # horário de Brasília
    simulado = any(m.tipo_dado == "simulado" for m in melhores.values())
    linhas = []
    if simulado:
        linhas += ["🧪 <b>TESTE: preços SIMULADOS, não são reais</b>", ""]
    linhas += ["☀️ <b>Rota Certa · resumo do dia</b>",
               f"<i>{notificar.dia_br(hoje_br)} · {len(melhores)} de {len(consultas)} "
               f"destinos com preço</i>"]

    com_preco = sorted((cid for cid in consultas if cid in melhores),
                       key=lambda cid: melhores[cid].preco_total_brl)
    for cid in com_preco:
        c, m = consultas[cid], melhores[cid]
        precos = [float(h["preco_total_brl"]) for h in historico
                  if h["consulta_id"] == cid and h["tipo_dado"] == m.tipo_dado and h["fonte"] != "duffel"]
        menor = min(precos) if precos else None
        selo = " 🏆" if menor is not None and m.preco_total_brl <= menor else ""
        voo = "direto" if m.escalas == 0 else "com conexão"
        if m.companhia:
            voo += f" · {e(notificar.nome_companhia(m.companhia))}"
        linhas += ["",
                   f"✈️ <b>{e(notificar.nome_curto(c.descricao))}</b>{selo}",
                   f"💰 <b>{brl(m.preco_total_brl)}</b>  ({brl(m.preco_por_adulto_brl)} por pessoa)",
                   f"🗓 {notificar.dia_br(m.ida)} → {notificar.dia_br(m.volta) if m.volta else 'só ida'} · {voo}"]
        if m.datas == "proximas":
            linhas.append("      <i>datas próximas às que você pediu</i>")
        if menor is not None and m.preco_total_brl > menor:
            linhas.append(f"📊 Menor já visto: {brl(menor)}")
        elif menor is not None:
            linhas.append("📊 É o menor preço já visto")

    sem_preco = [notificar.nome_curto(consultas[cid].descricao) for cid in consultas if cid not in melhores]
    if sem_preco:
        linhas += ["", f"🔍 <b>Sem preço agora:</b> {e(', '.join(sem_preco))}",
                   "<i>Rotas pouco pesquisadas; sigo tentando a cada 3 h.</i>"]
    if passadas:
        nomes = ", ".join(notificar.nome_curto(c.descricao) for c in passadas)
        linhas += ["", f"🗓 <b>Datas já passaram:</b> {e(nomes)}",
                   "<i>Parei de pesquisar essas. No app, toque na pesquisa para mudar as datas ou excluir.</i>"]
    if erros:
        linhas += ["", f"⚠️ {len(erros)} falha(s) nesta execução: {e(resumir_erros(erros))}"]
    if com_preco and not simulado:
        linhas += ["", "———", "<i>ℹ️ Preços vistos nas últimas 48 h: na hora da compra podem estar "
                              "diferentes. Toque num botão abaixo para conferir. "
                              "A compra é sempre feita por você.</i>"]
    return "\n".join(linhas)


def texto_resumo(melhores: dict[str, Cotacao], consultas: dict[str, Consulta],
                 historico: list[dict], erros: list[str], agora: datetime | None = None,
                 passadas: list[Consulta] | None = None) -> str:
    """O mesmo resumo em texto puro (registro do GitHub e e-mail)."""
    return notificar.para_texto(html_resumo(melhores, consultas, historico, erros, agora, passadas))


def executar(*, config: Path, pasta_estado: Path, simular: bool = False, resumo: bool = False,
             env: dict | None = None, http: Http = http_json, agora: datetime | None = None,
             max_duffel: int = 3, enviar=notificar.enviar, so_consulta: str | None = None) -> dict:
    """`so_consulta`: pesquisa só essa consulta (usado pelo app logo depois de salvar uma
    pesquisa nova, para o preço aparecer em cerca de 1 minuto)."""
    env = dict(os.environ) if env is None else env
    agora = agora or datetime.now(timezone.utc)
    agora_iso = agora.replace(microsecond=0).isoformat()
    modo = "simulado" if simular else "real"
    if modo == "real" and not env.get("TRAVELPAYOUTS_TOKEN"):
        raise SystemExit("Faltou a chave TRAVELPAYOUTS_TOKEN. Use --simular para testar sem chave.")

    consultas = {c.consulta_id: c for c in carregar_consultas(config)}
    if so_consulta:
        if so_consulta not in consultas:
            raise SystemExit(f"Pesquisa {so_consulta} não encontrada (ou pausada) em {config}.")
        consultas = {so_consulta: consultas[so_consulta]}
    # Só datas de hoje em diante. Viagens que já passaram inteiras saem da pesquisa
    # e aparecem no resumo, para você mudar as datas ou excluir pelo app.
    hoje = hoje_brasilia(agora)
    passadas = [c for c in consultas.values() if so_datas_futuras(c, hoje) is None]
    consultas = {cid: f for cid, c in consultas.items() if (f := so_datas_futuras(c, hoje)) is not None}
    historico = estado.ler(pasta_estado, estado.OBS)
    enviados_antes = estado.ler(pasta_estado, estado.ALERTAS)

    novas: list[Cotacao] = []
    erros: list[str] = []
    buscas = 0
    for c in consultas.values():
        for ida, volta in c.combinacoes():
            buscas += 1
            try:
                achadas = _buscar_combinacao(c, ida, volta, modo=modo, env=env, agora=agora_iso, http=http)
            except Exception as e:
                erros.append(f"{c.consulta_id} {ida}/{volta}: {descrever_erro(e)}")
                continue
            if achadas:  # guardamos só o melhor preço de cada combinação de datas
                novas.append(min(achadas, key=lambda x: x.preco_total_brl))

    # Plano B: rota sem nenhum preço nas datas exatas (comum em rotas pouco
    # pesquisadas, como GRU→San Andrés). Pedimos o mês todo e aceitamos datas
    # próximas, marcando isso no alerta e no resumo.
    if modo == "real":
        com_preco = {q.consulta_id for q in novas}
        com_erro = {e.split(" ", 1)[0] for e in erros}  # se a API falhou, o plano B também falharia
        for c in consultas.values():
            if c.consulta_id in com_preco or c.consulta_id in com_erro:
                continue
            buscas += 1
            try:
                achadas = travelpayouts.buscar_mes(
                    env["TRAVELPAYOUTS_TOKEN"], consulta_id=c.consulta_id, origem=c.origem,
                    destino=c.destino, idas=c.idas, voltas=c.voltas, adultos=c.adultos,
                    coletado_em=agora_iso, http=http)
            except Exception as e:
                erros.append(f"{c.consulta_id} mês todo: {descrever_erro(e)}")
                continue
            if c.diretos == "sim":
                achadas = [a for a in achadas if a.escalas == 0]
            achadas = [a for a in achadas if a.ida >= hoje]  # "datas próximas" nunca no passado
            if achadas:
                novas.append(min(achadas, key=lambda x: x.preco_total_brl))

    melhores: dict[str, Cotacao] = {}
    for q in novas:
        if q.consulta_id not in melhores or q.preco_total_brl < melhores[q.consulta_id].preco_total_brl:
            melhores[q.consulta_id] = q

    alertas: list[Alerta] = []
    for cid, m in melhores.items():
        c = consultas[cid]
        a = avaliar(consulta_id=cid, descricao=c.descricao, melhor=m, preco_alvo=c.preco_alvo_brl,
                    historico=historico, alertas_enviados=enviados_antes, agora=agora,
                    p=Parametros())
        if a:
            alertas.append(a)

    buscas_duffel, taxas = 0, {}
    if env.get("DUFFEL_TOKEN") and modo == "real":
        for a in sorted(alertas, key=lambda x: x.cotacao.preco_total_brl)[:max_duffel]:
            buscas_duffel += _confirmar_duffel(a, consultas[a.consulta_id], env, agora_iso,
                                               agora.date(), http, taxas)
            if a.confirmacao:
                novas.append(a.confirmacao)

    linhas_alertas = []
    for a in alertas:
        canais, falhas = enviar(f"Rota Certa: {_nome_curto(a.descricao)} por {brl(a.cotacao.preco_total_brl)}",
                                notificar.texto_alerta(a), env, notificar.botoes_oferta(a.cotacao),
                                html=notificar.html_alerta(a))
        erros.extend(falhas)
        linhas_alertas.append({"enviado_em": agora_iso, "consulta_id": a.consulta_id,
                               "tipo_dado": a.cotacao.tipo_dado,
                               "preco_total_brl": a.cotacao.preco_total_brl,
                               "motivos": " | ".join(a.motivos), "canais": "|".join(canais) or "nenhum"})

    resumo_enviado = False
    canais_ok: list[str] = [c for linha in linhas_alertas for c in linha["canais"].split("|") if c != "nenhum"]
    hist_total = historico + [estado.cotacao_para_linha(n) for n in novas]
    texto_res = texto_resumo(melhores, consultas, hist_total, erros, agora, passadas)
    if resumo:
        botoes = [(f"🔎 {_nome_curto(consultas[cid].descricao)} · {brl(m.preco_total_brl)}", url)
                  for cid, m in sorted(melhores.items(), key=lambda x: x[1].preco_total_brl)
                  for rotulo, url in notificar.botoes_oferta(m)[:1]]
        texto_email = texto_res + ("\n\n" if botoes else "") + "\n".join(f"{r}: {u}" for r, u in botoes)
        enviados, falhas = enviar("Rota Certa: resumo do dia", texto_email, env, botoes,
                                  html=html_resumo(melhores, consultas, hist_total, erros, agora, passadas))
        canais_ok.extend(enviados)
        erros.extend(falhas)
        resumo_enviado = bool(enviados)

    estado.acrescentar(pasta_estado, estado.OBS, estado.CAMPOS_OBS, [estado.cotacao_para_linha(n) for n in novas])
    estado.acrescentar(pasta_estado, estado.ALERTAS, estado.CAMPOS_ALERTAS, linhas_alertas)
    execucao = {"inicio": agora_iso, "modo": modo, "consultas": len(consultas), "buscas": buscas,
                "cotacoes": len(novas), "erros": len(erros), "buscas_duffel": buscas_duffel,
                "custo_duffel_usd": round(buscas_duffel * duffel.CUSTO_POR_BUSCA_USD, 3),
                "alertas": len(alertas)}
    estado.acrescentar(pasta_estado, estado.EXECUCOES, estado.CAMPOS_EXEC, [execucao])
    return {"execucao": execucao, "alertas": alertas, "erros": erros, "resumo": texto_res,
            "canais_configurados": notificar.canais_configurados(env), "canais_ok": sorted(set(canais_ok)),
            "pediu_envio": resumo or bool(alertas), "resumo_enviado": resumo_enviado,
            "falhou_tudo": buscas > 0 and not melhores and len(erros) == buscas}


ARQ_RESUMO_DIARIO = "resumo_diario.txt"  # guarda a data (Brasília) do último resumo do dia entregue


def resumo_do_dia_pendente(pasta: Path, agora: datetime, hora_utc: int = 12) -> bool:
    """O resumo do dia sai na PRIMEIRA execução a partir da hora marcada (padrão 12 UTC = 9 h
    em Brasília) que ainda não tenha enviado o de hoje.

    Antes, o resumo só saía se a execução começasse exatamente na hora 12 UTC. Mas o GitHub
    costuma atrasar as execuções agendadas em até 1 h ou mais (ex.: a das 12:17 começou às 13:23
    em 05/12/2026) e, nesses dias, o resumo simplesmente não era enviado.
    """
    hoje = hoje_brasilia(agora)
    if agora.hour < hora_utc:
        return False  # ainda não chegou a hora (de 12 a 23 UTC ainda é o mesmo dia em Brasília)
    caminho = Path(pasta) / ARQ_RESUMO_DIARIO
    ultimo = caminho.read_text(encoding="utf-8").strip() if caminho.exists() else ""
    return ultimo != hoje


def marcar_resumo_do_dia(pasta: Path, agora: datetime) -> None:
    caminho = Path(pasta) / ARQ_RESUMO_DIARIO
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_text(hoje_brasilia(agora) + "\n", encoding="utf-8")


def _escrever_resumo_github(res: dict) -> None:
    destino = os.environ.get("GITHUB_STEP_SUMMARY")
    partes = ["## Monitor de voos", "```", res["resumo"], "```", "### Envio"]
    if not res["canais_configurados"]:
        partes.append("- ⚠️ Nenhum canal configurado: faltam os Secrets TELEGRAM_BOT_TOKEN e "
                      "TELEGRAM_CHAT_ID (ou os de e-mail). Confira se os nomes estão exatamente assim.")
    elif not res["pediu_envio"]:
        partes.append(f"- Nada para enviar nesta execução (canais prontos: {', '.join(res['canais_configurados'])}).")
    for canal in res["canais_configurados"]:
        if canal in res["canais_ok"]:
            partes.append(f"- ✅ {canal}: enviado")
    for a in res["alertas"]:
        partes += ["### Alerta", "```", notificar.texto_alerta(a), "```"]
    if res["erros"]:
        partes += ["### Erros", *[f"- {e}" for e in res["erros"]]]
    texto = "\n".join(partes)
    print(texto)
    if destino:
        with open(destino, "a", encoding="utf-8") as f:
            f.write(texto + "\n")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Monitor de preços do Flight Intelligence")
    ap.add_argument("--config", default=str(RAIZ / "config" / "consultas.csv"))
    ap.add_argument("--estado", required=True, help="pasta onde fica o histórico do monitor")
    ap.add_argument("--simular", action="store_true", help="usa preços inventados (marcados como simulado)")
    ap.add_argument("--resumo", action="store_true", help="envia também um resumo de todos os preços")
    ap.add_argument("--resumo-diario", action="store_true",
                    help="execução agendada: envia o resumo do dia se ainda não saiu hoje (a partir de RESUMO_HORA_UTC)")
    ap.add_argument("--consulta", default="", help="pesquisa só esta consulta_id (pedido do app)")
    ap.add_argument("--max-duffel", type=int, default=int(os.environ.get("DUFFEL_MAX_BUSCAS", "3")))
    a = ap.parse_args(argv)
    so = a.consulta.strip()
    if so and not re.fullmatch(r"[a-z0-9_]{1,60}", so):
        ap.error("--consulta: use só letras minúsculas, números e _ (o formato que o app gera)")
    agora = datetime.now(timezone.utc)
    hora = int(os.environ.get("RESUMO_HORA_UTC") or "12")
    do_dia = a.resumo_diario and resumo_do_dia_pendente(Path(a.estado), agora, hora)
    res = executar(config=Path(a.config), pasta_estado=Path(a.estado), simular=a.simular,
                   resumo=a.resumo or do_dia, max_duffel=a.max_duffel, so_consulta=so or None,
                   agora=agora)
    if do_dia and res["resumo_enviado"]:
        marcar_resumo_do_dia(Path(a.estado), agora)
    _escrever_resumo_github(res)
    if res["falhou_tudo"]:
        return 1
    # Num teste manual com resumo, falhar em voz alta se nada chegou ao celular.
    if a.resumo and not res["canais_ok"]:
        print("ERRO: o resumo não foi entregue em nenhum canal. Veja a seção Envio/Erros acima.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
