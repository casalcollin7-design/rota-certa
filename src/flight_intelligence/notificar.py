"""Envio dos alertas: Telegram, e-mail e o resumo da execução no GitHub.

Cada canal só é usado se as chaves dele estiverem cadastradas (GitHub Secrets).
Sem nenhuma chave, os alertas aparecem só no resumo da execução no GitHub.
"""
from __future__ import annotations

import json
import os
import re
import smtplib
import ssl
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from email.message import EmailMessage
from html import escape, unescape

from .fontes.modelo import SIMULADO
from .monitor.regras import Alerta, brl


def _data_br(iso: str) -> str:
    a, m, d = iso[:10].split("-")
    return f"{d}/{m}"


DIAS_SEMANA = ("seg", "ter", "qua", "qui", "sex", "sáb", "dom")


def dia_br(iso: str) -> str:
    """"2027-03-11" vira "qui, 11/03/2027": o dia da semana ajuda a planejar a viagem e o
    ano evita confundir com o mesmo dia de outro ano."""
    d = date.fromisoformat(iso[:10])
    return f"{DIAS_SEMANA[d.weekday()]}, {d:%d/%m/%Y}"


# Códigos das companhias mais comuns nessas rotas. Código desconhecido aparece como veio.
COMPANHIAS = {
    "LA": "LATAM", "JJ": "LATAM", "G3": "GOL", "AD": "Azul", "AR": "Aerolíneas Argentinas",
    "JA": "JetSMART", "H2": "Sky Airline", "AV": "Avianca", "CM": "Copa Airlines",
    "AA": "American Airlines", "UA": "United", "DL": "Delta", "AM": "Aeroméxico",
    "TP": "TAP", "IB": "Iberia", "UX": "Air Europa", "AF": "Air France", "KL": "KLM",
    "DM": "Arajet", "P5": "Wingo", "FO": "Flybondi", "4M": "LATAM Argentina",
}


def nome_companhia(codigo: str) -> str:
    codigo = (codigo or "").strip()
    return COMPANHIAS.get(codigo.upper(), codigo)


def nome_curto(descricao: str) -> str:
    """"São Paulo (GRU) → Santiago (SCL)" vira "Santiago"."""
    destino = descricao.split("→")[-1].strip()
    return destino.split(" (")[0]


def para_texto(html: str) -> str:
    """Tira as marcas de formatação do Telegram (<b>, <i>) para e-mail e registro."""
    return unescape(re.sub(r"<[^>]+>", "", html))


AVISO_CACHE = ("Preço guardado de pesquisas recentes: na hora da compra pode estar diferente. "
               "A compra é sempre feita por você.")
AVISO_CONFERIR = "Confira bagagem e regras da tarifa no site. A compra é sempre feita por você."


def _maiuscula(frase: str) -> str:
    return frase[:1].upper() + frase[1:]


def link_aviasales(origem: str, destino: str, ida: str, volta: str, adultos: int) -> str:
    """Página de busca da Aviasales já preenchida. Formato: GRU1103SCL18032
    (origem, dia e mês da ida, destino, dia e mês da volta, adultos). Só ida: sem a volta."""
    ddmm = lambda d: d[8:10] + d[5:7] if d else ""  # noqa: E731
    return f"https://www.aviasales.com/search/{origem}{ddmm(ida)}{destino}{ddmm(volta)}{adultos}"


def link_kayak(origem: str, destino: str, ida: str, volta: str, adultos: int) -> str:
    """Kayak Brasil, em reais e em português, com rota, datas e pessoas preenchidas.
    A Aviasales abre em dólar para quem está no Brasil (a moeda não pode ser fixada pelo link)."""
    datas = f"{ida}/{volta}" if volta else ida
    return f"https://www.kayak.com.br/flights/{origem}-{destino}/{datas}/{max(1, adultos)}adults"


def link_google_voos(origem: str, destino: str, ida: str, volta: str, adultos: int) -> str:
    quando = f"on {ida} through {volta}" if volta else f"on {ida} one way"
    q = f"Flights from {origem} to {destino} {quando} for {adultos} adults"
    return ("https://www.google.com/travel/flights?"
            + urllib.parse.urlencode({"q": q, "hl": "pt-BR", "curr": "BRL"}))


def botoes_oferta(c, rotulo: str = "Ver oferta") -> list[tuple[str, str]]:
    """Botões (texto, link) para conferir e comprar, sempre em reais. Nunca compram nada sozinhos."""
    if c.tipo_dado == SIMULADO:
        return []
    args = (c.origem, c.destino, c.ida, c.volta, c.adultos)
    return [(f"🔎 {rotulo} em reais (Kayak)", link_kayak(*args)), ("🌐 Conferir no Google Voos", link_google_voos(*args))]


def _titulo_alerta(a: Alerta) -> str:
    """Uma frase curta que diz, de cara, por que vale olhar."""
    m = " ".join(a.motivos)
    if "alvo" in m:
        return "🎯 abaixo do seu alvo"
    if "menor preço" in m:
        return "🏆 menor preço já visto"
    if "caiu" in m:
        queda = re.search(r"caiu (\d+%)", m)
        return f"📉 preço caiu {queda.group(1)}" if queda else "📉 preço caiu"
    return "preço em destaque"


def html_alerta(a: Alerta) -> str:
    """Alerta pronto para o Telegram (formato HTML simples: <b> negrito, <i> itálico).

    Organização pensada para ler no celular: o que é, quanto custa, quando,
    como é o voo e por que avisamos. Os links viram botões abaixo da mensagem.
    """
    c, e = a.cotacao, escape
    linhas: list[str] = []
    if c.tipo_dado == SIMULADO:
        linhas += ["🧪 <b>TESTE: preço SIMULADO, não é real</b>", ""]
    linhas += [
        f"✈️ <b>{e(nome_curto(a.descricao))}</b> · {_titulo_alerta(a)}",
        f"<i>{e(a.descricao)}</i>",
        "",
        f"💰 <b>{brl(c.preco_total_brl)}</b> {'ida e volta' if c.volta else 'só ida'}",
        f"      {brl(c.preco_por_adulto_brl)} por pessoa · {c.adultos} "
        f"{'adulto' if c.adultos == 1 else 'adultos'}",
        "",
        f"🗓 <b>Ida</b> {dia_br(c.ida)}   <b>Volta</b> {dia_br(c.volta)}" if c.volta
        else f"🗓 <b>Ida</b> {dia_br(c.ida)}   <i>só ida</i>",
    ]
    if c.datas == "proximas":
        linhas.append("      <i>datas próximas às que você pediu</i>")
    voo = "Voo direto" if c.escalas == 0 else (
        "Com 1 conexão" if c.escalas == 1 else f"Com conexão ({c.escalas} no total{', ida e volta' if c.volta else ''})")
    linhas.append(f"🛫 {voo}" + (f" · {e(nome_companhia(c.companhia))}" if c.companhia else ""))
    linhas += ["", "<b>Por que avisei</b>", *[f"• {e(_maiuscula(m))}" for m in a.motivos]]
    if a.confirmacao:
        k = a.confirmacao
        linhas += ["", f"✅ Confirmado ao vivo (Duffel): <b>{brl(k.preco_total_brl)}</b>"
                   + (f" · {e(nome_companhia(k.companhia))}" if k.companhia else "")]
    elif a.confirmacao_nota:
        linhas += ["", f"⚠️ {e(a.confirmacao_nota)}"]
    if c.tipo_dado == "cache":
        fonte = (f"Preço visto nas últimas 48 h (fonte: {e(c.fonte.capitalize())}). "
                 "Na hora da compra pode estar diferente.")
    elif c.tipo_dado == SIMULADO:
        fonte = "Preço inventado para teste. Não use para decidir."
    else:
        fonte = f"Preço consultado agora (fonte: {e(c.fonte.capitalize())})."
    linhas += ["", "———", f"<i>ℹ️ {fonte}</i>", f"<i>🧳 {AVISO_CONFERIR}</i>"]
    return "\n".join(linhas)


def texto_alerta(a: Alerta) -> str:
    """Mesmo alerta em texto puro (e-mail e registro do GitHub), com os links escritos."""
    links = [f"{rotulo}: {url}" for rotulo, url in botoes_oferta(a.cotacao)]
    return para_texto(html_alerta(a)) + ("\n\n" + "\n".join(links) if links else "")


def _sem_links(texto: str) -> str:
    """No Telegram os links viram botões; tiramos as linhas de link do texto."""
    return "\n".join(l for l in texto.splitlines() if ": https://" not in l)


def enviar_telegram(texto: str, token: str, chat_id: str,
                    botoes: list[tuple[str, str]] | None = None, html: str | None = None) -> None:
    """Com `html`, a mensagem sai formatada (negrito, itálico); sem, vai em texto puro."""
    dados = {"chat_id": chat_id.strip(), "text": _sem_links(texto) if botoes else texto,
             "disable_web_page_preview": "true"}
    if html:
        dados["text"], dados["parse_mode"] = html, "HTML"
    if botoes:  # um botão por linha, cada um abre o link no navegador
        dados["reply_markup"] = json.dumps(
            {"inline_keyboard": [[{"text": r, "url": u}] for r, u in botoes]}, ensure_ascii=False)
    corpo = urllib.parse.urlencode(dados).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token.strip()}/sendMessage", data=corpo)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            resposta = json.loads(r.read())
    except urllib.error.HTTPError as e:
        # O Telegram explica o problema em "description" (ex.: "chat not found").
        # A explicação nunca contém o token, então pode aparecer no registro.
        try:
            descricao = json.loads(e.read()).get("description", "")
        except Exception:
            descricao = ""
        raise RuntimeError(f"HTTP {e.code} {descricao}".strip()) from None
    if not resposta.get("ok"):
        raise RuntimeError(f"Telegram recusou: {resposta.get('description', '')}")


DICAS = {
    "chat not found": "o TELEGRAM_CHAT_ID está errado, ou você ainda não mandou nenhuma mensagem para o bot",
    "Unauthorized": "o TELEGRAM_BOT_TOKEN está errado (copie de novo do @BotFather)",
    "Not Found": "o TELEGRAM_BOT_TOKEN está errado ou incompleto (copie de novo do @BotFather)",
    "bot was blocked": "você bloqueou o bot no Telegram; desbloqueie e mande /start",
    "Forbidden": "o bot não pode falar com esse chat; mande /start para o bot",
}


def explicar(erro: str) -> str:
    for chave, dica in DICAS.items():
        if chave in erro:
            return f"{erro} → provável causa: {dica}"
    return erro


def html_email(html: str, botoes: list[tuple[str, str]] | None = None) -> str:
    """Versão bonita do e-mail: o mesmo conteúdo do Telegram, com botões de verdade."""
    corpo = html.replace("\n", "<br>\n")
    links = "".join(
        f'<a href="{escape(u, quote=True)}" style="display:inline-block;margin:4px 6px 4px 0;'
        f'padding:10px 16px;border-radius:8px;background:#134347;color:#ffffff;'
        f'text-decoration:none;font-weight:600">{escape(r)}</a>' for r, u in (botoes or []))
    return ('<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;'
            'color:#1d2b2c;max-width:560px">' + corpo
            + (f'<div style="margin-top:16px">{links}</div>' if links else "") + "</div>")


def enviar_email(assunto: str, texto: str, usuario: str, senha: str, para: str,
                 servidor: str = "smtp.gmail.com", porta: int = 465, html: str | None = None) -> None:
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = assunto, usuario, para
    msg.set_content(texto)
    if html:  # quem lê no celular ou no Gmail vê a versão formatada
        msg.add_alternative(html, subtype="html")
    with smtplib.SMTP_SSL(servidor, porta, context=ssl.create_default_context(), timeout=30) as s:
        s.login(usuario, senha)
        s.send_message(msg)


def canais_configurados(env: dict | None = None) -> list[str]:
    env = os.environ if env is None else env
    canais = []
    if env.get("TELEGRAM_BOT_TOKEN") and env.get("TELEGRAM_CHAT_ID"):
        canais.append("telegram")
    if env.get("SMTP_USUARIO") and env.get("SMTP_SENHA") and env.get("EMAIL_ALERTAS_PARA"):
        canais.append("email")
    return canais


def enviar(assunto: str, texto: str, env: dict | None = None,
           botoes: list[tuple[str, str]] | None = None,
           html: str | None = None) -> tuple[list[str], list[str]]:
    """Envia por todos os canais configurados. Devolve (enviados, erros).

    `texto` é a versão em texto puro; `html`, opcional, é a versão formatada
    (Telegram mostra negrito; o e-mail ganha botões)."""
    env = os.environ if env is None else env
    enviados, erros = [], []
    for canal in canais_configurados(env):
        try:
            if canal == "telegram":
                enviar_telegram(texto, env["TELEGRAM_BOT_TOKEN"], env["TELEGRAM_CHAT_ID"], botoes, html)
            else:
                enviar_email(assunto, texto, env["SMTP_USUARIO"], env["SMTP_SENHA"],
                             env["EMAIL_ALERTAS_PARA"], env.get("SMTP_SERVIDOR", "smtp.gmail.com"),
                             html=html_email(html, botoes) if html else None)
            enviados.append(canal)
        except Exception as e:  # um canal com problema não derruba os outros
            erros.append(f"{canal}: {explicar(str(e)) if canal == 'telegram' else type(e).__name__ + ' ' + str(e)[:120]}")
    return enviados, erros
