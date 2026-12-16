// O link de convite: https://<servidor>/convite/K7Q2X9MB.
// O mesmo código abre o app do PC por sintonia://convite/K7Q2X9MB e a versão
// web por /app/#convite=K7Q2X9MB.

export const INVITE_SCHEME = 'sintonia';
export const INVITE_CODE_LENGTH = 8;

/** O link para mandar para os amigos. */
export function inviteLink(origin: string, code: string) {
  return `${origin.replace(/\/+$/, '')}/convite/${code}`;
}

/** O código de um convite colado de qualquer jeito: link, sintonia://, "K7Q2-X9MB"... */
export function cleanInviteCode(text: string) {
  const fromLink = /\/convite\/([A-Za-z0-9-]{8,9})/.exec(text)?.[1] ?? /convite=([A-Za-z0-9-]{8,9})/.exec(text)?.[1];
  return (fromLink ?? text.replace(/^.*\//, ''))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, INVITE_CODE_LENGTH);
}

/** Os convites deste servidor que aparecem num texto (para virar cartão no chat). */
export function findInviteCodes(text: string, host: string): string[] {
  const out: string[] = [];
  const re = /https?:\/\/([^\s/]+)\/convite\/([A-Za-z0-9]{8})(?![A-Za-z0-9])/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[1]!.toLowerCase() !== host.toLowerCase()) continue;
    const code = m[2]!.toUpperCase();
    if (!out.includes(code)) out.push(code);
  }
  return out.slice(0, 3);
}
