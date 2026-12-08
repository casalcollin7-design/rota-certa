"""Primeira análise exploratória do histórico de preços (pandas).

Uso:  python scripts/analise_historico.py
Gera docs/analise_historico.md

Conceitos usados (para aprender):
- mediana: o valor do meio; menos sensível a picos do que a média.
- percentil 25 (p25): 25% das observações ficaram abaixo desse valor.
  Um preço abaixo do p25 é "barato para o histórico deste rastreamento".
- posição do último preço: em que percentil o preço mais recente está.
"""
from pathlib import Path

import pandas as pd

RAIZ = Path(__file__).resolve().parents[1]

GRUPOS = {
    "voo_ba_gru": "Voo SP → Buenos Aires (2 adultos)",
    "voo_ba_sp_cpq": "Voo SP → Buenos Aires (2 adultos)",
    "ambiguo:voo_ba_gru|voo_ba_sp_cpq": "Voo SP → Buenos Aires (2 adultos)",
    "voo_puj": "Voo GRU → Punta Cana (11–18/03, 1 adulto)",
    "voo_scl": "Voo GRU → Santiago (11–20/03, 1 adulto)",
    "hotel_exemplo_puj": "Hotel Hotel Exemplo (11–18/03, 2 hóspedes)",
}


def tabela_md(t: pd.DataFrame) -> str:
    """Tabela em Markdown sem depender de bibliotecas extras."""
    cab = "| " + " | ".join(t.columns) + " |"
    sep = "|" + "---|" * len(t.columns)
    corpo = ["| " + " | ".join(str(v) for v in linha) + " |" for linha in t.itertuples(index=False)]
    return "\n".join([cab, sep, *corpo])


def brl(v: float) -> str:
    return f"R$ {v:,.0f}".replace(",", ".")


def main() -> None:
    df = pd.read_csv(RAIZ / "data" / "processed" / "observacoes_preco.csv")
    df["recebido_em"] = pd.to_datetime(df["recebido_em"], format="ISO8601")
    df = df[df["monitor_id"].isin(GRUPOS)].copy()
    df["grupo"] = df["monitor_id"].map(GRUPOS)

    linhas = []
    for grupo, g in df.sort_values("recebido_em").groupby("grupo", sort=False):
        ultimo = g.iloc[-1]
        pos = (g["preco_brl"] < ultimo["preco_brl"]).mean() * 100
        linhas.append({
            "Rastreamento": grupo,
            "Alertas": len(g),
            "Período": f"{g['recebido_em'].min():%d/%m} a {g['recebido_em'].max():%d/%m}",
            "Mínimo": brl(g["preco_brl"].min()),
            "p25": brl(g["preco_brl"].quantile(0.25)),
            "Mediana": brl(g["preco_brl"].median()),
            "Máximo": brl(g["preco_brl"].max()),
            "Último": f"{brl(ultimo['preco_brl'])} ({ultimo['recebido_em']:%d/%m})",
            "Último está acima de": f"{pos:.0f}% dos preços vistos",
        })
    tabela = pd.DataFrame(linhas)

    hoteis = pd.read_csv(RAIZ / "data" / "processed" / "observacoes_preco.csv")
    df_h = hoteis[hoteis["monitor_id"] == "hoteis_puj"].sort_values("preco_brl")
    ofertas = df_h[["item", "preco_brl", "preco_anterior_brl", "nota_google"]].head(8).copy()
    ofertas["nota_google"] = ofertas["nota_google"].fillna("")
    ofertas["preco_brl"] = ofertas["preco_brl"].map(brl)
    ofertas["preco_anterior_brl"] = ofertas["preco_anterior_brl"].map(lambda v: brl(v) if pd.notna(v) else "")
    ofertas.columns = ["Hotel", "Preço visto", "Antes", "Nota do Google"]

    md = [
        "# Análise do histórico de preços (alertas do Google, ago–dez/2026)",
        "",
        "Gerado por `scripts/analise_historico.py` a partir de `data/processed/observacoes_preco.csv`.",
        "Todos os valores são **reais** (tipo_dado = `email_alerta`), em reais, como o Google mostrou.",
        "",
        "## Resumo por rastreamento",
        "",
        tabela_md(tabela),
        "",
        "**Como ler:** os alertas só chegam quando o preço muda, então a amostra mostra a *variação*,",
        "não todos os dias.",
        "Os dois rastreamentos de Buenos Aires (só GRU, e CGH/GRU/VCP) foram somados porque",
        "incluem GRU e muitas vezes mostram o mesmo preço.",
        "",
        "## Ofertas mais baratas que o Google mostrou em Punta Cana (lista de hotéis)",
        "",
        tabela_md(ofertas),
        "",
        "Atenção: ainda não está confirmado se o preço de hotel do Google é por noite ou pela estadia.",
    ]
    saida = RAIZ / "docs" / "analise_historico.md"
    saida.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(tabela.to_string(index=False))
    print(f"\nArquivo: {saida.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
