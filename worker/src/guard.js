// Small security helpers shared by the cloud helper's routes.

const enc = new TextEncoder();

// Compares a secret in constant time, so the answer time gives no hint of how
// much of a guess was right.
export function sameSecret(given, expected) {
  if (!expected || typeof given !== 'string') return false;
  const a = enc.encode(given);
  const b = enc.encode(expected);
  return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

export const bearer = (req) => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

// Daily allowances per device (YouTube units, AI runs, upload bytes), kept in the
// cache table as "budget:<kind>:<UTC day>:<device>" so no new table is needed.
const day = () => new Date().toISOString().slice(0, 10);
const keyOf = (kind, device) => `budget:${kind}:${day()}:${device}`;

export async function budgetUsed(db, kind, device) {
  const row = await db.prepare('SELECT v FROM cache WHERE k = ?').bind(keyOf(kind, device)).first();
  return Number(row?.v) || 0;
}

export async function budgetSpend(db, kind, device, amount) {
  await db
    .prepare('INSERT INTO cache (k, v, t) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = CAST(CAST(cache.v AS INTEGER) + ?4 AS TEXT), t = ?3')
    .bind(keyOf(kind, device), String(amount), Date.now(), amount)
    .run();
  // Now and then, forget old days.
  if (Math.random() < 0.02) await db.prepare("DELETE FROM cache WHERE k LIKE 'budget:%' AND t < ?").bind(Date.now() - 3 * 86400000).run();
}

// Spends `amount` if it fits in today's `max` for this device; false if not.
export async function withinBudget(db, kind, device, amount, max) {
  if ((await budgetUsed(db, kind, device)) + amount > max) return false;
  await budgetSpend(db, kind, device, amount);
  return true;
}
