import { ehSimulado, rotuloTipo } from "../lib/dados";

/** Etiqueta que diz de onde veio o número. Simulado sempre em destaque. */
export function Selo({ tipo }: { tipo: string }) {
  return <span className={ehSimulado(tipo) ? "selo selo-simulado" : "selo"}>{rotuloTipo[tipo] ?? tipo}</span>;
}
