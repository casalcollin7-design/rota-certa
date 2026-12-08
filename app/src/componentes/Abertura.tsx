// Tela de abertura do app: continua a abertura do Android (mesmo fundo, mesma marca no centro)
// enquanto o app confere o login e busca os dados. Assim não há "pulo" entre a abertura e o app.
export function Abertura({ mensagem }: { mensagem: string }) {
  return (
    <div className="abertura" role="status" aria-live="polite">
      <svg className="abertura-marca" viewBox="0 0 512 512" aria-hidden="true">
        <g transform="translate(256 256) translate(-272 -243)">
          <path className="abertura-rastro" d="M80 430 Q200 425 255 290" pathLength="100" />
          <g transform="translate(190 50) scale(11) rotate(45 12 12)">
            {/* Avião: ícone "flight" do Material Icons (licença Apache 2.0) */}
            <path className="abertura-aviao" d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
          </g>
        </g>
      </svg>
      <div className="abertura-texto">
        <p className="abertura-nome">Rota Certa</p>
        <p className="abertura-msg">{mensagem}</p>
      </div>
    </div>
  );
}
