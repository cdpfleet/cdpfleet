// env: CDPFLEET_API_KEY
// Three how-to guides from one API call each (POST /v1/tools/guide): a browser on the fleet does the steps, takes a
// picture a step with the place framed, and answers with the guide as one HTML file and a PowerPoint. The second guide
// names a link by its text where the page has several with that text; the third gives a selector instead.
const KEY = process.env.CDPFLEET_API_KEY;
const GUIDES = [
  {
    url: 'https://en.wikipedia.org/wiki/Web_browser', name: 'Save a Wikipedia article as a PDF',
    steps: [
      { action: 'click', selector: '#vector-page-tools-dropdown-checkbox', say: 'Open the Tools menu' },
      { action: 'click', text: 'Download as PDF' },
      { action: 'wait', value: 1500 },
    ],
  },
  {
    url: 'https://www.python.org/', name: 'Get Python for Windows',
    steps: [
      { action: 'click', selector: '#downloads > a', say: 'Open Downloads' },
      { action: 'click', text: 'Windows' },
    ],
  },
  {
    url: 'https://www.python.org/', name: 'Get Python for Windows',
    steps: [
      { action: 'click', selector: '#downloads > a', say: 'Open Downloads' },
      { action: 'click', selector: 'p a[href="/downloads/windows/"]', say: 'Under "Looking for Python with a different OS?", click Windows' },
      { action: 'wait', value: 1000 },
    ],
  },
];

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`GET ${url} ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const guides = [];
for (const g of GUIDES) {
  const t0 = performance.now();
  const res = await fetch('https://cdpfleet.com/v1/tools/guide', {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'content-type': 'application/json' },
    body: JSON.stringify(g),
  });
  let run = await res.json();
  if (res.status !== 200 && res.status !== 202) throw new Error(`guide ${res.status} ${JSON.stringify(run)}`);
  // A guide that takes longer than 55 s answers 202 "running": ask its run until it's done.
  while (run.status === 'running') run = await (await fetch(`${run.status_url}?wait=55`, { headers: { 'x-api-key': KEY } })).json();
  const seconds = Math.round((performance.now() - t0) / 100) / 10;
  const r = run.result || {};
  const files = r.files || {};
  const out = {
    name: g.name, url: g.url, status: run.status, seconds, ok: r.ok === true,
    failed: r.failed ? { step: r.failed.step, error: r.failed.error, message: r.failed.message } : (r.error ? { step: null, error: r.error, message: r.message } : null),
    steps: (r.steps || []).map((s) => ({ n: s.n, action: s.action, text: s.text, framed: Boolean(s.box), url: s.url, picture_bytes: files[s.picture]?.bytes ?? null })),
    html: null, slides: null,
  };
  // The guide as one HTML file: every picture inside it, nothing loaded from elsewhere.
  if (files.guide) {
    const raw = await bytes(files.guide.url);
    const html = raw.toString('utf8');
    out.html = {
      bytes: raw.length,
      pictures: (html.match(/<img\b/g) || []).length,
      inline_pictures: (html.match(/src="data:image\//g) || []).length,
      outside_loads: (html.match(/src="https?:\/\//g) || []).length,
    };
  }
  // The PowerPoint: a zip with one ppt/slides/slideN.xml per slide.
  if (files['guide-slides']) {
    const pptx = await bytes(files['guide-slides'].url);
    const names = new Set(pptx.toString('latin1').match(/ppt\/slides\/slide\d+\.xml/g) || []);
    out.slides = { bytes: pptx.length, zip: pptx[0] === 0x50 && pptx[1] === 0x4b, slides: names.size };
  }
  guides.push(out);
}
console.log(JSON.stringify({ measured_at: new Date().toISOString(), language: 'node', guides }, null, 2));
