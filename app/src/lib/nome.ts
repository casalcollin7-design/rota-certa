// Nome de exibição: só aparência. O login do GitHub (que decide quem entra) não muda.
// Ordem: nome que você digitou neste aparelho > nome padrão do servidor (NOMES) > login.
const chave = (login: string) => `rota-certa:nome:${login.toLowerCase()}`;

export function nomeSalvo(login: string): string | null {
  try {
    return localStorage.getItem(chave(login));
  } catch {
    return null;
  }
}

export function salvarNome(login: string, nome: string | null) {
  try {
    const limpo = nome?.trim().slice(0, 40);
    if (limpo) localStorage.setItem(chave(login), limpo);
    else localStorage.removeItem(chave(login));
  } catch {
    /* navegador sem armazenamento: o nome volta ao padrão */
  }
}

export function nomeExibido(s: { login: string; nome?: string }): string {
  return nomeSalvo(s.login) || s.nome || s.login;
}
