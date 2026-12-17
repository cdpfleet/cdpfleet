// Page tools that check or package one page (cdpfleet.com/docs/functions/page-tools, from accessibility on): their MCP
// tools and how each answer reads as text. tools.js registers them next to the other page tools.

export const CHECK_NAMES = {
  accessibility_check: 'Check accessibility',
  visual_compare: 'Compare two pages visually',
  download_zip: 'Download files as a ZIP',
  page_evidence: 'Keep a dated record of a page',
  consent_check: 'Check cookie consent',
  compare_storage: 'Compare browser storage',
  need_browser: 'Find the simplest way to get a value',
  test_selector: 'Test a selector',
  api_schema: 'Export an observed API schema',
  agent_view: 'See what an agent can read',
  social_preview: 'Preview a shared link',
  ready_for_ai: 'Check readiness for AI',
};

const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}). Nothing was checked.`;
const fileLine = (label, f) => (f ? `\n${label} (kept an hour): ${f.url}` : '');
const list = (items, f, none = '- none') => items.map((x) => `- ${f(x)}`).join('\n') || none;

const TEXT = {
  accessibility: (r, head) => `${head(r)}\n${r.issues.length} problems on ${r.elements} elements (${Object.entries(r.counts).map(([k, n]) => `${k} ${n}`).join(', ')}), ${r.passed} rules passed. Automatic check with ${r.engine}: it finds only what a program can recognise and says nothing about meeting a law or a standard.\n\n${r.issues.map((x) => `## [${x.impact}] ${x.title} (${x.id}, ${x.standard || 'good practice'}): ${x.count}\n${list(x.elements.slice(0, 5), (e) => `${e.selector}\n  ${e.html}\n  ${e.fix.replace(/\n\s*/g, '; ')}`)}`).join('\n\n') || 'No problem found by the automatic rules.'}${r.needs_review.length ? `\n\nFor a person to look at: ${r.needs_review.map((x) => `${x.title} (${x.count})`).join('; ')}` : ''}${fileLine('Picture of the page', r.files?.page)}`,
  'visual-compare': (r) => `${r.final_url} and ${r.compared_with.final_url}\n${r.identical ? 'They look the same and have the same text.' : `${(r.changed_ratio * 100).toFixed(2)}% of the picture differs, in ${r.after.regions.length} places; ${r.rows_added} pixel rows added, ${r.rows_removed} removed.`}\n\nText only in the first (${r.text.removed_total}):\n${list(r.text.removed, (x) => x)}\n\nText only in the second (${r.text.added_total}):\n${list(r.text.added, (x) => x)}\n${fileLine('First page', r.files?.before)}${fileLine('Second page', r.files?.after)}${fileLine('Changes, red = changed, green = new', r.files?.changes)}`,
  'download-zip': (r, head) => `${head(r)}\n${r.files_in_zip.length} of ${r.found} in the ZIP (${r.bytes} bytes)${fileLine('ZIP', r.files?.files)}\n\n${list(r.files_in_zip.slice(0, 100), (f) => `${f.name} (${f.bytes} bytes)${f.url ? ` from ${f.url}` : ''}`)}${r.skipped.length ? `\n\nLeft out:\n${list(r.skipped.slice(0, 50), (s) => `${s.url || 'inline'}: ${s.reason}`)}` : ''}`,
  evidence: (r, head) => `${head(r)}\n${r.access_note ? `The site didn't show its page (${r.access_note.verdict_text}): this is a record of that.\n` : ''}Opened ${r.opened_at}, saved ${r.saved_at} (our server's clock, UTC)${fileLine('ZIP', r.files?.evidence)}\nSHA-256 of the ZIP: ${r.zip.sha256}\n\n${list(r.hashes, (f) => `${f.name} (${f.bytes} bytes) ${f.sha256}`)}\n\nA record of what one browser was shown, not a trusted timestamp or a legal proof.${fileLine('Picture', r.files?.page)}`,
  'browser-storage': (r, head) => `${head(r)}\n${r.sides.map((s) => `${s.label}: ${Object.entries(s.totals).map(([k, t]) => `${k} ${t.count}`).join(', ')}`).join('\n')}\n\nDifferences (sizes; values are never shown):\n${rowsText(r.rows, r.sides[0].label, r.sides[1].label)}`,
  'need-browser': (r, head) => `${head(r)}\nLooked for the ${r.asked} "${r.find || ''}". ${{ html: 'It is in the HTML as sent: rendering may be unnecessary.', embedded: 'It is in JSON inside the HTML: structured data is already in the document.', request: 'It is in JSON the page loads: that request may be more direct.', rendered: 'It is only on the page after its scripts ran: a browser appears necessary.', not_found: 'It is neither in the HTML, nor in the JSON seen, nor on the page.' }[r.verdict]}\n\nTried:\n${list(r.tried, (x) => `${x.way}: ${x.request.method} ${x.request.url}, read ${x.read.selector || `${x.read.block ? `${x.read.block} ` : ''}${x.read.path}`} → ${x.ok ? `worked: ${x.value}` : x.note}`)}${r.retrieval?.code ? `\n\nThe same in Python:\n${r.retrieval.code}` : ''}`,
  'api-schema': (r, head) => `${head(r)}\n${r.operations.length} endpoints from ${r.calls} JSON calls of one visit (observed only; secrets and values that look personal were taken out):\n${list(r.operations, (o) => `${o.method} ${o.hosts[0]}${o.path}${o.query.length ? ` ?${o.query.join(', ')}` : ''} → ${o.fields.slice(0, 20).join(', ') || 'no named fields'}${o.login.length ? ` (sent with ${o.login.join(', ')})` : ''}`)}${fileLine('OpenAPI file', r.files?.openapi)}${r.openapi ? `\n\n${JSON.stringify(r.openapi).slice(0, 20000)}` : ''}`,
  'agent-view': (r, head) => `${head(r)}\n${Object.entries(r.counts).filter(([, c]) => c.total).map(([k, c]) => `${k}: ${c.total}; in the picture ${c.picture}, accessibility tree ${c.tree}, text ${c.text}, Markdown ${c.markdown}`).join('\n')}\n\nMissing somewhere (${r.gaps_total}):\n${list(r.gaps.slice(0, 80), (x) => `${x.what} "${x.label || 'no name'}": ${x.kind === 'hidden' ? 'not on screen, in' : 'missing from'} ${Object.entries(x.in).filter(([, yes]) => yes === (x.kind === 'hidden')).map(([k]) => k).join(', ')}`)}${fileLine('Picture', r.files?.page)}`,
  'social-preview': (r, head) => `${head(r)}\n${Object.entries(r.cards).map(([app, c]) => `${app}: "${c.title || ''}" · ${c.description || 'no description'} · ${c.image ? `picture ${c.image}` : 'no picture'}`).join('\n')}\n(What each app would likely show; the apps draw their own cards.)\n\nTo fix:\n${list(r.issues, (x) => `[${x.level}] ${x.text}`)}${r.image?.width ? `\n\nPreview picture: ${r.image.width}×${r.image.height}, ${r.image.bytes} bytes` : ''}`,
  'ready-for-ai': (r, head) => `${head(r)}\n${list(r.checks, (c) => `[${c.status}] ${c.text}`)}\n\nrobots.txt for this page:\n${list(r.agents, (a) => `${a.agent} (${a.company}, ${a.use}): ${a.allowed ? 'allowed' : `kept out, ${a.rule}`}`)}\n\nAs Markdown (about ${r.tokens.markdown} tokens):\n${r.markdown.slice(0, 6000)}${r.markdown_chars > 6000 ? '\n…' : ''}`,
};

// Runs with a result per country.
const consentState = (label, s) => (s ? `  ${label}: ${s.counts.cookies} cookies (${s.counts.third_party_cookies} from other sites), ${s.counts.third_party_hosts} other hosts, ${s.counts.tracker_hosts} of them analytics, ads, social or tag managers\n    cookies: ${s.cookies.map((c) => `${c.name} @ ${c.where}`).join(', ') || 'none'}\n    trackers: ${s.hosts.filter((x) => x.category).map((x) => `${x.host} (${x.category})`).join(', ') || 'none known'}` : null);
const rowsText = (rows, a, b) => list(rows.filter((x) => x.status !== 'same').slice(0, 200), (x) => `${x.kind} ${x.name} (${x.where}): ${{ only_a: `only ${a}`, only_b: `only ${b}`, changed: 'changed' }[x.status]}, ${x.a ?? 'none'} → ${x.b ?? 'none'} ${x.unit}`, '- no difference');
export function pageCheckVariants(v) {
  if (v.tool === 'cookie-consent') {
    return `${v.order.map((cc) => {
      const r = v.results[cc];
      if (r.state !== 'done') return `${cc}: ${r.state}`;
      if (r.error) return `${cc}: failed — ${r.error}${r.message ? ` (${r.message})` : ''}`;
      if (r.access) return `${cc}: the site didn't show its page: ${r.access.verdict_text}`;
      const b = r.banner;
      return [`${cc}: ${b ? `banner found${b.tool ? ` (${b.tool})` : ''}; Accept ${b.accept ? `"${b.accept}"` : 'not recognised'}, Reject ${b.reject ? `"${b.reject}"` : 'not recognised'}` : 'no cookie banner recognised, nothing pressed'}`, consentState('before any choice', r.before), consentState('after Accept', r.accepted), consentState('after Reject', r.rejected), r.reject_note && `  ${r.reject_note}`].filter(Boolean).join('\n');
    }).join('\n\n')}\n\nObservations from these visits, not a legal opinion.`;
  }
  if (v.tool === 'selector-test') {
    const s = v.summary;
    return `${s ? `${s.ok} of ${s.tested} page loads as expected${Object.entries(s).filter(([k, n]) => n && !['tested', 'ok'].includes(k)).map(([k, n]) => `, ${n} ${k.replace('_', ' ')}`).join('')}.\n\n` : ''}${v.order.map((k) => {
      const r = v.results[k];
      if (r.state !== 'done') return `${r.label}: ${r.state}`;
      if (r.error) return `${r.label}: failed — ${r.error}${r.message ? ` (${r.message})` : ''}`;
      return `${r.label}:\n${list(r.pages, (p) => `[${p.status}] ${p.url} (${p.size})${p.count === null ? `: ${p.message || p.access?.verdict_text || ''}` : `: ${p.count} found, ${p.visible} visible: ${(p.matches || []).slice(0, 5).map((m) => JSON.stringify(m.text || m.url || '')).join(', ') || 'none'}`}${p.status !== 'ok' && r.files?.[p.picture] ? `\n  picture: ${r.files[p.picture].url}` : ''}`)}`;
    }).join('\n\n')}`;
  }
  if (v.tool === 'browser-storage' && v.summary) return `${v.order.join(' and ')}, ${v.summary.rows.length} names:\n${rowsText(v.summary.rows, ...v.order)}`;
  return null;
}

// → the text of a check's answer, or null for another tool.
export const pageCheckText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));

export function registerChecks({ server, z, tool, pageInput, run }) {
  const page = ({ url, country, max_wait: maxWait, browser }) => ({ url, country, max_wait: maxWait, browser });
  const add = (name, id, description, extra = {}, body = () => ({})) => server.registerTool(name, { description, inputSchema: { ...pageInput, ...extra } }, tool(async (a) => run(id, { ...page(a), ...body(a) })));
  add('accessibility_check', 'accessibility', 'Accessibility problems of a page found by axe-core in a real browser (missing labels, weak contrast, heading order, pictures without a description…), worst first, each with its element, HTML and fix. An automatic check only: it doesn\'t show that a page meets a law or a standard.');
  add('visual_compare', 'visual-compare', 'Compare two addresses, such as staging and live, in the same browser at the same size: how much of the picture changed, the lines of text added and removed, and links to both screenshots and one with the changes marked.', {
    compare_to: z.string().url().describe('The second address'),
    size: z.enum(['phone', 'tablet', 'laptop', 'desktop']).optional().describe('Screen size (default laptop)'),
    full_page: z.boolean().optional().describe('The whole page, not just the first screen (default true)'),
  }, (a) => ({ compare_to: a.compare_to, size: a.size, full_page: a.full_page }));
  add('download_zip', 'download-zip', 'Download all the pictures of a page, or the documents it links to (PDF, Word, Excel, CSV, ZIP…), as one ZIP: the link to the ZIP, what is in it and what was left out and why.', {
    what: z.enum(['images', 'files']).optional().describe('Pictures (default) or linked files'),
    types: z.array(z.string().max(8)).max(16).optional().describe('With files: only these extensions, e.g. ["pdf"]'),
    min_width: z.number().int().min(0).max(20000).optional().describe('Leave out pictures narrower than this'),
    max_files: z.number().int().min(1).max(300).optional().describe('Default: the plan\'s limit (50 free, 300 paid)'),
  }, (a) => ({ what: a.what, types: a.types, min_width: a.min_width, max_files: a.max_files }));
  add('page_evidence', 'evidence', 'Keep a dated record of a page: picture, PDF, offline copy, HTML, text and response headers in one ZIP, each with its SHA-256 fingerprint and our server\'s time. A record, not a trusted timestamp or a legal proof.');
  const countries = z.array(z.string().length(2)).min(1).max(10);
  add('consent_check', 'cookie-consent', 'What a page sets and contacts before any cookie choice, after Accept and after Reject (each in a fresh browser), country by country: cookies, storage names, trackers. Presses the banner\'s own buttons; says so when it recognises none. Observations, not a legal opinion; values are never returned.', {
    countries: countries.optional().describe('Two-letter codes, default de and us; 3 at most on the free plan, 10 on paid plans'),
  }, (a) => ({ country: undefined, countries: a.countries || (a.country ? [a.country] : undefined) }));
  add('compare_storage', 'browser-storage', 'Compare what a page keeps in the browser (cookies, localStorage, sessionStorage, IndexedDB, cache): first visit and coming back, two addresses, or two countries. Names and sizes, never values.', {
    compare: z.enum(['visits', 'pages', 'countries']).optional().describe('Default visits'),
    compare_to: z.string().url().optional().describe('The second address, for pages'),
    countries: countries.optional().describe('Two codes, for countries'),
  }, (a) => ({ compare: a.compare, compare_to: a.compare_to, countries: a.countries }));
  add('need_browser', 'need-browser', 'The simplest reliable way to get a value from a page: looks for it in the HTML as sent, JSON inside it, JSON the page loads and the finished page, then really gets it the simplest way and returns the request, selector or path, the value and a Python script. A refusal of a plain request is reported, not worked around.', {
    find: z.string().max(200).optional().describe('A value as seen on the page, or a field name such as price. Default: the main heading'),
  }, (a) => ({ find: a.find }));
  add('test_selector', 'selector-test', 'Test a CSS selector, XPath or Playwright locator on several pages: where it finds nothing, too many or the wrong kind of value, what the matches say, and pictures with them marked. Give `url` and, for more pages, `more_urls`.', {
    selector: z.string().min(1).max(1000),
    more_urls: z.array(z.string().url()).max(29).optional().describe('More pages to test; 5 in all on the free plan, 30 on paid plans'),
    expect: z.union([z.enum(['one', 'any']), z.number().int().min(1).max(9999)]).optional().describe('Matches on each page (default one)'),
    type: z.enum(['any', 'text', 'number', 'price', 'date', 'url']).optional().describe('What each match should be'),
    sizes: z.array(z.enum(['phone', 'tablet', 'laptop', 'desktop'])).min(1).max(3).optional(),
    countries: countries.optional().describe('Two-letter codes; countries times browsers at most 6, 1 on the free plan'),
    browsers: z.array(z.string().max(20)).min(1).max(6).optional().describe('Browsers to compare, default chrome; any of ours'),
  }, (a) => ({ urls: a.more_urls, selector: a.selector, expect: a.expect, type: a.type, sizes: a.sizes, countries: a.countries, browsers: a.browsers }));
  add('api_schema', 'api-schema', 'The JSON API behind a page as an OpenAPI 3.1 document, made from the calls the page makes in one visit. Observed calls only; tokens, cookies and values that look personal are taken out.');
  add('agent_view', 'agent-view', 'What an AI agent can read of a page as a picture, accessibility tree, text and Markdown, and what is missing from each: controls without a name or role, pictures without a description, text in the code that isn\'t on screen.');
  add('social_preview', 'social-preview', 'How a link to a page would likely look when shared on X, LinkedIn, Slack and WhatsApp, from its Open Graph and Twitter tags as sent before JavaScript, and what to fix (missing tags, a preview picture that doesn\'t open or is too small).');
  add('ready_for_ai', 'ready-for-ai', 'What an AI assistant can read of a page: the share of its text that is there without JavaScript, what robots.txt tells the crawlers of OpenAI, Anthropic, Perplexity, Google and others, llms.txt, and the page as Markdown with its size in tokens.');
}
