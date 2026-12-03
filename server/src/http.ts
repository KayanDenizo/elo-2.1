// O que as rotas da API têm em comum: erro com mensagem, corpo validado, IP.
import type { Context } from 'hono';
import type { z } from 'zod';
import { config } from './config.ts';
import type { UserRow } from './db.ts';

export type Env = { Variables: { user: UserRow; tokenHash: string } };

export class HttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 | 503;
  readonly code: string;
  readonly field?: string;
  constructor(status: HttpError['status'], code: string, message: string, field?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export const fail = (status: HttpError['status'], code: string, message: string, field?: string): never => {
  throw new HttpError(status, code, message, field);
};

export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    fail(400, 'bad_json', 'Corpo da requisição inválido.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    fail(400, 'invalid', issue?.message || 'Dados inválidos.', issue?.path.join('.') || undefined);
  }
  return parsed.data as z.infer<T>;
}

/**
 * De quem é a requisição, para os limites por IP. O X-Forwarded-For pode vir
 * escrito por quem pede; na Fly, o Fly-Client-IP é posto pelo proxy dela.
 */
export function clientKey(c: Context) {
  if (config.onFly) return c.req.header('fly-client-ip') || 'fly';
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.env?.incoming?.socket?.remoteAddress || 'local';
}
