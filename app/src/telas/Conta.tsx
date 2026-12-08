import { useEffect, useState } from "react";
import { repositorio, sair as sairApi, type Sessao } from "../lib/api";
import { nomeExibido, salvarNome } from "../lib/nome";

export function Conta({ sessao, sair, aoMudarNome }: { sessao: Sessao | null; sair: () => void; aoMudarNome: () => void }) {
  const [repo, setRepo] = useState<Awaited<ReturnType<typeof repositorio>> | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (sessao) repositorio().then(setRepo).catch((e) => setErro(e.message));
  }, [sessao]);

  return (
    <>
      <h1>Conta</h1>
      {sessao && <SeuNome sessao={sessao} aoMudar={aoMudarNome} />}
      {sessao ? (
        <dl className="ficha">
          <div><dt>Login do GitHub</dt><dd>{sessao.login}</dd></div>
          <div><dt>Repositório</dt><dd>{sessao.repositorio}{repo ? (repo.privado ? " (privado)" : " (público)") : ""}</dd></div>
          <div><dt>Pesquisas e workflow</dt><dd>ramo {sessao.ramoCodigo}</dd></div>
          <div><dt>Histórico do monitor</dt><dd>ramo {sessao.ramoDados}</dd></div>
          {repo && <div><dt>Servidor pode abrir PR</dt><dd>{repo.podeEscrever ? "sim" : "não: confira as permissões do token"}</dd></div>}
        </dl>
      ) : (
        <p>Você está vendo a demonstração, com dados inventados.</p>
      )}
      {erro && <p className="aviso aviso-erro">{erro}</p>}

      <h2>Instalar no celular</h2>
      <p>No iPhone, abra no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início. No Android, abra no Chrome e toque em Instalar app no menu.</p>

      {sessao ? (
        <button className="botao-texto" onClick={() => sairApi().finally(sair)}>Sair deste aparelho</button>
      ) : (
        <a className="botao" href="/api/entrar">Entrar com o GitHub</a>
      )}
    </>
  );
}

function SeuNome({ sessao, aoMudar }: { sessao: Sessao; aoMudar: () => void }) {
  const [texto, setTexto] = useState(() => nomeExibido(sessao));
  const [salvo, setSalvo] = useState(false);
  const atual = nomeExibido(sessao);

  const salvar = (nome: string | null) => {
    salvarNome(sessao.login, nome);
    setTexto(nomeExibido(sessao));
    setSalvo(true);
    aoMudar();
  };

  return (
    <form className="form seu-nome" onSubmit={(e) => { e.preventDefault(); salvar(texto); }}>
      <label>
        Seu nome
        <input value={texto} maxLength={40} autoComplete="name" placeholder={sessao.nome ?? sessao.login}
          onChange={(e) => { setTexto(e.target.value); setSalvo(false); }} />
      </label>
      <small className="dica">Aparece no topo do app. Só muda a aparência: o login do GitHub continua o mesmo. Fica salvo neste aparelho.</small>
      <div className="seu-nome-acoes">
        <button className="botao" type="submit" disabled={!texto.trim() || texto.trim() === atual}>Salvar nome</button>
        {salvo && <span role="status">Salvo.</span>}
      </div>
    </form>
  );
}
