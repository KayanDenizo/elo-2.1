// ============================================================================
// A página do link de convite (/convite/K7Q2X9MB), aberta sem login.
//
// É o que aparece quando alguém clica no link que recebeu: o servidor, quantas
// pessoas tem, e dois caminhos — abrir no app do PC (sintonia://) ou entrar
// pelo navegador (/app/#convite=...). As tags og: fazem o link virar um cartão
// no WhatsApp e afins. Convite vencido ou que não existe: diz isso, sem mostrar
// de que servidor era.
// ============================================================================

import { INVITE_SCHEME } from '../../shared/invite.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export interface InvitePageData {
  code: string;
  server: { name: string; accent: string; icon: string | null };
  members: number;
  online: number;
}

/** Só a cor no formato #rrggbb entra no CSS (vem do banco, mas não custa). */
const safeColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#8be04e');
/** Só imagem embutida (o ícone do servidor é guardado assim). */
const safeIcon = (src: string | null) => (src && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(src) ? src : null);

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 2).map((w) => [...w][0]).join('') : [...name.trim()].slice(0, 2).join('')).toUpperCase();
}

function shell(title: string, description: string, accent: string, body: string) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex">
<meta name="theme-color" content="${accent}">
<meta property="og:site_name" content="Sintonia">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta name="description" content="${esc(description)}">
<title>${esc(title)} · Sintonia</title>
<style>
  :root { color-scheme: dark; --accent: ${accent}; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; display: grid; place-items: center; padding: 24px;
    background: #0d100e; color: #b5beb6;
    font: 15px/1.5 'Segoe UI', system-ui, -apple-system, sans-serif;
  }
  a { color: inherit; }
  .card {
    width: min(420px, 100%); background: #151916; border-radius: 10px;
    box-shadow: inset 0 0 0 1px rgba(228,237,229,.09), 0 24px 60px -30px #000;
    overflow: hidden;
  }
  /* a régua do mostrador, com a agulha no meio */
  .dial { position: relative; height: 46px; background: #101311; border-bottom: 1px solid rgba(228,237,229,.08); }
  .dial::before {
    content: ''; position: absolute; inset: 14px 18px 12px;
    background: repeating-linear-gradient(90deg, rgba(228,237,229,.28) 0 1px, transparent 1px 10px),
                repeating-linear-gradient(90deg, rgba(228,237,229,.5) 0 1px, transparent 1px 50px);
    background-size: 100% 8px, 100% 14px; background-repeat: no-repeat; background-position: 0 100%, 0 100%;
  }
  .dial::after { content: ''; position: absolute; left: 50%; top: 8px; bottom: 6px; width: 2px; margin-left: -1px; background: var(--accent); border-radius: 1px; }
  .dial b { position: absolute; right: 14px; top: 6px; font: 600 10px/1 ui-monospace, 'Cascadia Mono', Consolas, monospace; letter-spacing: .08em; color: #7f897f; }
  .body { padding: 22px 24px 24px; }
  .kicker { margin: 0 0 14px; font: 600 11px/1 ui-monospace, 'Cascadia Mono', Consolas, monospace; letter-spacing: .1em; text-transform: uppercase; color: #7f897f; }
  .server { display: flex; align-items: center; gap: 14px; }
  .icon {
    flex: none; width: 60px; height: 60px; border-radius: 14px; display: grid; place-items: center; overflow: hidden;
    background: color-mix(in oklab, var(--accent) 30%, #1b201c); color: #e4ede5; font-weight: 700; font-size: 20px;
    box-shadow: inset 0 0 0 1px rgba(228,237,229,.12);
  }
  .icon img { width: 100%; height: 100%; object-fit: cover; }
  h1 { margin: 0; color: #e4ede5; font-size: 22px; line-height: 1.2; letter-spacing: -.01em; overflow-wrap: anywhere; }
  .counts { display: flex; gap: 14px; margin-top: 4px; font-size: 13px; color: #8e988f; }
  .counts span { display: inline-flex; align-items: center; gap: 6px; }
  .counts i { width: 7px; height: 7px; border-radius: 50%; background: #5b645c; }
  .counts .on i { background: var(--accent); }
  .actions { display: grid; gap: 8px; margin-top: 22px; }
  .btn {
    display: flex; align-items: center; justify-content: center; height: 42px; border-radius: 7px;
    font-weight: 600; text-decoration: none; border: 0; font: inherit; font-weight: 600; cursor: pointer;
  }
  .btn.primary { background: var(--accent); color: #0d100e; box-shadow: 0 3px 0 color-mix(in oklab, var(--accent) 55%, #000); }
  .btn.primary:active { transform: translateY(2px); box-shadow: 0 1px 0 color-mix(in oklab, var(--accent) 55%, #000); }
  .btn.ghost { background: #1b201c; color: #e4ede5; box-shadow: inset 0 0 0 1px rgba(228,237,229,.12); }
  .btn.ghost:hover { background: #222823; }
  .code { margin-top: 18px; padding-top: 16px; border-top: 1px solid rgba(228,237,229,.08); font-size: 13px; color: #7f897f; }
  .code button { all: unset; cursor: pointer; color: #e4ede5; font: 600 13px ui-monospace, 'Cascadia Mono', Consolas, monospace; letter-spacing: .06em; border-bottom: 1px dashed rgba(228,237,229,.3); }
  .code button:hover { color: var(--accent); }
  .foot { margin-top: 14px; text-align: center; font-size: 13px; color: #7f897f; }
  .foot a { color: #b5beb6; }
  .gone h1 { font-size: 20px; }
  .gone p { margin: 8px 0 0; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

/** A página de um convite que vale. */
export function invitePage(d: InvitePageData) {
  const accent = safeColor(d.server.accent);
  const icon = safeIcon(d.server.icon);
  const name = esc(d.server.name);
  const pretty = `${d.code.slice(0, 4)}-${d.code.slice(4)}`;
  const members = `${d.members} ${d.members === 1 ? 'membro' : 'membros'}`;
  const description = `Você foi chamado para ${d.server.name} na Sintonia. ${members}.`;
  const body = `<main class="card">
  <div class="dial" aria-hidden="true"><b>${esc(pretty)}</b></div>
  <div class="body">
    <p class="kicker">Te chamaram para sintonizar</p>
    <div class="server">
      <div class="icon">${icon ? `<img src="${icon}" alt="">` : esc(initials(d.server.name))}</div>
      <div>
        <h1>${name}</h1>
        <div class="counts">
          ${d.online ? `<span class="on"><i></i>${d.online} online</span>` : ''}
          <span><i></i>${members}</span>
        </div>
      </div>
    </div>
    <div class="actions">
      <a class="btn primary" href="${INVITE_SCHEME}://convite/${d.code}">Abrir na Sintonia</a>
      <a class="btn ghost" href="/app/#convite=${d.code}">Entrar pelo navegador</a>
    </div>
    <p class="code">Não abriu? Na Sintonia, clique em <b>Entrar com convite</b> e use o código
      <button type="button" id="copy" title="Copiar">${esc(pretty)}</button>.</p>
  </div>
</main>
<script>
  document.getElementById('copy').onclick = function () {
    var b = this; navigator.clipboard && navigator.clipboard.writeText('${d.code}').then(function () { b.textContent = 'copiado'; setTimeout(function () { b.textContent = '${esc(pretty)}'; }, 1400); });
  };
</script>`;
  return shell(`Convite para ${d.server.name}`, description, accent, body);
}

/** Convite que não existe, venceu ou já foi usado o máximo de vezes. */
export function inviteGonePage(message: string) {
  const body = `<main class="card gone">
  <div class="dial" aria-hidden="true"><b>SEM SINAL</b></div>
  <div class="body">
    <h1>Esse convite não pega mais</h1>
    <p>${esc(message)} Peça um link novo para quem te chamou.</p>
    <p class="foot"><a href="/">Conhecer a Sintonia</a></p>
  </div>
</main>`;
  return shell('Convite inválido', 'Esse convite da Sintonia não vale mais.', '#8be04e', body);
}
