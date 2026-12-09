/** Regras da tela de redefinição de senha (iguais às do backend: 8 a 128). */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Mensagem do problema com a senha nova, ou null quando dá para enviar. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  }
  if (password !== confirm) {
    return "As senhas não coincidem.";
  }
  return null;
}

/** Token do link do e-mail (`?token=…`), ou null quando falta. */
export function resetTokenFromSearch(search: string): string | null {
  const token = new URLSearchParams(search).get("token")?.trim();
  return token ? token : null;
}
