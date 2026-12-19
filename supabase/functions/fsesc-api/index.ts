// FSESC API (Supabase Edge Function).
// The rule engine (App2027 logic on Postgres) is loaded from this repo at a pinned commit through jsDelivr.
// Security: the browser only holds the publishable key; every table has RLS with no policies, so data is reachable
// only through this function, which verifies the Supabase login and the user's FSESC role on every call.
import postgres from 'npm:postgres@3.4.5';
import { handle } from 'https://cdn.jsdelivr.net/gh/garrylouie/FSESC-App@f52b796d32ed173f6f6eb33ef8e40edee0f6d97c/api/core.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3, idle_timeout: 20 });
const ALLOWED_ORIGINS = ['https://garrylouie.github.io'];

function cors(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

// Verified logins are remembered for 60 s in this instance (never past the token's own expiry),
// so a burst of calls from one screen checks the login with Supabase Auth only once.
const SEEN = new Map<string, { uid: string; until: number }>();
function tokenExp(token: string): number {
  try { return Number(JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp || 0) * 1000; } catch { return 0; }
}
async function authUid(token: string): Promise<string | null> {
  if (!token || token.split('.').length !== 3 || token === ANON_KEY) return null;
  const now = Date.now(), hit = SEEN.get(token);
  if (hit && hit.until > now) return hit.uid;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) { SEEN.delete(token); return null; }
  const u = await r.json();
  if (!u || !u.id) return null;
  if (SEEN.size > 500) SEEN.clear();
  SEEN.set(token, { uid: String(u.id), until: Math.min(now + 60_000, tokenExp(token) || now + 60_000) });
  return String(u.id);
}

async function authAdmin(path: string, method: string, body: unknown) {
  const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    method, headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j && (j.msg || j.message || j.error_description || j.error)) || `Auth error ${r.status}`);
  return j;
}
const admin = {
  async createUser(email: string, password: string) {
    const u = await authAdmin('users', 'POST', { email, password, email_confirm: true });
    return String(u.id);
  },
  async updateUser(uid: string, attrs: Record<string, unknown>) {
    await authAdmin(`users/${uid}`, 'PUT', attrs);
    return true;
  },
};

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(origin) });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors(origin) });
  let fn = '', args: unknown[] = [];
  try {
    const b = await req.json();
    fn = String(b.fn || ''); args = Array.isArray(b.args) ? b.args : [];
  } catch {
    return Response.json({ ok: false, error: 'Bad request.' }, { headers: cors(origin) });
  }
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const uid = fn === 'dailyGapJob' || fn === 'setupStatus' || fn === 'setupOwner' || fn === 'ping' ? null : await authUid(token);
  const r = await handle({ sql, admin, authUid: uid, cronSecret: req.headers.get('x-cron-secret') || '' }, fn, args);
  return Response.json(r.body, { status: r.status, headers: cors(origin) });
});
