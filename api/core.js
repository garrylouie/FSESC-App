// FSESC API core: shared by the Supabase Edge Function (Deno) and the local test harness (Node).
// One request = one transaction under a global advisory lock:
//   lock -> load tables -> run the App2027 rule engine -> write its changes -> commit.
import { createEngine } from './gas_engine.js';
import TYPES from './types.js';

const LOCK_KEY = 7734001;
const ROLES = ['Owner', 'Board', 'Clerk', 'Warehouse', 'Mechanic', 'Operator'];
const LOAD_TABLES = Object.keys(TYPES).filter(t => t !== 'audit_log');

function plainTs(s) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s));
  if (!m) return String(s);
  if (!m[2] || (m[2] === '00' && m[3] === '00' && (!m[4] || m[4] === '00'))) return m[1];
  return m[1] + ' ' + m[2] + ':' + m[3];
}
/** DB JSON row -> the plain values the Sheets edition read back ('' for blank, dates as text). */
function toPlainRow(t, r) {
  const ty = TYPES[t], o = { _rid: Number(r._rid) };
  for (const c of Object.keys(ty)) {
    const v = r[c];
    if (v === null || v === undefined) { o[c] = ''; continue; }
    if (ty[c] === 'timestamp') o[c] = plainTs(v);
    else if (ty[c] === 'numeric') o[c] = Number(v);
    else o[c] = v;
  }
  return o;
}

/* Tables stay cached in this server instance between calls. app_tblver (bumped by triggers on every change,
   including edits made in the Supabase dashboard) says which tables changed; only those are reloaded. */
const CACHE = { tables: {}, ver: {} };
async function loadAll(tx) {
  const [{ v, s }] = await tx.unsafe(`select (select coalesce(json_object_agg(tbl, ver), '{}'::json) from public.app_tblver) as v,
                                             (select coalesce(json_object_agg(prefix, n), '{}'::json) from public.app_seq) as s`);
  const need = LOAD_TABLES.filter(t => !(t in CACHE.tables) || String(CACHE.ver[t]) !== String(v[t] ?? 'none'));
  if (need.length) {
    const q = 'select json_build_object(' + need.map(t => `'${t}', (select coalesce(json_agg(x order by x._rid), '[]'::json) from public."${t}" x)`).join(', ') + ') as d';
    const [{ d }] = await tx.unsafe(q);
    for (const t of need) { CACHE.tables[t] = (d[t] || []).map(r => toPlainRow(t, r)); CACHE.ver[t] = v[t] ?? 'none'; }
  }
  const seq = {};
  for (const k of Object.keys(s || {})) seq[k] = Number(s[k]);
  // the engine changes rows in place, so each call works on its own copy
  return { tables: structuredClone(CACHE.tables), seq, reloaded: need.length };
}

async function flush(tx, eng) {
  for (const op of eng.ops) {
    const ty = TYPES[op.table], cols = Object.keys(op.values);
    if (op.op === 'ins') {
      const names = (op.rid != null ? ['_rid'] : []).concat(cols);
      const vals = (op.rid != null ? [String(op.rid)] : []).concat(cols.map(c => op.values[c]));
      const ph = names.map((c, i) => `$${i + 1}::text::${c === '_rid' ? 'bigint' : ty[c]}`);   // send text, let Postgres cast (driver type serializers mangle strings)
      await tx.unsafe(`insert into public."${op.table}" (${names.map(c => `"${c}"`).join(', ')}) values (${ph.join(', ')})`, vals);
    } else {
      const sets = cols.map((c, i) => `"${c}" = $${i + 1}::text::${ty[c]}`);
      await tx.unsafe(`update public."${op.table}" set ${sets.join(', ')} where _rid = $${cols.length + 1}::text::bigint`,
        cols.map(c => op.values[c]).concat([String(op.rid)]));
    }
  }
  for (const [prefix, n] of Object.entries(eng.seqDirty))
    await tx.unsafe('insert into public.app_seq (prefix, n) values ($1, $2::text::bigint) on conflict (prefix) do update set n = excluded.n', [prefix, String(n)]);
}

function manilaNow() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function tempPassword() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const b = new Uint32Array(12); crypto.getRandomValues(b);
  return Array.from(b, x => a[x % a.length]).join('');
}
async function auditRow(tx, username, action, table, recordId, field, oldV, newV) {
  await tx.unsafe(`insert into public.audit_log (ts, username, action, "table", record_id, field, old_value, new_value)
                   values ($1::text::timestamp, $2, $3, $4, $5, $6, $7, $8)`,
    [manilaNow(), username, action, table, recordId, field || '', oldV == null ? '' : String(oldV), newV == null ? '' : String(newV)]);
}

/* ---------- user management on Supabase Auth (replaces Users.gs PIN logic) ---------- */
async function nativeCall(tx, ctx, me, fn, args) {
  const users = await tx.unsafe('select * from public.users order by _rid');
  const requireOwner = () => { if (!me || me.role !== 'Owner') throw new Error('Your role (' + (me ? me.role : 'none') + ') cannot do this.'); };

  if (fn === 'loginDone') {   // after Supabase sign-in: record last login
    await tx.unsafe('update public.users set last_login = $1::text::timestamp where _rid = $2::text::bigint', [manilaNow(), String(me._rid)]);
    await auditRow(tx, me.username, 'login', 'users', me.user_id);
    return { ok: true };
  }
  if (fn === 'passwordChanged') {
    await tx.unsafe('update public.users set must_change_pin = false where _rid = $1::text::bigint', [String(me._rid)]);
    await auditRow(tx, me.username, 'pin_change', 'users', me.user_id);
    return { ok: true };
  }
  if (fn === 'listUsers') {
    requireOwner();
    return users.map(u => ({ user_id: u.user_id, username: u.username, full_name: u.full_name, role: u.role, email: u.email,
      operator_id: u.operator_id || '', active: u.active === true, must_change_pin: u.must_change_pin === true, locked: false,
      last_login: u.last_login ? plainTs(u.last_login instanceof Date ? u.last_login.toISOString() : u.last_login) : '' }));
  }
  if (fn === 'saveUser') {
    requireOwner();
    const d = args[1] || {}, errors = [];
    const username = String(d.username || '').trim().toLowerCase();
    const email = String(d.email || '').trim().toLowerCase();
    const full = String(d.full_name || '').trim(), role = String(d.role || '');
    let opId = String(d.operator_id || '').trim();
    const active = d.active !== false;
    const existing = d.user_id ? users.find(u => u.user_id === d.user_id) : null;
    if (d.user_id && !existing) throw new Error('User not found.');
    if (!/^[a-z0-9._]{3,20}$/.test(username)) errors.push('Username: 3–20 letters/numbers, no spaces.');
    if (users.some(u => String(u.username).toLowerCase() === username && (!existing || u.user_id !== existing.user_id))) errors.push('Username already taken.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push('Enter a valid email (used to log in).');
    if (users.some(u => String(u.email || '').toLowerCase() === email && (!existing || u.user_id !== existing.user_id))) errors.push('Email already used by another user.');
    if (full.length < 3) errors.push('Enter the full name.');
    if (!ROLES.includes(role)) errors.push('Choose a role.');
    if (role === 'Operator') {
      const ops = (await tx.unsafe('select operator_id from public.operators')).map(o => o.operator_id);
      if (!ops.includes(opId)) errors.push('Operator logins must be linked to an operator.');
      else if (users.some(u => u.operator_id === opId && u.active === true && (!existing || u.user_id !== existing.user_id))) errors.push('That operator already has a login.');
    } else opId = '';
    if (existing && existing.user_id === me.user_id && (role !== 'Owner' || !active)) errors.push('You cannot remove your own Owner access.');
    if (errors.length) return { ok: false, errors };

    if (existing) {
      if (email !== String(existing.email || '').toLowerCase() && existing.auth_uid) await ctx.admin.updateUser(existing.auth_uid, { email });
      if (existing.auth_uid) await ctx.admin.updateUser(existing.auth_uid, { ban_duration: active ? 'none' : '876000h' });
      const ch = { username, email, full_name: full, role, operator_id: opId || null, active };
      for (const [k, v] of Object.entries(ch)) {
        const old = existing[k] == null ? '' : existing[k];
        if (String(old) === String(v == null ? '' : v)) continue;
        await tx.unsafe(`update public.users set "${k}" = $1::text::${k === 'active' ? 'boolean' : 'text'} where _rid = $2::text::bigint`, [v == null ? null : String(v), String(existing._rid)]);
        await auditRow(tx, me.username, 'update', 'users', existing.user_id, k, old, v);
      }
      return { ok: true, message: 'User ' + username + ' updated.' };
    }
    const max = users.reduce((m, u) => Math.max(m, Number(String(u.user_id).slice(1)) || 0), 0);
    const id = 'U' + ('00' + (max + 1)).slice(-3), pw = tempPassword();
    const uid = await ctx.admin.createUser(email, pw);
    await tx.unsafe(`insert into public.users (user_id, username, full_name, role, operator_id, email, auth_uid, must_change_pin, active, failed_attempts, created_at)
                     values ($1, $2, $3, $4, $5, $6, $7::text::uuid, true, true, 0, $8::text::timestamp)`,
      [id, username, full, role, opId || null, email, uid, manilaNow()]);
    await auditRow(tx, me.username, 'create', 'users', id, 'role', '', role);
    return { ok: true, message: 'User ' + username + ' created.', tempPin: pw };
  }
  if (fn === 'resetUserPin') {
    requireOwner();
    const u = users.find(x => x.user_id === args[1]);
    if (!u) throw new Error('User not found.');
    if (!u.auth_uid) throw new Error('This user has no login yet.');
    const pw = tempPassword();
    await ctx.admin.updateUser(u.auth_uid, { password: pw });
    await tx.unsafe('update public.users set must_change_pin = true where _rid = $1::text::bigint', [String(u._rid)]);
    await auditRow(tx, me.username, 'pin_change', 'users', u.user_id);
    return { ok: true, message: 'Password reset for ' + u.username + '.', tempPin: pw };
  }
  return undefined;
}
const NATIVE = ['loginDone', 'passwordChanged', 'listUsers', 'saveUser', 'resetUserPin', 'listVoided', 'deleteVoided'];

/* ---------- permanent delete of VOIDED records (Owner / Board). A full copy goes to audit_log. ---------- */
const DELETABLE = {
  expenses:             { id: 'expense_id', label: 'Expenses', show: ['date', 'category', 'description', 'amount', 'void_reason'] },
  shift_logs:           { id: 'prod_id', label: 'Shift logs', children: [['activities', 'prod_id']], show: ['date', 'unit_no', 'shift', 'void_reason'] },
  work_orders:          { id: 'wo_id', label: 'Work orders', show: ['unit_no', 'wo_type', 'problem', 'void_reason'] },
  invoices:             { id: 'invoice_id', label: 'Invoices', children: [['invoice_lines', 'invoice_id']], show: ['period_key', 'invoice_no', 'net', 'void_reason'] },
  collections:          { id: 'coll_id', label: 'Collections', show: ['date', 'amount', 'ref_no', 'void_reason'] },
  loan_payments:        { id: 'pay_id', label: 'Loan payments', show: ['loan_id', 'date', 'amount', 'void_reason'] },
  advance_liquidations: { id: 'liq_id', label: 'Advance liquidations', show: ['expense_id', 'date', 'amount', 'void_reason'] },
  loans:                { id: 'loan_id', label: 'Loans', show: ['lender', 'date_borrowed', 'principal', 'void_reason'] },
  attendance:           { id: 'att_id', label: 'Attendance', show: ['date', 'operator_id', 'attendance', 'void_reason'] },
  incentives:           { id: 'inc_id', label: 'Incentives', show: ['period_key', 'name', 'amount', 'void_reason'] }
};
async function blockers(tx, table, id) {
  const q = async (s, p) => (await tx.unsafe(s, p)).map(r => r.x);
  if (table === 'expenses') return [].concat(
    await q('select pay_id as x from public.loan_payments where expense_id = $1', [id]),
    await q('select liq_id as x from public.advance_liquidations where expense_id = $1', [id]),
    await q("select wo_id as x from public.work_orders where coalesce(void, false) = false and (',' || coalesce(expense_ids, '') || ',') like '%,' || $1 || ',%'", [id]));
  if (table === 'invoices') return q('select coll_id as x from public.collections where invoice_id = $1', [id]);
  if (table === 'loans') return q('select pay_id as x from public.loan_payments where loan_id = $1', [id]);
  return [];
}
async function deleteNative(tx, me, fn, args) {
  if (!me || (me.role !== 'Owner' && me.role !== 'Board')) throw new Error('Only the Owner or the Board can delete records.');
  if (fn === 'listVoided') {
    const t = args[1];
    if (!t) return Object.keys(DELETABLE).map(k => ({ table: k, label: DELETABLE[k].label }));
    const c = DELETABLE[t]; if (!c) throw new Error('Not a deletable table.');
    const rows = await tx.unsafe(`select * from public."${t}" where void = true order by _rid desc limit 300`);
    return rows.map(r => { const o = { id: r[c.id], voided_by: r.voided_by || '', voided_at: r.voided_at ? String(plainTs(r.voided_at instanceof Date ? r.voided_at.toISOString() : r.voided_at)) : '' };
      c.show.forEach(k => { const v = r[k]; o[k] = v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : v; }); return o; });
  }
  const t = args[1], id = String(args[2] || ''), reason = String(args[3] || '').trim();
  const c = DELETABLE[t]; if (!c) throw new Error('Not a deletable table.');
  if (reason.length < 5) throw new Error('Give a reason for deleting (at least 5 characters).');
  const rows = await tx.unsafe(`select * from public."${t}" where "${c.id}" = $1`, [id]);
  if (!rows.length) throw new Error(id + ' not found.');
  if (rows.some(r => r.void !== true)) throw new Error(id + ' is not voided. Void it first (that checks linked records), then delete.');
  const b = await blockers(tx, t, id);
  if (b.length) throw new Error(id + ' is still linked to ' + b.join(', ') + '. Void and delete those first.');
  const snap = { row: rows };
  for (const [ct, col] of (c.children || [])) snap[ct] = await tx.unsafe(`select * from public."${ct}" where "${col}" = $1`, [id]);
  for (const [ct, col] of (c.children || [])) await tx.unsafe(`delete from public."${ct}" where "${col}" = $1`, [id]);
  await tx.unsafe(`delete from public."${t}" where "${c.id}" = $1`, [id]);
  await auditRow(tx, me.username, 'delete', t, id, 'reason: ' + reason, JSON.stringify(snap), '');
  return { ok: true, message: id + ' deleted permanently. A copy is kept in the audit log.' };
}

/** First run only: create the Owner login when the users table is empty (needs the setup code). */
async function setupOwner(tx, ctx, d) {
  const [{ n }] = await tx.unsafe('select count(*)::int as n from public.users');
  if (n > 0) throw new Error('Setup is already done. Log in instead.');
  const code = await tx.unsafe("select value from public.app_private where key = 'setup_code'");
  if (!code.length || !code[0].value || String(d.setup_code || '').trim() !== code[0].value) throw new Error('Setup code is wrong.');
  const email = String(d.email || '').trim().toLowerCase(), full = String(d.full_name || '').trim();
  const username = String(d.username || '').trim().toLowerCase(), pw = String(d.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email.');
  if (!/^[a-z0-9._]{3,20}$/.test(username)) throw new Error('Username: 3–20 letters/numbers, no spaces.');
  if (full.length < 3) throw new Error('Enter your full name.');
  if (pw.length < 10) throw new Error('Password: at least 10 characters.');
  const uid = await ctx.admin.createUser(email, pw);
  await tx.unsafe(`insert into public.users (user_id, username, full_name, role, email, auth_uid, must_change_pin, active, failed_attempts, created_at)
                   values ('U001', $1, $2, 'Owner', $3, $4::text::uuid, false, true, 0, $5::text::timestamp)`, [username, full, email, uid, manilaNow()]);
  await tx.unsafe("delete from public.app_private where key = 'setup_code'");
  await auditRow(tx, username, 'create', 'users', 'U001', 'role', '', 'Owner');
  return { ok: true, message: 'Owner login created. Log in with your email and password.' };
}

/**
 * ctx = { sql, authUid (verified Supabase user id or null), admin: { createUser(email, pw) -> uid, updateUser(uid, attrs) },
 *         fixedNow? (tests), cronSecret? }
 * returns { status, body }
 */
const WRITE_RE = /^(save|void|approve|verify|issue|prepare|rebuild|finalize|import|post|lock|daily|return|delete|reconcile|complete|reset|setup|login|password|liquidate|close|reopen|unlock|cancel|reject|record|apply|set|add|remove|update|mark|generate)/i;
const READ_NATIVE = ['listUsers', 'listVoided'];
class NeedsExclusive extends Error {}

/* Every reply carries the data version (sum of table versions, read in the same transaction). The browser keeps a copy
   of each screen with the version it was made at, and opens it from the device without a server call while it is current. */
async function run(ctx, fn, args, exclusive) {
  return ctx.sql.begin(async tx => {
    const result = await runIn(tx, ctx, fn, args, exclusive);
    const [{ dv }] = await tx.unsafe('select coalesce(sum(ver), 0)::text as dv from public.app_tblver');
    return { result, dv };
  });
}
async function runIn(tx, ctx, fn, args, exclusive) {
  {
    // Saves take the lock alone; reads share it, so several screens can load at the same time.
    await tx.unsafe(exclusive ? `select pg_advisory_xact_lock(${LOCK_KEY})` : `select pg_advisory_xact_lock_shared(${LOCK_KEY})`);
    if (fn === 'ping') { const r = await loadAll(tx); return { ok: true, reloaded: r.reloaded }; }
    if (fn === 'setupStatus') {
      const [{ n }] = await tx.unsafe('select count(*)::int as n from public.users');
      return { needsSetup: n === 0 };
    }
    if (fn === 'setupOwner') { if (!exclusive) throw new NeedsExclusive(); return setupOwner(tx, ctx, args[0] || {}); }

    let me = null;
    if (fn === 'dailyGapJob') {
      const s = await tx.unsafe("select value from public.app_private where key = 'cron_secret'");
      if (!s.length || !ctx.cronSecret || ctx.cronSecret !== s[0].value) throw new Error('Not allowed.');
    } else {
      if (!ctx.authUid) throw new Error('SESSION_EXPIRED');
      const u = await tx.unsafe('select * from public.users where auth_uid = $1::text::uuid', [ctx.authUid]);
      if (!u.length) throw new Error('This login is not linked to an FSESC user. Ask the Owner.');
      if (u[0].active !== true) throw new Error('This user is inactive. Ask the Owner.');
      me = u[0];
    }
    if (fn === 'dataVersion') return null;            // only the version, sent with every reply
    if (fn === 'listVoided' || fn === 'deleteVoided') {
      if (fn === 'deleteVoided' && !exclusive) throw new NeedsExclusive();
      return deleteNative(tx, me, fn, args || []);
    }
    if (NATIVE.includes(fn)) {
      if (!exclusive && !READ_NATIVE.includes(fn)) throw new NeedsExclusive();
      return nativeCall(tx, ctx, me, fn, args || []);
    }

    const { tables, seq } = await loadAll(tx);
    const eng = createEngine({ tables, seq, types: TYPES, fixedNow: ctx.fixedNow,
      me: me && { user_id: me.user_id, username: me.username, full_name: me.full_name, role: me.role, operator_id: me.operator_id || '' } });
    let out = eng.call(fn, args || []);
    if (!exclusive && (eng.ops.length || Object.keys(eng.seqDirty).length)) throw new NeedsExclusive();  // a read that writes: redo alone
    if (fn === 'getBootData' && out && out.user) {
      out.user.must_change_pin = me.must_change_pin === true;
      out.user.email = me.email || '';
    }
    await flush(tx, eng);
    return out === undefined ? null : out;
  }
}

/**
 * ctx = { sql, authUid (verified Supabase user id or null), admin: { createUser(email, pw) -> uid, updateUser(uid, attrs) },
 *         fixedNow? (tests), cronSecret? }
 * returns { status, body }
 */
export async function handle(ctx, fn, args) {
  try {
    let r;
    const exclusive = WRITE_RE.test(fn);
    try { r = await run(ctx, fn, args, exclusive); }
    catch (e) { if (e instanceof NeedsExclusive) r = await run(ctx, fn, args, true); else throw e; }
    return { status: 200, body: { ok: true, result: r.result, dv: r.dv } };
  } catch (e) { if (process.env.FSESC_DEBUG) console.error(e);
    return { status: 200, body: { ok: false, error: (e && e.message) || String(e) } };
  }
}
