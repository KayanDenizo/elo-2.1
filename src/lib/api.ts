import type { ApiError as ApiErrorBody } from '../../shared/protocol.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;
  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.message || 'Não deu certo. Tente de novo.');
    this.status = status;
    this.code = body.error || 'unknown';
    this.field = body.field;
  }
}

let baseUrl = '';
let authToken: string | null = null;
let onUnauthorized: () => void = () => {};

export function configureApi(opts: { baseUrl?: string; token?: string | null; onUnauthorized?: () => void }) {
  if (opts.baseUrl !== undefined) baseUrl = opts.baseUrl.replace(/\/+$/, '');
  if (opts.token !== undefined) authToken = opts.token;
  if (opts.onUnauthorized) onUnauthorized = opts.onUnauthorized;
}

/**
 * Upload de bytes crus com progresso (fetch não informa progresso de envio).
 * Mesmo tratamento de erro do api().
 */
export function apiUpload<T>(path: string, body: Blob, onProgress?: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${baseUrl}/api${path}`);
    if (authToken) xhr.setRequestHeader('authorization', `Bearer ${authToken}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new ApiError(0, { error: 'network', message: 'O envio caiu. Tente de novo.' }));
    xhr.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else {
        if (xhr.status === 401) onUnauthorized();
        reject(new ApiError(xhr.status, data));
      }
    };
    xhr.send(body);
  });
}

export function apiBase() {
  return baseUrl;
}

/** O endereço do servidor da Sintonia (para links que vão para fora, como o de convite). */
export function publicOrigin() {
  try {
    return new URL(baseUrl || location.href).origin;
  } catch {
    return location.origin;
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, { error: 'network', message: 'Sem resposta do servidor. Ele está no ar?' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && authToken && !path.startsWith('/auth/')) onUnauthorized();
    throw new ApiError(res.status, data);
  }
  return data as T;
}

/** Normaliza o que a pessoa digita: "meupc:3000" → "http://meupc:3000". */
export function normalizeServerUrl(input: string): string {
  let url = input.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = (/^(localhost|127\.|192\.168\.|10\.)/.test(url) ? 'http://' : 'https://') + url;
  return url.replace(/\/+$/, '');
}

export async function probeServer(url: string): Promise<{ ok: boolean; registration?: boolean }> {
  try {
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    return { ok: data?.app === 'elo', registration: data?.registration };
  } catch {
    return { ok: false };
  }
}
