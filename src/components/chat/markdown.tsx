// Markdown mínimo e seguro: gera nós React (nunca innerHTML).
//   ```bloco```  `código`  **negrito**  *itálico*  ~~riscado~~  ||spoiler||
//   links http(s) e menções: @pessoa, <@&cargo>, @todos e @online.
//   no começo da linha: # título, ## médio, ### pequeno, - item, > citação
import { Fragment, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { ID, Mentions, PublicUser } from '../../../shared/protocol.ts';
import { nameOf, openMenu, openModal, useStore } from '../../lib/store.ts';
import { findInviteCodes } from '../../../shared/invite.ts';
import { publicOrigin } from '../../lib/api.ts';

/** Link de convite desta Sintonia: abre o "Entrar com convite" aqui mesmo, sem ir para o navegador. */
function openInviteHere(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  let code: string | undefined;
  try {
    code = findInviteCodes(href, new URL(publicOrigin()).host)[0];
  } catch {}
  if (!code) return;
  e.preventDefault();
  openModal({ kind: 'join-server', code });
}

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(\|\|[^|\n]+\|\|)|(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|(<@&[A-Za-z0-9_-]{1,64}>)|((?<![\w@])@(?:todos|online)(?![\w]|\.\w))|((?<![\w@])@[a-z0-9_.]{3,24})/gi;

export interface MdOptions {
  /** meu nome de usuário (pinta a menção a mim) */
  me?: string;
  /** servidor do canal: dá nome e cor aos cargos */
  serverId?: ID | null;
  /** quem a mensagem chama de verdade (o servidor conferiu) */
  mentions?: Mentions;
}

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <span
      className={`md-spoiler${shown ? ' is-shown' : ''}`}
      onClick={() => setShown(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setShown(true);
        }
      }}
      role={shown ? undefined : 'button'}
      tabIndex={shown ? undefined : 0}
      aria-label={shown ? undefined : 'Spoiler escondido. Aperte Enter para mostrar.'}
    >
      <span aria-hidden={!shown}>{children}</span>
    </span>
  );
}

// "@nome" → id da pessoa. O índice só é refeito quando a lista de usuários muda.
let indexed: Record<ID, PublicUser> | null = null;
const byName = new Map<string, ID>();
export function userIdByName(users: Record<ID, PublicUser>, name: string): ID | undefined {
  if (users !== indexed) {
    byName.clear();
    for (const u of Object.values(users)) byName.set(u.username.toLowerCase(), u.id);
    indexed = users;
  }
  return byName.get(name.toLowerCase());
}

function UserMention({ raw, me, serverId }: { raw: string; me?: string; serverId?: ID | null }) {
  // "@kayan." no fim da frase: o ponto é pontuação
  const name = raw.slice(1);
  const trimmed = name.replace(/\.+$/, '');
  const user = useStore((s) => {
    const id = userIdByName(s.users, name) ?? (trimmed.length >= 3 ? userIdByName(s.users, trimmed) : undefined);
    return id ? s.users[id] : undefined;
  });
  const label = useStore((s) => (user ? nameOf(s, user.id, serverId) : ''));
  if (!user) return <span className="md-mention">{raw}</span>;
  const rest = name.length > user.username.length ? name.slice(user.username.length) : '';
  const mine = me && user.username.toLowerCase() === me.toLowerCase();
  return (
    <>
      <button
        type="button"
        className={`md-mention is-user${mine ? ' is-me' : ''}`}
        style={{ '--mc': user.accent } as CSSProperties}
        title={`@${user.username}`}
        onClick={() => openModal({ kind: 'profile', userId: user.id })}
      >
        @{label}
      </button>
      {rest}
    </>
  );
}

function RoleMention({ id, serverId, pinged }: { id: ID; serverId?: ID | null; pinged: boolean }) {
  const role = useStore((s) => (serverId ? s.servers[serverId]?.roles?.find((r) => r.id === id) : undefined));
  const mine = useStore((s) => Boolean(serverId && s.me && s.members[serverId]?.[s.me.id]?.roles?.includes(id)));
  if (!role) return <span className="md-mention is-gone">@cargo apagado</span>;
  const open = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    openMenu({ x: r.left, y: r.bottom + 4, kind: 'role', id, serverId: serverId ?? undefined, anchored: true });
  };
  return (
    <button
      type="button"
      className={`md-mention is-role${pinged && mine ? ' is-me' : ''}${pinged ? '' : ' is-quiet'}`}
      style={role.color ? ({ '--mc': role.color } as CSSProperties) : undefined}
      onClick={open}
      title={pinged ? `Chamou quem tem o cargo ${role.name}` : `Cargo ${role.name} (não chamou ninguém)`}
    >
      @{role.name}
    </button>
  );
}

function inline(text: string, opts: MdOptions, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index!;
    if (idx > last) out.push(text.slice(last, idx));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (m[1]) out.push(<code key={key} className="md-code">{tok.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{inline(tok.slice(2, -2), opts, key)}</strong>);
    else if (m[3]) out.push(<em key={key}>{inline(tok.slice(1, -1), opts, key)}</em>);
    else if (m[4]) out.push(<s key={key}>{inline(tok.slice(2, -2), opts, key)}</s>);
    else if (m[5]) out.push(<Spoiler key={key}>{inline(tok.slice(2, -2), opts, key)}</Spoiler>);
    else if (m[6])
      out.push(
        <a key={key} href={tok} target="_blank" rel="noreferrer noopener" onClick={tok.includes('/convite/') ? (e) => openInviteHere(e, tok) : undefined}>
          {tok}
        </a>,
      );
    else if (m[7]) {
      const id = tok.slice(3, -1);
      out.push(<RoleMention key={key} id={id} serverId={opts.serverId} pinged={Boolean(opts.mentions?.roles.includes(id))} />);
    } else if (m[8]) {
      const all = tok.slice(1).toLowerCase() === 'todos';
      const pinged = all ? opts.mentions?.everyone : opts.mentions?.online;
      out.push(
        pinged ? (
          <span key={key} className="md-mention is-all is-me" title={all ? 'Chamou todo mundo do servidor' : 'Chamou quem estava no ar'}>
            {tok}
          </span>
        ) : (
          tok
        ),
      );
    } else if (m[9]) out.push(<UserMention key={key} raw={tok} me={opts.me} serverId={opts.serverId} />);
    last = idx + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Linha que vira um bloco: título, item de lista ou citação. */
function blockOf(line: string): { tag: 'span' | 'strong'; cls: string; text: string } | null {
  const title = /^(#{1,3})\s+(\S.*)$/.exec(line);
  if (title) return { tag: 'strong', cls: `md-title is-${title[1].length}`, text: title[2].replace(/\s+#+\s*$/, '') };
  const item = /^(\s{0,6})[-*]\s+(\S.*)$/.exec(line);
  if (item) return { tag: 'span', cls: `md-item${item[1].length >= 2 ? ' is-deep' : ''}`, text: item[2] };
  if (line.startsWith('> ')) return { tag: 'span', cls: 'md-quote', text: line.slice(2) };
  return null;
}

export function renderMarkdown(text: string, options?: string | MdOptions): ReactNode {
  const opts: MdOptions = typeof options === 'string' ? { me: options } : (options ?? {});
  const parts = text.split(/```(?:[a-z0-9+-]*\n)?([\s\S]*?)```/gi);
  return parts.map((part, i) => {
    if (i % 2 === 1) return <pre key={i} className="md-pre">{part.replace(/\n$/, '')}</pre>;
    const lines = part.split('\n');
    return (
      <Fragment key={i}>
        {lines.map((line, j) => {
          const block = blockOf(line);
          const content = inline(block ? block.text : line, opts, `${i}-${j}`);
          return (
            <Fragment key={j}>
              {block ? <block.tag className={block.cls}>{content}</block.tag> : content}
              {j < lines.length - 1 && !block && <br />}
            </Fragment>
          );
        })}
      </Fragment>
    );
  });
}

export { mentionsMe } from '../../lib/perms.ts';
