import type { ReactNode } from 'react';

export function Page({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className="settings-title">{title}</h1>
      {lead && <p className="settings-lead">{lead}</p>}
      {children}
    </>
  );
}

export function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="settings-block">
      <header>
        <h2 className="label">{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
