// Shared edge-function plumbing: CORS, JSON responses and caller identity.
import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.57.4';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

export function preflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response('ok', { headers: corsHeaders }) : null;
}

export interface Caller {
  user: User;
  /** Client acting as the caller: every query is limited by row-level security. */
  db: SupabaseClient;
  /** Service-role client for server-only writes (logs, status). Use sparingly. */
  admin: SupabaseClient;
}

/** Resolve the signed-in caller from the Authorization header, or return a 401 response. */
export async function requireUser(req: Request): Promise<Caller | Response> {
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return json({ error: 'Server is missing Supabase configuration' }, 500);
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return json({ error: 'Sign in first' }, 401);
  const db = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await db.auth.getUser(auth.slice(7));
  if (error || !data.user) return json({ error: 'Your session has expired. Sign in again.' }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  return { user: data.user, db, admin };
}

/** fetch with a hard timeout that actually aborts the request. */
export async function fetchWithTimeout(input: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
