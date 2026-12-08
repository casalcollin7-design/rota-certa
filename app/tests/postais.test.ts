import { describe, expect, it } from "vitest";
import { buscarDescobertas, buscarFoto, buscarPostal, periodoValido, resumirPeriodos, type Periodo } from "../worker/postais";

const p = (preco: number, ida: string, volta: string): Periodo => ({ preco, ida, volta, escalas: 0, companhia: "XX", link: "" });
const HOJE = "2026-12-05";

describe("cartões-postais: escolha do período", () => {
  it("só aceita viagens de 2 a 30 noites, com ida daqui a 3 dias ou mais", () => {
    expect(periodoValido(p(900, "2026-12-25", "2026-12-30"), HOJE)).toBe(true);
    expect(periodoValido(p(900, "2026-12-06", "2026-12-10"), HOJE)).toBe(false); // amanhã
    expect(periodoValido(p(900, "2027-01-10", "2027-01-11"), HOJE)).toBe(false); // 1 noite
    expect(periodoValido(p(900, "2027-01-10", "2027-03-10"), HOJE)).toBe(false); // 2 meses
    expect(periodoValido(p(0, "2027-01-10", "2027-01-15"), HOJE)).toBe(false);
  });

  it("pega o mais barato e, como alternativa, o mais barato de até 2 outros meses", () => {
    const r = resumirPeriodos([
      p(1500, "2027-01-10", "2027-01-15"), p(1200, "2026-12-25", "2026-12-30"), p(1300, "2026-12-27", "2027-01-02"),
      p(1600, "2027-02-01", "2027-02-08"), p(1700, "2027-03-01", "2027-03-08"),
    ], HOJE);
    expect(r.melhor?.preco).toBe(1200);
    expect(r.outros.map((o) => o.preco)).toEqual([1500, 1600]);
  });

  it("busca a rota no Travelpayouts com o token só no cabeçalho e junta as respostas", async () => {
    const urls: string[] = [];
    const http = (async (u: string, init: RequestInit) => {
      urls.push(u);
      expect(new Headers(init.headers).get("X-Access-Token")).toBe("tp");
      const mes = new URL(u).searchParams.get("departure_at");
      const data = mes === "2027-01" ? [{ price: 800, departure_at: "2027-01-12T10:00:00-03:00", return_at: "2027-01-19T10:00:00-03:00", transfers: 0, return_transfers: 1, airline: "LA", link: "/search/x" }] : [];
      return Response.json({ success: true, data });
    }) as typeof fetch;
    const r = await buscarPostal("tp", "GRU", "PUJ", HOJE, http);
    expect(urls).toHaveLength(4); // sem data + dez, jan, fev
    expect(urls.every((u) => !u.includes("tp&") && u.includes("one_way=false"))).toBe(true);
    expect(r.melhor).toMatchObject({ preco: 800, ida: "2027-01-12", volta: "2027-01-19", escalas: 1, link: "https://www.aviasales.com/search/x" });
  });

  it("sugestões: tira a origem e os destinos conhecidos e ordena pelo preço", async () => {
    const http = (async () => Response.json({ success: true, data: {
      PUJ: { destination: "PUJ", price: 3000, departure_at: "2027-01-10T00:00:00Z", return_at: "2027-01-17T00:00:00Z", transfers: 0 },
      BUE: { destination: "BUE", price: 900, departure_at: "2027-01-10T00:00:00Z", return_at: "2027-01-15T00:00:00Z", transfers: 0 },
      LIS: { destination: "LIS", price: 2500, departure_at: "2027-02-10T00:00:00Z", return_at: "2027-02-20T00:00:00Z", transfers: 1 },
    } })) as unknown as typeof fetch;
    const r = await buscarDescobertas("tp", "GRU", ["BUE"], HOJE, http);
    expect(r.map((d) => d.destino)).toEqual(["LIS", "PUJ"]);
  });
});

describe("cartões-postais: foto da cidade", () => {
  // Wikipédia: artigo com a imagem principal e a lista de imagens; Commons: miniatura, autor e licença.
  const falso = (principal: string, imagens: string[], licencas: Record<string, string>, urls: string[] = []) => (async (u: string) => {
    urls.push(u);
    if (u.includes("pt.wikipedia.org"))
      return Response.json({ query: { pages: { "1": { pageimage: principal, images: imagens.map((t) => ({ title: `Ficheiro:${t}` })) } } } });
    const titulos = new URL(u).searchParams.get("titles")!.split("|");
    return Response.json({ query: { pages: Object.fromEntries(titulos.map((t, i) => {
      const arq = t.replace(/^File:/, "");
      return [String(-i - 1), { title: t.replace(/_/g, " "), imageinfo: [{
        thumburl: `https://thumb.wikimedia.org/x/960px-${arq}?utm_source=a`, descriptionurl: `https://commons.wikimedia.org/wiki/${t}`,
        extmetadata: { Artist: { value: '<a href="//x">Fulano</a>' }, LicenseShortName: { value: licencas[arq] ?? "" } },
      }] }];
    })) } });
  }) as typeof fetch;

  it("usa a imagem principal quando é foto com licença livre", async () => {
    const f = await buscarFoto("Buenos Aires", falso("Puerto_Madero.jpg", [], { "Puerto_Madero.jpg": "CC BY 2.0" }), "Argentina");
    expect(f).toEqual({ url: "https://thumb.wikimedia.org/x/960px-Puerto_Madero.jpg", autor: "Fulano", licenca: "CC BY 2.0", pagina: "https://commons.wikimedia.org/wiki/File:Puerto_Madero.jpg" });
  });

  it("pula brasão e bandeira e prefere a foto que cita a cidade (caso Cartagena)", async () => {
    const urls: string[] = [];
    const f = await buscarFoto("Cartagena", falso("Escudo_de_Cartagena_de_Indias.svg",
      ["Flag of Colombia.svg", "Pedro de Heredia.jpg", "Montaje Cartagena, Colombia.jpg", "Coat of arms of Colombia.svg"],
      { "Montaje_Cartagena,_Colombia.jpg": "CC BY-SA 4.0", "Pedro_de_Heredia.jpg": "Public domain" }, urls), "Colômbia");
    expect(f?.url).toBe("https://thumb.wikimedia.org/x/960px-Montaje_Cartagena,_Colombia.jpg");
    expect(new URL(urls[0]).searchParams.get("gsrsearch")).toBe("Cartagena Colômbia");
  });

  it("sem licença livre conhecida, tenta a próxima; sem nenhuma, não usa foto", async () => {
    expect(await buscarFoto("Lima", falso("A_Lima.jpg", ["B Lima.jpg"], { "A_Lima.jpg": "Fair use", "B_Lima.jpg": "CC0" })))
      .toMatchObject({ licenca: "CC0" });
    expect(await buscarFoto("Lima", falso("A_Lima.jpg", [], { "A_Lima.jpg": "" }))).toBeNull();
  });

  it("artigo sem nenhuma foto: sem chamada ao Commons", async () => {
    const urls: string[] = [];
    expect(await buscarFoto("X", falso("Mapa.svg", ["Flag.svg"], {}, urls))).toBeNull();
    expect(urls).toHaveLength(1);
  });
});
