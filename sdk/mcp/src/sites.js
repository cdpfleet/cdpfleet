// Page tools that look at several pages or run for longer (cdpfleet.com/docs/functions/page-tools, from page-video on):
// their MCP tools and how each answer reads as text. Registered by tools.js, like checks.js.

export const SITE_NAMES = {
  page_video: 'Film a page',
  site_video: 'Film a site',
  site_check: 'Check a whole site',
  page_templates: 'Find page templates',
  test_proxies: 'Test proxies',
};

const list = (items, f, none = '- none') => items.map((x) => `- ${f(x)}`).join('\n') || none;
const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}).`;
const ONLY_START = { start_failed: 'it did not open as a page', depth: 'the depth is 0', duplicates: 'its links lead to the same page under other addresses', no_links: 'no links were found on it, even after scrolling', other_sites: 'all its links lead to other sites', robots: 'robots.txt keeps programs out of every page it links to', no_pages: 'its links are files, actions, nofollow links or pages robots.txt keeps out' };
const ended = (r) => `${r.not_loaded ? `\n${r.not_loaded} pages left out: they didn't finish loading in time.` : ''}${r.duplicates?.count ? `\n${r.duplicates.count} other addresses skipped as duplicates of pages already known.` : ''}${ONLY_START[r.only_start] ? `\nOnly the start page was opened: ${ONLY_START[r.only_start]}.` : ''}${r.stopped === 'done' ? '' : `\nNot the whole site: stopped by ${{ max_pages: 'the page limit', time: 'the time limit', rate_limited: 'the site (too many requests)', refused: 'the site (it refused several pages)' }[r.stopped]}; ${r.left} known pages not opened.`}${r.robots?.error ? `\nrobots.txt couldn't be read (${r.robots.error}): only the start page was opened.` : r.robots?.kept_out ? `\n${r.robots.kept_out} pages left out because of robots.txt.` : ''}`;
const video = (r) => (r.files?.video ? `Video (kept an hour): ${r.files.video.url}\n${r.video.seconds} s, ${r.video.width}×${r.video.height}, ${r.files.video.bytes} bytes, no sound` : 'No video: no page could be filmed.');

const TEXT = {
  'page-video': (r, head) => `${head(r)}\n${video(r)}${r.video.reached < r.video.page_height ? `\nShows the first ${r.video.reached} of ${r.video.page_height} pixels.` : ''}`,
  'site-check': (r) => `${r.summary.pages} pages checked, ${r.summary.clean} without errors or warnings: ${r.summary.errors} errors, ${r.summary.warnings} warnings, ${r.summary.infos} notes. ${r.links.checked} links checked, ${r.links.broken.length} broken.${ended(r)}${r.files?.report ? `\nExcel report (kept an hour): ${r.files.report.url}` : ''}\n\n${r.problems.map((p) => `## [${p.level}] ${p.title}: ${p.count}\n${p.fix}\n${list(p.pages.slice(0, 10), (x) => `${x.url}${x.detail ? `: ${x.detail}` : ''}`)}${p.pages.length > 10 ? `\n- and ${p.pages.length - 10} more` : ''}`).join('\n\n') || 'No problem found.'}`,
  'page-templates': (r) => `${r.templates.length} templates from ${r.opened} opened pages and ${r.found} known addresses (names are guesses).${['time', 'rate_limited', 'refused'].includes(r.stopped) || r.only_start || r.not_loaded || r.duplicates?.count || r.robots?.error ? ended(r) : ''}\n\n${r.templates.map((t) => `## ${t.id}. ${t.name}: ${t.addresses} addresses, ${t.opened} opened\nPatterns: ${t.patterns.slice(0, 8).map((p) => `${p.pattern} (${p.addresses})`).join(', ')}\nTypical: ${t.representative}${r.files?.[t.picture] ? `\nPicture: ${r.files[t.picture].url}` : ''}\nExamples: ${t.examples.map((e) => e.url).join(', ')}\nIn common: ${[...t.features.structured_data, ...t.features.has, t.features.repeated_items && `about ${t.features.repeated_items} repeated items`].filter(Boolean).join(', ') || 'nothing typical found'}${t.features.selectors.length ? `\nOnce on every page: ${t.features.selectors.join(' ')}` : ''}`).join('\n\n')}\n\nNot sure about:\n${list(r.uncertain, (u) => `${u.url}: in ${u.template}, ${u.reason}${u.other ? ` (${u.other})` : ''}`)}\n\nCrawl plan:\n${list(r.plan, (p) => `${p.name}: ${p.use === 'links' ? 'follow its links' : 'read the data'}, match ${p.match.slice(0, 3).join(' or ')}, ${p.browser ? 'needs a browser' : 'a plain request may do'}`)}`,
  'site-video': (r) => `${video(r)}${ended(r)}\n\n${list(r.pages, (p) => (p.error ? `${p.url}: left out, ${p.message || p.error}` : `${p.at} s: ${p.title || ''} ${p.final_url}`))}`,
};

// → the text of an answer, or null for another tool.
export const siteToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));
// The same for a tool with several browser sessions.
export function siteToolVariants(v) {
  if (v.tool !== 'proxy-test') return null;
  const s = v.summary;
  return `${s ? `${s.working} of ${s.tested} proxies work, ${s.opened} got the page.${s.fastest ? ` Fastest: ${v.results[s.fastest].label}.` : ''}\n\n` : ''}${list(v.order, (k) => {
    const r = v.results[k];
    const d = s?.pages[k];
    return `${r.label}: ${r.state !== 'done' ? r.state : !r.works ? `fails, ${r.message || r.error}` : `exit ${r.exit_country || '?'} ${r.exit_ip || ''}, ${r.access ? r.access.verdict_text : r.page.message || `HTTP ${r.page.http_status}, loaded in ${r.page.load_ms} ms, "${r.page.title}"`}`}${k === s?.compared_with ? ' (the others are compared with this one)' : d ? `; ${d.picture_difference === null ? '' : `${Math.round(d.picture_difference * 1000) / 10}% of the picture differs`}${d.differs_in.length ? `, other ${d.differs_in.join(', ')}` : ''}` : ''}${r.files?.shot ? `\n  ${r.files.shot.url}` : ''}`;
  })}`;
}

export function registerSites({ server, z, tool, pageInput, run }) {
  const page = ({ url, country, max_wait: maxWait, browser }) => ({ url, country, max_wait: maxWait, browser });
  const add = (name, id, description, extra = {}) => server.registerTool(name, { description, inputSchema: { ...pageInput, ...extra } }, tool(async (a) => {
    const own = Object.fromEntries(Object.keys(extra).map((k) => [k, a[k]]));
    return run(id, { ...page(a), ...own });
  }));
  const film = {
    size: z.enum(['desktop', 'tablet', 'phone']).optional().describe('Default desktop, 1280×720'),
    speed: z.enum(['auto', 'slow', 'normal', 'fast']).optional().describe('Default auto: fits the page into the time'),
    format: z.enum(['mp4', 'webm']).optional(),
    address_bar: z.boolean().optional().describe('The page\'s address above the picture (default true)'),
    hide: z.string().max(500).optional().describe('CSS selectors of what to leave out of the picture, e.g. a cookie banner'),
  };
  const urls = z.array(z.string().url()).min(1).optional().describe('Only these pages, all on one site, instead of following links');
  add('page_video', 'page-video', 'Film a page while it scrolls smoothly from top to bottom, as an MP4 or WebM without sound. Returns a link kept for an hour.', {
    seconds: z.number().int().min(3).max(60).optional().describe('Length at most; 20 on the free plan, 60 on paid plans'), ...film,
  });
  add('site_check', 'site-check', 'Check up to 100 pages of a site in a real browser: pages that answer with an error, failing files and scripts, broken links, missing or repeated titles and descriptions, headings, heavy pages. Problems sorted by importance with the pages they are on, and an Excel report. Takes several minutes for many pages.', {
    urls, max_pages: z.number().int().min(1).max(100).optional().describe('10 at most on the free plan, 100 on paid plans (default 25)'),
    max_depth: z.number().int().min(0).max(10).optional().describe('Links away from the start page (default 5)'),
    external: z.boolean().optional().describe('Check links to other sites too (default true)'),
  });
  add('page_templates', 'page-templates', 'Sort the pages of a site into templates (pages built alike) from its sitemap, links or a list of addresses: address patterns, a typical page with a picture, common features and selectors, pages it is unsure about, and a crawl plan. No AI model is used.', {
    urls, max_pages: z.number().int().min(2).max(60).optional().describe('Pages to open; 12 at most on the free plan, 60 on paid plans (default 25)'),
    sitemap: z.boolean().optional().describe('Read the sitemap too (default true)'),
  });
  server.registerTool('test_proxies', { description: 'Test a list of proxies against one page, each in a real browser of its own: does it work, exit address and country, load time, what the site answers, and how much the page differs between them. Logins are used for the test only and never shown or kept.', inputSchema: {
    url: pageInput.url, max_wait: pageInput.max_wait, browser: pageInput.browser,
    proxies: z.array(z.string().max(2048)).min(1).max(20).describe('host:port, host:port:user:pass or http://user:pass@host:port (also https://, socks5://); 3 at most on the free plan, 20 on paid plans'),
  } }, tool(async (a) => run('proxy-test', { url: a.url, max_wait: a.max_wait, browser: a.browser, proxies: a.proxies })));
  add('site_video', 'site-video', 'Film several pages of one site, each scrolled for a few seconds, in one video: follows links from the start page, or takes a list of addresses. Follows robots.txt, one page at a time. Takes a few minutes for many pages.', {
    urls, max_pages: z.number().int().min(1).max(20).optional().describe('3 at most on the free plan, 20 on paid plans'),
    max_depth: z.number().int().min(0).max(5).optional().describe('Links away from the start page (default 2)'),
    page_seconds: z.number().int().min(3).max(15).optional().describe('Seconds for each page (default 6)'), ...film,
  });
}
