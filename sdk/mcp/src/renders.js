// Page tools that render a page another way (dark mode, print, JavaScript off, a timeline, readiness, touch targets)
// and the browser capability test (cdpfleet.com/docs/functions/page-tools#dark-mode on): their MCP tools and how each
// answer reads as text. Registered by tools.js, like checks.js.

export const RENDER_NAMES = {
  dark_mode_compare: 'Compare light and dark mode',
  print_check: 'Check how a page prints',
  javascript_off_compare: 'Compare a page without JavaScript',
  screenshot_timeline: 'Picture a page over time',
  page_readiness: 'Find when a page is ready',
  touch_targets: 'Check touch target sizes',
  browser_capabilities: 'Test what browsers can do',
};

const list = (items, f, none = '- none') => items.map((x) => `- ${f(x)}`).join('\n') || none;
const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}). Nothing was compared.`;
const fileLine = (label, f) => (f ? `\n${label} (kept an hour): ${f.url}` : '');
const s = (ms) => (ms === null || ms === undefined ? '-' : `${(ms / 1000).toFixed(1)} s`);
const scheme = (x) => `${x.media_rules} prefers-color-scheme rules${x.unreadable_sheets ? ` (${x.unreadable_sheets} sheets unreadable)` : ''}, color-scheme ${x.meta_color_scheme || x.root_color_scheme || 'not set'}, background ${x.background || 'none'}, text ${x.text || '?'}`;
const targets = (rows) => list(rows.slice(0, 40), (t) => `${t.selector} "${t.name}" ${t.width}×${t.height}${t.nearest_px === null ? '' : `, ${t.nearest_px} px from ${t.near || 'the next'}`}`);

const TEXT = {
  'dark-mode': (r, head) => `${head(r)}\n${r.reacts ? `The page reacts to dark mode: ${(r.changed_ratio * 100).toFixed(1)}% of the picture changes.` : `The page didn't change in dark mode (${(r.changed_ratio * 100).toFixed(2)}% differs).`}${r.dark_reported ? '' : ' The browser did not report dark mode to the page.'}\nLight: ${scheme(r.light)}\nDark: ${scheme(r.dark)}${fileLine('Light', r.files?.light)}${fileLine('Dark', r.files?.dark)}${fileLine('Changes', r.files?.changes)}`,
  'print-layout': (r, head) => `${head(r)}\n${r.pdf ? `${r.pdf.pages} pages on ${r.paper} paper.` : 'No PDF (only Chromium-based browsers make it).'} Print rules: ${r.print_rules.media_rules}, print style sheets: ${r.print_rules.print_sheets}.\n\nHidden when printed (${r.hidden_in_print.count}):\n${list(r.hidden_in_print.list, (e) => `${e.selector}${e.text ? ` "${e.text}"` : ''}`)}\n\nShown only when printed (${r.shown_only_in_print.count}):\n${list(r.shown_only_in_print.list, (e) => `${e.selector}${e.text ? ` "${e.text}"` : ''}`)}\n\nText only on screen (${r.text.screen_only_total}):\n${list(r.text.screen_only.slice(0, 30), (x) => x)}${fileLine('PDF', r.files?.print)}${fileLine('Screen', r.files?.screen)}${fileLine('Print styles', r.files?.['print-view'])}`,
  'js-off': (r, head) => `${head(r)}\nWith JavaScript: ${r.with_js.words} words, ${r.with_js.links} links, ${r.with_js.images} pictures. Without: ${r.without_js.words} words, ${r.without_js.links} links, ${r.without_js.images} pictures${r.share_without_js === null ? '' : ` (${Math.round(r.share_without_js * 100)}% of the words)`}.\n\nText only with JavaScript (${r.needs_js.text_total}):\n${list(r.needs_js.text.slice(0, 40), (x) => x)}\n\nLinks only with JavaScript (${r.needs_js.links_total}):\n${list(r.needs_js.links.slice(0, 30), (l) => `${l.url}${l.text ? ` "${l.text}"` : ''}`)}${r.only_without_js.noscript ? `\n\nnoscript: ${r.only_without_js.noscript}` : ''}${fileLine('With JavaScript', r.files?.['with-js'])}${fileLine('Without JavaScript', r.files?.['without-js'])}`,
  'screenshot-timeline': (r, head) => `${head(r)}\nHTML ready ${s(r.dom_content_loaded_ms)}, load ${s(r.load_ms)}.\n${list(r.frames, (f) => `${f.asked_s} s (taken at ${s(f.at_ms)}): ${f.ready_state || 'between pages'}, ${f.chars ?? '?'} characters${f.changed === null ? '' : `, ${(f.changed * 100).toFixed(1)}% changed`}${f.picture && r.files?.[f.picture] ? ` ${r.files[f.picture].url}` : ''}`)}`,
  'page-readiness': (r, head) => `${head(r)}\nMain text there at ${s(r.content_ms)} (90% of ${r.text_chars} characters). DOMContentLoaded ${s(r.dom_content_loaded_ms)}, first paint ${s(r.first_contentful_paint_ms)}, largest paint ${s(r.largest_paint?.ms)}${r.largest_paint?.selector ? ` (${r.largest_paint.selector})` : ''}, load ${s(r.load_ms)}, network quiet ${r.network_quiet_ms === null ? 'not while watched' : s(r.network_quiet_ms)}, last request ${s(r.last_request_ms)} of ${r.requests}.\nSuggested: waitUntil ${r.suggestion.wait_until}${r.suggestion.wait_for ? `, then wait_for "${r.suggestion.wait_for}"` : r.suggestion.wait_ms ? `, then wait ${r.suggestion.wait_ms} ms` : ''}. ${r.suggestion.why}\n(A heuristic from one load; allow a margin.)`,
  'touch-targets': (r, head) => `${head(r)}\n${r.counts.targets} targets on a ${r.width}×${r.height} touch screen: ${r.counts.under_24} under 24×24 and too close (WCAG 2.5.8), ${r.counts.under_24_spaced} small with room, ${r.counts.under_44} under 44×44 (2.5.5); ${r.counts.inline_links} links in sentences left out.\n\nUnder 24×24 and too close:\n${targets(r.under_24)}\n\nUnder 44×44:\n${targets(r.under_44)}\n(Measured by a program on one size; not a statement of WCAG conformance.)${fileLine('Picture', r.files?.page)}`,
};

// → the text of an answer, or null for another tool.
export const renderToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));
// The capability test: one session per browser.
export function renderToolVariants(v) {
  if (v.tool !== 'browser-capabilities') return null;
  const keys = v.order.filter((k) => v.results[k].items);
  const differ = new Set(v.summary?.differ || []);
  const head = v.order.filter((k) => !v.results[k].items).map((k) => `${v.results[k].label}: ${v.results[k].state !== 'done' ? v.results[k].state : `failed, ${v.results[k].message || v.results[k].error}`}`).join('\n');
  if (!keys.length) return head;
  const rows = new Map();
  for (const k of keys) for (const x of v.results[k].items) { if (!rows.has(x.id)) rows.set(x.id, { ...x, values: {} }); rows.get(x.id).values[k] = x.detail && typeof x.value !== 'string' ? `${x.value} (${x.detail})` : x.value; }
  const line = (x) => `${x.name}${differ.has(x.id) ? ' [differs]' : ''}: ${keys.map((k) => `${v.results[k].label} ${x.values[k] ?? '-'}`).join(' | ')}`;
  return `${head ? `${head}\n` : ''}${keys.map((k) => `${v.results[k].label} ${v.results[k].version}`).join(', ')}, on a blank page of ours.${keys.length > 1 ? ` ${differ.size} answers differ.` : ''}\n${[...rows.values()].map(line).join('\n')}`;
}

export function registerRenders({ server, z, tool, pageInput, run }) {
  const page = ({ url, country, max_wait: maxWait, browser }) => ({ url, country, max_wait: maxWait, browser });
  const size = z.union([z.enum(['phone', 'tablet', 'laptop', 'desktop']), z.object({ width: z.number().int(), height: z.number().int() })]).optional().describe('Screen size (default laptop)');
  const add = (name, id, description, extra = {}) => server.registerTool(name, { description, inputSchema: { ...pageInput, ...extra } }, tool(async (a) => run(id, { ...page(a), ...Object.fromEntries(Object.keys(extra).map((k) => [k, a[k]])) })));
  add('dark_mode_compare', 'dark-mode', 'A page loaded in light and in dark mode (prefers-color-scheme) in the same browser: how much of the picture changes, what the page says about dark mode (its rules, color-scheme, colours), and links to both pictures and the changes.', {
    size, full_page: z.boolean().optional().describe('The whole page (default true)'),
  });
  add('print_check', 'print-layout', 'How a page prints: its print rules, the elements print hides and shows only on paper, the text that differs, the PDF\'s number of pages (Chromium-based browsers), and pictures of screen and print.', {
    paper: z.enum(['a4', 'letter']).optional(), size,
  });
  add('javascript_off_compare', 'js-off', 'A page with JavaScript and without it: words, links, pictures and fields each way, and the text, links and pictures that are only there when scripts run.', { size });
  add('screenshot_timeline', 'screenshot-timeline', 'Pictures of one load of a page at moments after the navigation started (default 1, 3, 5, 10 and 30 s), each with the document\'s state, its amount of text and how much changed since the one before.', {
    times: z.array(z.number().min(0.5).max(60)).min(1).max(10).optional().describe('Seconds; up to 6, until 30 s, on the free plan'), size,
  });
  add('page_readiness', 'page-readiness', 'When a page\'s main content is there, against DOMContentLoaded, load, the largest paint and the network going quiet, with a wait to use in a scraper (a selector or a time). A heuristic from one load.', {
    observe: z.number().int().min(5).max(45).optional().describe('Seconds to watch at most (default 15; 20 on the free plan)'), size,
  });
  add('touch_targets', 'touch-targets', 'Buttons, links and fields of a page on a phone-sized touch screen that are under 24×24 CSS pixels and too close to another (WCAG 2.2 2.5.8), small but spaced, or under 44×44, with a marked picture. What a program can measure only.', {
    size: z.union([z.enum(['phone', 'phone-large', 'tablet']), z.object({ width: z.number().int(), height: z.number().int() })]).optional().describe('Default phone, 390×844'),
  });
  server.registerTool('browser_capabilities', {
    description: 'What cdpfleet\'s browsers can do, side by side, asked on a blank page of ours (no site is visited): WebGL 1/2 and renderer, WebGPU, video and audio formats (canPlayType, MediaSource), content protection systems, storage quota, workers, WebRTC, WebAssembly SIMD and threads, other web features, with the answers that differ.',
    inputSchema: { browsers: z.array(z.string().max(20)).min(1).max(12).optional().describe('Default chrome, firefox, webkit, camoufox; 2 at most on the free plan') },
  }, tool(async ({ browsers }) => run('browser-capabilities', { browsers })));
}
