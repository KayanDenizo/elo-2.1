// ============================================================================
// Versões do app publicadas neste servidor.
//
// `npm run release:win` gera o instalador + latest.yml e copia para
// server/updates/. O app de cada pessoa lê <servidor>/updates/latest.yml
// (electron-updater) e se atualiza sozinho. Quando o latest.yml muda, quem
// está com o app aberto fica sabendo na hora (evento app.update).
// ============================================================================

import { existsSync, mkdirSync, readFileSync, watch } from 'node:fs';
import { join } from 'node:path';

/** Lê só a linha "version: x.y.z" do latest.yml — não precisa de parser de YAML. */
export function readLatestVersion(dir: string): string | null {
  try {
    const yml = readFileSync(join(dir, 'latest.yml'), 'utf8');
    const m = /^version:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+[^\s'"]*)/m.exec(yml);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Observa a pasta e avisa quando a versão publicada muda. */
export function watchLatest(dir: string, onChange: (version: string) => void) {
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  } catch {
    return () => {};
  }
  let current = readLatestVersion(dir);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: ReturnType<typeof watch> | null = null;
  try {
    watcher = watch(dir, () => {
      // O instalador é copiado antes do yml; espera a cópia assentar.
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const next = readLatestVersion(dir);
        if (next && next !== current) {
          current = next;
          onChange(next);
        }
      }, 1500);
    });
    watcher.on('error', () => {});
  } catch {}
  return () => {
    if (timer) clearTimeout(timer);
    watcher?.close();
  };
}
