"""Gera app/public/aeroportos.json a partir da base aberta OurAirports.

OurAirports (https://ourairports.com/data/) é de domínio público. Só entram
aeroportos com código IATA de 3 letras e voos regulares (scheduled_service=yes).

Uso, de dentro da pasta app/:
    python3 scripts/gerar_aeroportos.py            # baixa a base do GitHub
    python3 scripts/gerar_aeroportos.py airports.csv  # usa um arquivo já baixado

Rode de novo de vez em quando (ex.: a cada 6 meses) para pegar aeroportos novos.
"""

import csv
import datetime
import io
import json
import pathlib
import sys
import urllib.request

FONTE = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv"
SAIDA = pathlib.Path(__file__).resolve().parent.parent / "public" / "aeroportos.json"
PORTE = {"large_airport": 3, "medium_airport": 2, "small_airport": 1}

# Cidade em português (ou corrigida) para aeroportos cuja base traz outro nome.
CIDADE_PT = {
    "EZE": "Buenos Aires", "MVD": "Montevidéu", "BOG": "Bogotá", "ASU": "Assunção",
    "GIG": "Rio de Janeiro", "MEX": "Cidade do México", "NLU": "Cidade do México",
    "JFK": "Nova York", "LGA": "Nova York", "EWR": "Nova York",
    "LHR": "Londres", "LGW": "Londres", "STN": "Londres", "LTN": "Londres", "LCY": "Londres", "SEN": "Londres",
    "CDG": "Paris", "ORY": "Paris", "BVA": "Paris",
    "FCO": "Roma", "CIA": "Roma", "MXP": "Milão", "LIN": "Milão", "BGY": "Milão",
    "LIS": "Lisboa", "SVQ": "Sevilha", "FLR": "Florença", "VCE": "Veneza", "NAP": "Nápoles",
    "IAD": "Washington", "DCA": "Washington", "BWI": "Washington",
    "NRT": "Tóquio", "HND": "Tóquio", "ICN": "Seul", "GMP": "Seul",
    "PEK": "Pequim", "PKX": "Pequim", "PVG": "Xangai", "SHA": "Xangai",
    "KIX": "Osaka", "ITM": "Osaka", "YYZ": "Toronto", "YTZ": "Toronto", "YUL": "Montreal",
    "SVO": "Moscou", "DME": "Moscou", "VKO": "Moscou", "ARN": "Estocolmo", "BMA": "Estocolmo",
    "CPH": "Copenhague", "ATH": "Atenas", "BRU": "Bruxelas", "GVA": "Genebra", "ZRH": "Zurique",
    "VIE": "Viena", "PRG": "Praga", "WAW": "Varsóvia", "MUC": "Munique", "CGN": "Colônia",
    "IST": "Istambul", "SAW": "Istambul", "CAI": "Cairo", "CPT": "Cidade do Cabo",
    "HAV": "Havana", "PTY": "Cidade do Panamá", "SJO": "San José (Costa Rica)",
    "EDI": "Edimburgo", "DUB": "Dublin", "AMS": "Amsterdã", "FRA": "Frankfurt", "BER": "Berlim",
}

# Códigos de cidade: um código cobre todos os aeroportos dela (o monitor aceita).
# Ficam de fora cidades cujo código é também o de um aeroporto (MEX, IST, SHA),
# para não haver dúvida sobre o que foi escolhido.
CIDADES = [
    ("SAO", "São Paulo", "BR", ["GRU", "CGH", "VCP"]),
    ("RIO", "Rio de Janeiro", "BR", ["GIG", "SDU"]),
    ("BHZ", "Belo Horizonte", "BR", ["CNF", "PLU"]),
    ("BUE", "Buenos Aires", "AR", ["EZE", "AEP"]),
    ("NYC", "Nova York", "US", ["JFK", "LGA", "EWR"]),
    ("WAS", "Washington", "US", ["IAD", "DCA", "BWI"]),
    ("CHI", "Chicago", "US", ["ORD", "MDW"]),
    ("YTO", "Toronto", "CA", ["YYZ", "YTZ"]),
    ("LON", "Londres", "GB", ["LHR", "LGW", "STN", "LTN", "LCY", "SEN"]),
    ("PAR", "Paris", "FR", ["CDG", "ORY", "BVA"]),
    ("ROM", "Roma", "IT", ["FCO", "CIA"]),
    ("MIL", "Milão", "IT", ["MXP", "LIN", "BGY"]),
    ("STO", "Estocolmo", "SE", ["ARN", "BMA"]),
    ("MOW", "Moscou", "RU", ["SVO", "DME", "VKO"]),
    ("TYO", "Tóquio", "JP", ["NRT", "HND"]),
    ("OSA", "Osaka", "JP", ["KIX", "ITM"]),
    ("SEL", "Seul", "KR", ["ICN", "GMP"]),
    ("BJS", "Pequim", "CN", ["PEK", "PKX"]),
]


def nome_curto(nome: str) -> str:
    for fim in (" International Airport", " Airport"):
        if nome.endswith(fim):
            return nome[: -len(fim)] + (" (internacional)" if "International" in fim else "")
    return nome


def main() -> None:
    if len(sys.argv) > 1:
        texto = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
    else:
        with urllib.request.urlopen(FONTE, timeout=60) as resp:
            texto = resp.read().decode("utf-8")

    aeroportos = []
    for a in csv.DictReader(io.StringIO(texto)):
        iata = a["iata_code"].strip().upper()
        if len(iata) != 3 or not iata.isalpha() or a["scheduled_service"] != "yes" or a["type"] not in PORTE:
            continue
        cidade = CIDADE_PT.get(iata, a["municipality"].strip())
        # Texto extra só para a busca: nome original da cidade e apelidos ("Cumbica").
        extra = " ".join(x for x in (a["municipality"].strip(), a["keywords"].strip()) if x and x != cidade)
        aeroportos.append([iata, nome_curto(a["name"].strip()), cidade, a["iso_country"], PORTE[a["type"]], extra[:80]])

    # Se a base repetir um código, fica o aeroporto maior.
    unicos: dict[str, list] = {}
    for a in aeroportos:
        if a[0] not in unicos or a[4] > unicos[a[0]][4]:
            unicos[a[0]] = a
    aeroportos = sorted(unicos.values())
    cidades = [[c, n, p, [x for x in membros if x in unicos]] for c, n, p, membros in CIDADES]

    SAIDA.write_text(
        json.dumps(
            {
                "fonte": "OurAirports (domínio público), https://ourairports.com/data/",
                "gerado": datetime.date.today().isoformat(),
                "colunas": ["iata", "nome", "cidade", "pais", "porte", "busca"],
                "aeroportos": aeroportos,
                "cidades": cidades,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(f"{len(aeroportos)} aeroportos e {len(cidades)} códigos de cidade em {SAIDA}")


if __name__ == "__main__":
    main()
