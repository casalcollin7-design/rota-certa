// Links para conferir e comprar a passagem EM REAIS.
//
// A fonte dos preços (Travelpayouts/Aviasales) manda links do site aviasales.com, que abre em
// dólar e em inglês para quem está no Brasil (a moeda é uma escolha do visitante no próprio site,
// não dá para fixar pelo link). Por isso o botão "Ver oferta" leva ao Kayak Brasil, que abre em
// reais, em português, com a rota, as datas e o número de pessoas já preenchidos.
// É só um link: nada é contratado, pago ou raspado.

/** Kayak Brasil: https://www.kayak.com.br/flights/GRU-SCL/2027-03-11/2027-03-18/2adults */
export function linkKayak(origem: string, destino: string, ida: string, volta: string | null | undefined, adultos: number): string {
  const datas = volta ? `${ida}/${volta}` : ida;
  return `https://www.kayak.com.br/flights/${origem}-${destino}/${datas}/${Math.max(1, adultos)}adults`;
}

/**
 * Troca um link da Aviasales (em dólar) pelo do Kayak Brasil (em reais).
 * O link da Aviasales traz a rota no caminho: /search/GRU1103SCL18032 = GRU, 11/03, SCL, 18/03, 2 adultos.
 * As datas completas (com o ano) vêm de `ida` e `volta`. Se não der para entender o link, devolve como veio.
 */
export function emReais(link: string, ida: string, volta?: string | null): string {
  const m = /aviasales\.[a-z.]+\/search\/([A-Z]{3})\d{4}([A-Z]{3})(?:\d{4})?(\d)/.exec(link);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(ida)) return link;
  return linkKayak(m[1], m[2], ida, volta || "", Number(m[3]));
}
