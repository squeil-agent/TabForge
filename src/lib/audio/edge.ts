// Calling the audio edge functions with the signed-in user's session and a real timeout.
import { supabase } from '../supabase.ts';

export class EdgeError extends Error {
  constructor(message: string, readonly status?: number, readonly body?: unknown) {
    super(message);
    this.name = 'EdgeError';
  }
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

export function isCancelled(e: unknown): boolean {
  return e instanceof CancelledError || (e instanceof DOMException && e.name === 'AbortError');
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CancelledError();
}

/** Resolve after `ms`, or reject early with CancelledError when `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new CancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function errorFromResponse(error: unknown): Promise<EdgeError> {
  const ctx = (error as { context?: unknown })?.context;
  if (ctx instanceof Response) {
    let body: unknown = null;
    try {
      body = await ctx.clone().json();
    } catch {
      try {
        body = await ctx.text();
      } catch {
        body = null;
      }
    }
    const msg = (body as { error?: string; message?: string } | null)?.error ?? (body as { message?: string } | null)?.message;
    return new EdgeError(msg || `Request failed (${ctx.status})`, ctx.status, body);
  }
  return new EdgeError(error instanceof Error ? error.message : 'Request failed');
}

/**
 * POST to an edge function. The request is aborted (not just abandoned) after
 * `timeoutMs` or when `signal` aborts.
 */
export async function invokeEdge<T>(name: string, body: unknown, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // functions-js forwards `signal` to fetch; passed through a variable so older
    // typings without the field still compile.
    const options = { body: body as Record<string, unknown>, signal: ctrl.signal };
    const { data, error } = await supabase.functions.invoke(name, options);
    if (error) {
      if (signal?.aborted) throw new CancelledError();
      if (timedOut) throw new EdgeError(`${name} did not answer within ${Math.round(timeoutMs / 1000)} s`, 504);
      throw await errorFromResponse(error);
    }
    return data as T;
  } catch (e) {
    if (signal?.aborted) throw new CancelledError();
    if (timedOut) throw new EdgeError(`${name} did not answer within ${Math.round(timeoutMs / 1000)} s`, 504);
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Reject after `ms` with a readable message; `onTimeout` runs first so callers can stop work. */
export function withTimeout<T>(promise: Promise<T>, ms: number, what: string, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      onTimeout?.();
      reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s and was stopped.`));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
