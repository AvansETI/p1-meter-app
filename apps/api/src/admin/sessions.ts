import { randomBytes } from 'node:crypto';

export const ADMIN_COOKIE = 'p1_admin';
export const ADMIN_PATH = '/api/v1/admin';
export const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;

/** Admin sessions kept in memory: a restart logs the administrator out (design §3). */
export class AdminSessions {
  private readonly tokens = new Map<string, number>();

  constructor(
    private readonly ttlMs = ADMIN_SESSION_MS,
    private readonly now: () => number = Date.now,
  ) {}

  create(): string {
    const token = randomBytes(32).toString('base64url');
    this.tokens.set(token, this.now() + this.ttlMs);
    return token;
  }

  isValid(token: string | undefined): boolean {
    if (!token) return false;
    const expires = this.tokens.get(token);
    if (expires === undefined) return false;
    if (expires <= this.now()) {
      this.tokens.delete(token);
      return false;
    }
    return true;
  }

  delete(token: string | undefined): void {
    if (token) this.tokens.delete(token);
  }
}

/** Reads one cookie from the `Cookie` header (no cookie plugin needed). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(';') ?? []) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean, maxAgeSec: number): string {
  return [
    `${ADMIN_COOKIE}=${token}`,
    `Path=${ADMIN_PATH}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
