"""Leitor dos alertas de preço do Google Voos e do Google Hotéis.

O Google envia um e-mail quando o preço de um rastreamento muda. Este módulo
transforma cada e-mail em "observações de preço": uma linha por preço visto,
com data, item monitorado, preço atual e preço anterior.

Ideia para aprender: o e-mail é texto "semiestruturado". Usamos expressões
regulares (o módulo `re`) para achar padrões como "R$ 6.186 (de R$ 5.655)".

Entrada: registros {"id", "subject", "body"} (ver data/raw/*.jsonl).
Saída: lista de dicionários, prontos para virar CSV ou tabela SQL.
"""
from __future__ import annotations

import csv
import re
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

FONTE = "google_alertas_email"
TIPO_DADO = "email_alerta"  # nunca "simulado": são preços reais vistos pelo Google

PRECO = r"R\$\s*([\d.]+(?:,\d{2})?)"


def parse_brl(texto: str) -> float:
    """Converte '6.186' ou '1.234,50' (formato brasileiro) em número."""
    return float(texto.replace(".", "").replace(",", "."))


def gmail_id_para_datetime(mensagem_id: str) -> datetime:
    """Data de recebimento a partir do id da mensagem do Gmail.

    Os 11 primeiros dígitos hexadecimais do id são o horário em milissegundos
    desde 1970 (UTC). Conferido contra a data real de vários e-mails.
    """
    ms = int(mensagem_id[:11], 16)
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc)


@dataclass
class Monitor:
    monitor_id: str
    tipo: str
    descricao: str
    destino: str
    rotulo_email: str
    passageiros: int


def carregar_monitores(caminho: str | Path) -> list[Monitor]:
    with open(caminho, encoding="utf-8") as f:
        return [
            Monitor(
                monitor_id=r["monitor_id"],
                tipo=r["tipo"],
                descricao=r["descricao"],
                destino=r["destino"],
                rotulo_email=r["rotulo_email"],
                passageiros=int(r["passageiros"]),
            )
            for r in csv.DictReader(f)
        ]


@dataclass
class Observacao:
    recebido_em: str
    mensagem_id: str
    monitor_id: str
    tipo: str
    item: str
    preco_brl: float
    preco_anterior_brl: float | None = None
    nota_google: str = ""
    passageiros: int | None = None
    fonte: str = FONTE
    tipo_dado: str = TIPO_DADO
    origem_texto: str = field(default="", repr=False)  # "assunto" ou "corpo"


# --- padrões dos e-mails -----------------------------------------------------

RE_ASSUNTO_VOO = re.compile(
    rf"voo monitorado para (?P<destino>.+?) é {PRECO} \(o preço era {PRECO}\)"
)
RE_BLOCO_VOO = re.compile(
    rf"(?P<rotulo>.+? para .+?)\n(?P<datas>.+?)\n(?:Ida e volta|Só ida) · (?P<pax>\d+) adultos?\n"
    rf"{PRECO}(?: \((?:aumentou de|de) {PRECO}\))?"
)
RE_ASSUNTO_HOTEL = re.compile(r"Os preços de (?P<hotel>.+?) \((?P<datas>.+?)\) (?P<sentido>aumentaram|diminuíram)")
RE_HOTEL_PRECOS = re.compile(rf"Hotel \d estrelas\s+{PRECO}(?:\s+{PRECO})?")
RE_ITEM_LISTA = re.compile(
    rf"\[\d+\] (?P<nome>.+?)\n{PRECO}(?: – (?:era {PRECO}|(?P<nota>\d+% mais barato que o normal)))?"
)
RE_LISTA_DESTINO = re.compile(r"Preços monitorados de hotéis\n(?P<destino>.+?) ·")


def _monitor_por_rotulo(monitores: list[Monitor], rotulo: str) -> Monitor | None:
    for m in monitores:
        if m.rotulo_email == rotulo.strip():
            return m
    return None


def _monitores_por_destino(monitores: list[Monitor], destino_nome: str, tipo: str) -> list[Monitor]:
    return [m for m in monitores if m.tipo == tipo and m.rotulo_email.endswith(f"para {destino_nome}")]


def ler_alerta(registro: dict, monitores: list[Monitor]) -> list[Observacao]:
    """Transforma um e-mail de alerta em uma ou mais observações de preço."""
    mid = registro["id"]
    assunto = registro.get("subject", "")
    corpo = registro.get("body", "") or ""
    quando = gmail_id_para_datetime(mid).isoformat()
    obs: list[Observacao] = []

    # 1) Voos com corpo disponível: cada bloco é um rastreamento.
    for b in RE_BLOCO_VOO.finditer(corpo):
        m = _monitor_por_rotulo(monitores, b["rotulo"])
        obs.append(Observacao(
            recebido_em=quando, mensagem_id=mid,
            monitor_id=m.monitor_id if m else "desconhecido",
            tipo="voo", item=b["rotulo"],
            preco_brl=parse_brl(b[4]),
            preco_anterior_brl=parse_brl(b[5]) if b[5] else None,
            passageiros=int(b["pax"]), origem_texto="corpo",
        ))
    if obs:
        return obs

    # 2) Voo só com assunto: o destino pode ter mais de um rastreamento.
    a = RE_ASSUNTO_VOO.search(assunto)
    if a:
        candidatos = _monitores_por_destino(monitores, a["destino"], "voo")
        monitor_id = candidatos[0].monitor_id if len(candidatos) == 1 else "ambiguo:" + "|".join(
            c.monitor_id for c in candidatos)
        return [Observacao(
            recebido_em=quando, mensagem_id=mid, monitor_id=monitor_id, tipo="voo",
            item=f"para {a['destino']}", preco_brl=parse_brl(a[2]),
            preco_anterior_brl=parse_brl(a[3]),
            passageiros=candidatos[0].passageiros if len(candidatos) == 1 else None,
            origem_texto="assunto",
        )]

    # 3) Hotel específico (ex.: Hotel Exemplo).
    h = RE_ASSUNTO_HOTEL.search(assunto)
    if h:
        m = _monitor_por_rotulo(monitores, h["hotel"])
        p = RE_HOTEL_PRECOS.search(corpo)
        if p:
            return [Observacao(
                recebido_em=quando, mensagem_id=mid,
                monitor_id=m.monitor_id if m else "desconhecido", tipo="hotel",
                item=h["hotel"], preco_brl=parse_brl(p[1]),
                preco_anterior_brl=parse_brl(p[2]) if p[2] else None,
                nota_google=h["sentido"], passageiros=m.passageiros if m else None,
                origem_texto="corpo",
            )]

    # 4) Lista de hotéis de um destino.
    ld = RE_LISTA_DESTINO.search(corpo)
    if ld:
        m = next((x for x in monitores if x.tipo == "hoteis_destino" and x.destino == ld["destino"]), None)
        for it in RE_ITEM_LISTA.finditer(corpo):
            obs.append(Observacao(
                recebido_em=quando, mensagem_id=mid,
                monitor_id=m.monitor_id if m else "desconhecido", tipo="hotel",
                item=" ".join(it["nome"].split()), preco_brl=parse_brl(it[2]),
                preco_anterior_brl=parse_brl(it[3]) if it[3] else None,
                nota_google=it["nota"] or "", passageiros=m.passageiros if m else None,
                origem_texto="corpo",
            ))
    return obs


def resolver_ambiguos(observacoes: list[Observacao], monitores: list[Monitor]) -> list[Observacao]:
    """Decide de qual rastreamento veio um alerta ambíguo.

    Exemplo: "voo monitorado para Buenos Aires" pode ser o rastreamento só de
    GRU ou o de CGH/GRU/VCP. Como cada alerta diz o preço anterior, seguimos a
    "corrente": o preço anterior deste alerta deve ser o último preço conhecido
    do mesmo rastreamento. Se só um rastreamento bate, fica com ele.
    """
    por_id = {m.monitor_id: m for m in monitores}
    voos = sorted((o for o in observacoes if o.tipo == "voo"), key=lambda o: o.recebido_em)

    # Passo 1: ligar cada alerta ao alerta anterior cujo preço atual é o
    # "preço anterior" dele (o elo mais recente que ainda não tem sucessor).
    anterior: dict[int, int] = {}
    tem_sucessor: set[int] = set()
    for i, o in enumerate(voos):
        if o.preco_anterior_brl is None:
            continue
        for j in range(i - 1, -1, -1):
            p = voos[j]
            mesmo_grupo = _candidatos(p) & _candidatos(o)
            if mesmo_grupo and j not in tem_sucessor and p.preco_brl == o.preco_anterior_brl:
                anterior[i] = j
                tem_sucessor.add(j)
                break

    # Passo 2: espalhar o rastreamento conhecido pela corrente, nos dois sentidos,
    # até nada mais mudar.
    seguinte = {j: i for i, j in anterior.items()}
    mudou = True
    while mudou:
        mudou = False
        for i, o in enumerate(voos):
            if not o.monitor_id.startswith("ambiguo:"):
                continue
            for viz in (anterior.get(i), seguinte.get(i)):
                if viz is not None and not voos[viz].monitor_id.startswith("ambiguo:"):
                    if voos[viz].monitor_id in _candidatos(o):
                        o.monitor_id = voos[viz].monitor_id
                        o.passageiros = por_id[o.monitor_id].passageiros
                        mudou = True
                        break
    return observacoes


def _candidatos(o: Observacao) -> set[str]:
    if o.monitor_id.startswith("ambiguo:"):
        return set(o.monitor_id.split(":", 1)[1].split("|"))
    return {o.monitor_id}


def processar(registros: list[dict], monitores: list[Monitor]) -> list[dict]:
    observacoes: list[Observacao] = []
    for r in registros:
        observacoes.extend(ler_alerta(r, monitores))
    observacoes = resolver_ambiguos(observacoes, monitores)
    observacoes.sort(key=lambda o: (o.recebido_em, o.monitor_id, o.item))
    return [asdict(o) for o in observacoes]
