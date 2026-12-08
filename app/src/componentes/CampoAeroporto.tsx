import { useId, useMemo, useState } from "react";
import { type Base, buscar, descrever } from "../lib/aeroportos";

/**
 * Campo de origem/destino: a pessoa digita a cidade ("São Paulo"), o nome ou o código,
 * e escolhe na lista. O valor guardado é sempre o código de 3 letras (GRU, SAO...).
 */
export function CampoAeroporto({
  rotulo, valor, mudar, base, exemplo,
}: { rotulo: string; valor: string; mudar: (codigo: string) => void; base: Base | null; exemplo: string }) {
  const id = useId();
  const [texto, setTexto] = useState(valor);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);

  const opcoes = useMemo(() => (base && aberto ? buscar(base, texto) : []), [base, aberto, texto]);
  const escolhido = base && valor ? descrever(base, valor) : null;

  function digitar(v: string) {
    setTexto(v);
    setAberto(true);
    setAtivo(0);
    // Quem digita o código exato continua funcionando, como antes.
    const codigo = v.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(codigo) && (!base || descrever(base, codigo))) mudar(codigo);
    else mudar("");
  }

  function escolher(codigo: string) {
    mudar(codigo);
    setTexto(codigo);
    setAberto(false);
  }

  function tecla(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!opcoes.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setAtivo((i) => (i + 1) % opcoes.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAtivo((i) => (i - 1 + opcoes.length) % opcoes.length); }
    else if (e.key === "Enter") { e.preventDefault(); escolher(opcoes[ativo].codigo); }
    else if (e.key === "Escape") setAberto(false);
  }

  const mostrarLista = aberto && opcoes.length > 0;
  return (
    <div className="campo-aero">
      <label htmlFor={`${id}-c`}>{rotulo}</label>
      <input
        id={`${id}-c`}
        className={valor && texto === valor ? "iata-campo" : "aero-texto"}
        value={texto}
        placeholder={`Cidade ou aeroporto (ex.: ${exemplo})`}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={mostrarLista}
        aria-controls={`${id}-l`}
        aria-autocomplete="list"
        aria-activedescendant={mostrarLista ? `${id}-o${ativo}` : undefined}
        onChange={(e) => digitar(e.target.value)}
        onFocus={(e) => { e.target.select(); setAberto(true); }}
        onBlur={() => setAberto(false)}
        onKeyDown={tecla}
      />
      {mostrarLista && (
        <ul className="aero-lista" role="listbox" id={`${id}-l`}>
          {opcoes.map((o, i) => (
            <li
              key={`${o.tipo}${o.codigo}`}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === ativo}
              className={`aero-opcao${o.tipo === "cidade" ? " aero-cidade" : ""}${i === ativo ? " aero-ativa" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => escolher(o.codigo)}
            >
              <span className="aero-codigo">{o.codigo}</span>
              <span className="aero-nome">
                {o.titulo}
                <small>{o.detalhe}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {escolhido ? (
        <p className="dica aero-escolhido">{escolhido.titulo} · {escolhido.detalhe}</p>
      ) : aberto && base && texto.trim().length >= 2 && opcoes.length === 0 ? (
        <p className="dica">Nada encontrado. Tente o nome da cidade em português ou em inglês.</p>
      ) : null}
    </div>
  );
}
