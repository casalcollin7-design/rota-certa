export function Entrada({ motivo, demonstrar }: { motivo?: string; demonstrar: () => void }) {
  return (
    <div className="entrada">
      <svg className="entrada-logo" viewBox="0 0 320 120" aria-hidden="true">
        <path className="entrada-arco" d="M20 105 Q120 100 205 45" />
        <g transform="translate(205 10) rotate(60 36 36) scale(3)">
          {/* Avião: ícone "flight" do Material Icons (licença Apache 2.0) */}
          <path className="entrada-aviao" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
        </g>
      </svg>
      <h1>Rota Certa</h1>
      <p>Seus voos monitorados, o histórico de preços e o botão para pesquisar agora, tudo num lugar só.</p>
      {motivo && <p className="aviso aviso-erro" role="alert">{motivo}</p>}
      <a className="botao" href="/api/entrar">Entrar com o GitHub</a>
      <button className="botao-texto" onClick={demonstrar}>Ver uma demonstração com dados inventados</button>
      <p className="nota">
        O login só confirma que é você. O app não recebe acesso aos seus repositórios: quem lê os dados é o servidor do app
        Rota Certa, com uma chave limitada a este projeto.
      </p>
    </div>
  );
}
