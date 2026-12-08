"""Gera data/processed/observacoes_preco.csv a partir dos alertas brutos.

Uso:  python scripts/processar_alertas.py
"""
import csv
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "src"))

from flight_intelligence.ingest.google_alertas import carregar_monitores, processar  # noqa: E402


def main() -> None:
    monitores = carregar_monitores(RAIZ / "config" / "monitoramentos.csv")
    registros = []
    for arquivo in sorted((RAIZ / "data" / "raw").glob("alertas_google_*.jsonl")):
        with open(arquivo, encoding="utf-8") as f:
            registros.extend(json.loads(linha) for linha in f if linha.strip())
    linhas = processar(registros, monitores)
    saida = RAIZ / "data" / "processed" / "observacoes_preco.csv"
    colunas = [c for c in linhas[0] if c != "origem_texto"] + ["origem_texto"]
    with open(saida, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=colunas)
        w.writeheader()
        w.writerows(linhas)
    ambiguos = sum(1 for l in linhas if l["monitor_id"].startswith("ambiguo:"))
    print(f"{len(registros)} e-mails -> {len(linhas)} observações ({ambiguos} sem rastreamento definido)")
    print(f"Arquivo: {saida.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
