"""Fontes de preço consultadas pelo monitor.

Cada fonte devolve uma lista de `Cotacao` (ver `modelo.py`). O monitor não
precisa saber de onde veio o preço: só compara números. Isso permite trocar ou
somar fontes sem mexer nas regras de alerta.
"""
