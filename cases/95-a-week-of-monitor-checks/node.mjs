// Node.js 18+, no packages. env: CDPFLEET_API_KEY (a paid plan: monitors aren't on Community)
const KEY = process.env.CDPFLEET_API_KEY;
const API = 'https://cdpfleet.com';
const LIVE_PAGE = 'https://api.coinbase.com/v2/prices/BTC-USD/spot'; // a public price that moves every few seconds
const MAX_RUNS = 4; // checks to trigger at most in the live part while waiting for a change
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'x-api-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

// Every change a monitor recorded, oldest first (the API pages newest first, 200 at a time).
async function allChanges(id) {
  const out = [];
  for (let cursor = null; ;) {
    const q = `?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const page = (await api('GET', `/v1/monitors/${id}/changes${q}`)).json;
    out.push(...page.changes);
    if (page.changes.length < 200) return out.reverse();
    cursor = page.next_cursor;
  }
}

// The lines a change added, on one line: what the page said after it.
const added = (preview) => preview.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'))
  .map((l) => l.slice(1).trim()).join(' | ').slice(0, 120);

const out = {};

// 1. The report: every monitor on the account, what it checked and what it caught.
const monitors = (await api('GET', '/v1/monitors')).json.monitors;
out.week = { monitors: [] };
for (const m of monitors) {
  const changes = await allChanges(m.monitor_id);
  const perDay = {};
  for (const c of changes) perDay[c.at.slice(0, 10)] = (perDay[c.at.slice(0, 10)] || 0) + 1;
  const hours = (Date.parse(m.last_run_at) - Date.parse(m.created_at)) / 3600000;
  out.week.monitors.push({
    url: m.url, selector: m.selector, every: m.every, created_at: m.created_at,
    hours_watched: r1(hours), checks: m.checks, changes: m.changes, changes_listed: changes.length,
    changes_per_day: perDay, last_status: m.last_status, last_error: m.last_error,
    first_change: changes[0] ? { at: changes[0].at, added: added(changes[0].preview) } : null,
    last_change: changes.length ? { at: changes.at(-1).at, added: added(changes.at(-1).preview) } : null,
  });
}

// What the checks cost: each one is a function:scrape session in the account's history.
if (monitors.length) {
  const from = monitors.map((m) => m.created_at).sort()[0];
  // up to a minute after the monitors' latest check, so checks run by hand afterwards don't count
  let to = new Date(Math.max(...monitors.map((m) => Date.parse(m.last_run_at))) + 60000).toISOString();
  const sessions = [];
  for (;;) {
    const page = (await api('GET', `/v1/me/sessions?from=${from}&to=${to}&limit=1000`)).json.sessions;
    sessions.push(...page);
    if (page.length < 1000) break;
    to = page.at(-1).started_at; // newest first: continue before the oldest one
  }
  const scrapes = sessions.filter((s) => s.engine === 'function:scrape' && s.ended_at);
  const ends = {};
  for (const s of scrapes) ends[s.end_reason] = (ends[s.end_reason] || 0) + 1;
  const threadSeconds = scrapes.reduce((t, s) => t + ((Date.parse(s.ended_at) - Date.parse(s.started_at)) / 1000) * s.weight, 0);
  out.week.billing = {
    from, scrape_sessions: scrapes.length, end_reasons: ends,
    thread_seconds: Math.round(threadSeconds), thread_seconds_per_check: scrapes.length ? r1(threadSeconds / scrapes.length) : null,
  };
}

// 2. Live: a fresh monitor on a page that moves, checked by hand until it reports a change, then deleted.
const created = await api('POST', '/v1/monitors', { url: LIVE_PAGE, format: 'text', every: '1h' });
const id = created.json?.monitor_id;
out.live = { create_status: created.status, runs: [] };
try {
  for (let n = 1; n <= MAX_RUNS; n++) {
    const before = (await api('GET', `/v1/monitors/${id}`)).json.checks;
    const run = await api('POST', `/v1/monitors/${id}/run`);
    const t0 = Date.now();
    let m;
    do { await sleep(500); m = (await api('GET', `/v1/monitors/${id}`)).json; } while (m.checks === before && Date.now() - t0 < 90000);
    out.live.runs.push({ n, run_status: run.status, status: m.last_status, error: m.last_error, seconds: r1((Date.now() - t0) / 1000) });
    if (m.last_status === 'changed') break;
    await sleep(5000);
  }
  const changes = await allChanges(id);
  out.live.changes = changes.length;
  out.live.change_added = changes[0] ? added(changes[0].preview).replace(/[0-9]/g, '0') : null; // the price itself varies
} finally {
  const del = await api('DELETE', `/v1/monitors/${id}`);
  out.live.deleted = { status: del.status, get_after: (await api('GET', `/v1/monitors/${id}`)).status };
}

out.measured_at = new Date().toISOString().slice(0, 10);
console.log(JSON.stringify(out, null, 2));
