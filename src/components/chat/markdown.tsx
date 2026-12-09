// Markdown mínimo e seguro: gera nós React (nunca innerHTML).
//   ```bloco```  `código`  **negrito**  *itálico*  ~~riscado~~  ||spoiler||
//   links http(s) e @menções.
import { Fragment, useState, type ReactNode } from 'react';

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(\|\|[^|\n]+\|\|)|(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])|(@[a-z0-9_.]{3,24})/gi;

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

function inline(text: string, me: string | undefined, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index!;
    if (idx > last) out.push(text.slice(last, idx));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (m[1]) out.push(<code key={key} className="md-code">{tok.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{inline(tok.slice(2, -2), me, key)}</strong>);
    else if (m[3]) out.push(<em key={key}>{inline(tok.slice(1, -1), me, key)}</em>);
    else if (m[4]) out.push(<s key={key}>{inline(tok.slice(2, -2), me, key)}</s>);
    else if (m[5]) out.push(<Spoiler key={key}>{inline(tok.slice(2, -2), me, key)}</Spoiler>);
    else if (m[6])
      out.push(
        <a key={key} href={tok} target="_blank" rel="noreferrer noopener">
          {tok}
        </a>,
      );
    else if (m[7]) {
      const mine = me && tok.slice(1).toLowerCase() === me.toLowerCase();
      out.push(
        <span key={key} className={`md-mention${mine ? ' is-me' : ''}`}>
          {tok}
        </span>,
      );
    }
    last = idx + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function renderMarkdown(text: string, me?: string): ReactNode {
  const parts = text.split(/```(?:[a-z0-9+-]*\n)?([\s\S]*?)```/gi);
  return parts.map((part, i) => {
    if (i % 2 === 1) return <pre key={i} className="md-pre">{part.replace(/\n$/, '')}</pre>;
    const lines = part.split('\n');
    return (
      <Fragment key={i}>
        {lines.map((line, j) => {
          const quote = line.startsWith('> ');
          const content = inline(quote ? line.slice(2) : line, me, `${i}-${j}`);
          return (
            <Fragment key={j}>
              {quote ? <span className="md-quote">{content}</span> : content}
              {j < lines.length - 1 && !quote && <br />}
            </Fragment>
          );
        })}
      </Fragment>
    );
  });
}

export function mentionsMe(text: string, me: string) {
  return new RegExp(`(^|\\s)@${me.replace(/\./g, '\\.')}(\\b|$)`, 'i').test(text);
}
