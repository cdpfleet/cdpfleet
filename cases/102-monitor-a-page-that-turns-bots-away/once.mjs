// Case 102, run once (not per language): two monitors on the same public marketplace search, one plain and one with
// Best coverage, checked a few times one after another (single-threaded: one check of the site at a time). Per check:
// the status, the error, seconds from asking to the answer, the residential megabytes the account used (read 90 s
// later, metering trails), and for the Best monitor `last_coverage`. Then the change history, and both monitors are
// deleted. Writes once.json. env (cases/.env): CDPFLEET_DEDICATED_API_KEY (dedicated plan, 2+ threads).
import { readFileSync, writeFileSync } from 'node:fs';

const env = readFileSync(new URL('../.env', import.meta.url), 'utf8');
const KEY = (env.match(/^CDPFLEET_DEDICATED_API_KEY=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, '');
const API = 'https://cdpfleet.com';
const H = { 'x-api-key': KEY, 'content-type': 'application/json' };
const URL_ = 'https://www.etsy.com/search?q=desk%20lamp';
const ROUNDS = Number(process.argv[2] || 3);
const GAP_MIN = Number(process.argv[3] || 15);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, path, body) => {
  const res = await fetch(`${API}${path}`, { method, headers: body ? H : { 'x-api-key': KEY }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
};
const usedMb = async () => {
  const b = await api('GET', '/v1/me/proxy-balance');
  return (b.used_today || []).reduce((s, t) => s + t.bytes, 0) / 1e6;
};
const file = new URL('./once.json', import.meta.url);
const out = { url: URL_, started_at: new Date().toISOString(), monitors: {}, checks: [], changes: {} };
const save = () => writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);

// The same page, the same text, every hour; Best coverage on one of them.
const body = { url: URL_, format: 'text', every: '1h' };
const plain = await api('POST', '/v1/monitors', body);
const best = await api('POST', '/v1/monitors', { ...body, browser: 'best', active: false });
out.monitors = { plain: plain.monitor_id, best: best.monitor_id };
const ids = { plain: plain.monitor_id, best: best.monitor_id };
// A new monitor checks right away (the plain one's first check); the Best one starts paused until its turn.
try {
  for (let round = 1; round <= ROUNDS; round++) {
    if (round > 1) await sleep(GAP_MIN * 60000);
    for (const which of ['plain', 'best']) {
      const id = ids[which];
      const before = await api('GET', `/v1/monitors/${id}`);
      const mb0 = await usedMb();
      const t0 = Date.now();
      if (which === 'best' && round === 1) await api('PATCH', `/v1/monitors/${id}`, { active: true });
      if (!(which === 'plain' && round === 1 && before.checks === 0)) await api('POST', `/v1/monitors/${id}/run`);
      let m = before;
      while (m.checks === before.checks && Date.now() - t0 < 20 * 60000) { await sleep(10000); m = await api('GET', `/v1/monitors/${id}`); }
      const seconds = Math.round((Date.now() - t0) / 1000);
      await sleep(90000);
      const mb = Math.round((await usedMb() - mb0) * 100) / 100;
      const c = m.last_coverage;
      out.checks.push({
        round, monitor: which, at: m.last_run_at, status: m.last_status, error: m.last_error, seconds, resi_mb: mb,
        ...(c ? { coverage: { recipe: c.recipe, name: c.name, engine: c.engine, attempt: c.attempt, tried_first: c.tried_first, learned: c.learned, reach_seconds: c.reach_seconds, attempts: (c.attempts || []).map((a) => ({ recipe: a.recipe, outcome: a.outcome, where: a.where, http_status: a.http_status, block: a.block?.vendor || null, seconds: a.seconds })) } } : {}),
      });
      console.log(JSON.stringify(out.checks.at(-1)));
      save();
    }
  }
  for (const [which, id] of Object.entries(ids)) {
    const list = (await api('GET', `/v1/monitors/${id}/changes`)).changes || [];
    out.changes[which] = [];
    for (const ch of list) {
      const full = await api('GET', `/v1/monitors/${id}/changes/${ch.change_id}`);
      const lines = String(full.diff || '').split('\n').filter((l) => /^[+-][^+-]/.test(l));
      out.changes[which].push({ at: full.created_at || ch.created_at, added: full.added, removed: full.removed, sample: lines.slice(0, 12).map((l) => l.slice(0, 160)) });
    }
  }
} finally {
  for (const id of Object.values(ids)) await api('DELETE', `/v1/monitors/${id}`).catch((e) => console.error(e.message));
  out.finished_at = new Date().toISOString();
  save();
}
