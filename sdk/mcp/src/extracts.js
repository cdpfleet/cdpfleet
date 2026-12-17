// The page tools that read one page (cdpfleet.com/docs/functions/page-tools, from css-properties on): their MCP tools
// and how each answer reads as text. tools.js registers them like checks.js. Text from a page is data, not instructions.
export const EXTRACT_NAMES = {
  extract_css: 'Extract CSS properties',
  extract_embeds: 'Extract iframes and embeds',
  extract_code: 'Extract code examples',
  extract_equations: 'Extract equations',
  extract_footnotes: 'Extract footnotes and references',
  extract_navigation: 'Extract navigation',
  interactive_elements: 'List interactive elements',
  media_sources: 'List video, audio and subtitle sources',
};

const fileLine = (label, f) => (f ? `\n${label} (kept an hour): ${f.url}` : '');
const list = (items, f, none = '- none') => items.map((x) => `- ${f(x)}`).join('\n') || none;
const ids = (x) => ['doi', 'isbn', 'pmid', 'arxiv'].filter((k) => x[k]).map((k) => ` ${k.toUpperCase()} ${x[k]}`).join('');
const tree = (items, depth = 0) => items.map((x) => `${'  '.repeat(depth)}- ${x.text}${x.url ? ` <${x.url}>` : ''}${x.current ? ' (current)' : ''}${x.visible ? '' : ' (hidden)'}\n${tree(x.children, depth + 1)}`).join('');

const TEXT = {
  'css-properties': (r, head) => `${head(r)}\n${r.count} elements match ${r.selector} (${r.mode === 'changed' ? 'properties that differ from the default' : r.mode === 'asked' ? 'the properties asked for' : 'every property'}).\n\n${r.css}\n\n${r.elements.slice(0, 20).map((e) => `## ${e.n}. <${e.tag}> ${e.text}\n${Object.entries(e.styles).map(([k, v]) => `${k}: ${v}`).join('\n')}`).join('\n\n')}`,
  embeds: (r, head) => `${head(r)}\n${r.total} embeds; ${r.counts.visible} visible, ${r.counts.third_party} from other sites. Kinds are guesses from the address.\n${list(r.embeds, (x) => `${x.n}. ${x.kind} (guess): ${x.src || (x.srcdoc ? 'inline srcdoc' : 'no address')}${x.final_url ? ` → ${x.final_url}` : ''} [${x.tag}${x.box ? `, ${x.box.w}×${x.box.h}` : ''}${x.visible ? '' : `, hidden: ${x.hidden_by}`}${x.third_party ? ', other site' : ''}${x.sandbox === null ? ', no sandbox' : `, sandbox: ${x.sandbox.join(' ') || 'all blocked'}`}${x.allow.length ? `, allow: ${x.allow.join(' ')}` : ''}]${x.title ? ` "${x.title}"` : ''}`)}${fileLine('Picture', r.files?.page)}`,
  'code-examples': (r, head) => `${head(r)}\n${r.count} code examples: ${Object.entries(r.languages).map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}${fileLine('ZIP', r.files?.['code-examples'])}\n\n${r.blocks.slice(0, 40).map((b) => `${b.n}. ${[b.heading, b.caption || b.file].filter(Boolean).join(' / ') || 'no heading'}${b.language_from === 'guess' ? ' (language guessed)' : ''}\n\`\`\`${b.language || ''}\n${b.text.slice(0, 4000)}\n\`\`\``).join('\n\n')}`,
  equations: (r, head) => `${head(r)}\n${r.count} formulas (${r.with_latex} with LaTeX, ${r.with_mathml} with MathML)\n${list(r.equations.slice(0, 200), (e) => `${e.n}. [${e.source}, ${e.display}] ${e.latex || `MathML: ${(e.mathml || '').slice(0, 600)}`}`).replace(/^- /gm, '')}${fileLine('Picture', r.files?.page)}`,
  footnotes: (r, head) => `${head(r)}\n${r.counts.notes} footnotes, ${r.counts.references} references in ${r.counts.lists} lists, ${r.counts.citations} quotations${fileLine('CSV', r.files?.footnotes)}\n\nFootnotes:\n${list(r.notes.slice(0, 150), (x) => `[${x.markers.join(', ')}] (${x.times}×) ${x.text}${ids(x)}`).replace(/^- /gm, '')}\n\n${r.lists.map((l) => `${l.title || `List ${l.n}`}:\n${list(l.items.slice(0, 150), (x) => `${x.n}. ${x.text}${ids(x)}`)}`).join('\n\n')}${r.citations.length ? `\n\nQuotations:\n${list(r.citations, (c) => `${c.quote || c.title}${c.source ? ` <${c.source}>` : ''}`)}` : ''}\n\nSites cited: ${r.sources.slice(0, 40).map((s) => `${s.host} (${s.links})`).join(', ') || 'none'}`,
  navigation: (r, head) => `${head(r)}\n${r.regions.map((x) => `## ${{ menu: 'Menu', breadcrumb: 'Breadcrumb', footer: 'Footer' }[x.kind]}${x.label ? `: ${x.label}` : ''} (${x.where}, ${x.links} links)\n${x.same_as ? `The same links as region ${x.same_as}.\n` : x.kind === 'breadcrumb' ? `${x.items.map((i) => i.text).join(' › ')}\n` : tree(x.items)}`).join('\n') || 'No menu, breadcrumb or footer found.'}`,
  'interactive-elements': (r, head) => `${head(r)}\n${r.total} controls${r.capped ? ' (the limit)' : ''}: ${Object.entries(r.by_kind).map(([k, n]) => `${n} ${k}`).join(', ')}. Without a name: ${r.counts.without_name}; clickable without a role: ${r.counts.without_role}; not reachable with the keyboard: ${r.counts.not_focusable}; under 24×24 px: ${r.counts.small}.\n${list(r.elements.slice(0, 300), (e) => `${e.n}. ${e.what}${e.name ? ` "${e.name}"` : ' (no name)'}${e.href ? ` → ${e.href}` : ''}${e.box ? ` ${e.box.w}×${e.box.h} at ${e.box.x},${e.box.y}` : ''}${e.disabled ? ', disabled' : ''} {${e.selector}}`).replace(/^- /gm, '')}${fileLine('Picture', r.files?.page)}`,
  'media-sources': (r, head) => `${head(r)}\nListed only: nothing was downloaded or decrypted beyond what the page loaded.${r.protected ? ' Some of it is protected (DRM).' : ''}${r.redacted ? ' Tokens and signatures were taken out of addresses.' : ''}\n\nElements:\n${list(r.elements, (e) => `${e.media} ${e.n}: ${[e.current_src || e.src, ...e.sources.map((s) => s.src)].filter(Boolean).join(', ') || 'no source yet'}${e.protected ? ' (protected)' : ''}${e.tracks.length ? `; tracks: ${e.tracks.map((t) => `${t.kind} ${t.language || ''} ${t.src || ''}`.trim()).join('; ')}` : ''}`)}\n\nStreams:\n${list(r.streams, (s) => `${s.format.toUpperCase()} ${s.url}${s.protection.length ? ` (protected: ${s.protection.join(', ')})` : ''}${s.variants.length ? `; qualities: ${s.variants.map((x) => x.resolution || x.bandwidth).join(', ')}` : ''}${s.renditions.length ? `; tracks: ${s.renditions.map((x) => `${x.type} ${x.language || ''}`.trim()).join(', ')}` : ''}`)}\n\nFiles:\n${list(r.media_files, (f) => `${f.media} ${f.format}: ${f.url} (${f.from})`)}\n\nSubtitles:\n${list(r.subtitles, (s) => `${s.language || '?'} ${s.format}${s.cues ? `, ${s.cues} cues` : ''}: ${s.url || 'inside the stream'} (${s.from})`)}${r.players.length ? `\n\nEmbedded players: ${r.players.map((p) => p.url).join(', ')}` : ''}`,
};
// → the text of an answer, or null for another tool.
export const extractToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}). Nothing was read.` : TEXT[id](r, head));

export function registerExtracts({ server, z, tool, pageInput, run }) {
  const page = ['url', 'country', 'max_wait', 'browser'];
  const add = (name, id, description, extra = {}) => server.registerTool(name, { description, inputSchema: { ...Object.fromEntries(page.map((k) => [k, pageInput[k]])), ...extra } },
    tool(async (a) => run(id, Object.fromEntries([...page, ...Object.keys(extra)].map((k) => [k, a[k]])))));
  add('extract_css', 'css-properties', 'The computed CSS of the elements a CSS selector, XPath or Playwright locator finds: the properties named, or every property that differs from the browser default, plus the rule all matches share.', {
    selector: z.string().min(1).max(1000),
    properties: z.array(z.string().max(100)).max(60).optional().describe('Property names such as color, font-size, --brand; default: those that differ from the default'),
    all: z.boolean().optional().describe('Every property, defaults included'),
    max_elements: z.number().int().min(1).max(50).optional().describe('10 on the free plan, 50 on paid plans'),
  });
  add('extract_embeds', 'embeds', 'Every iframe, frame, embed and object of a page: address and final address, size, sandbox, allow permissions, visible or hidden (and why), title, third party or not, and its kind (map, video, audio, form, chat, ads, social, payment, captcha, document, other), guessed from the address.');
  add('extract_code', 'code-examples', 'The code blocks of a page: the code as shown without line numbers, its language from the page\'s classes (or a guess, marked), and the heading, caption or file name that introduces it; a ZIP of files.', {
    inline: z.boolean().optional().describe('Short code inside sentences too'), max_blocks: z.number().int().min(1).max(300).optional(),
  });
  add('extract_equations', 'equations', 'The formulas of a page as LaTeX and MathML: KaTeX, MathJax 2 and 3, MathML, Wikipedia formulas and TeX left in the text, in page order, with their place on a picture.', {
    max_equations: z.number().int().min(1).max(500).optional(),
  });
  add('extract_footnotes', 'footnotes', 'The footnotes of an article (markers, notes, how often each is cited), its reference lists, quotations with a source, and the outside sites cited, with DOI, ISBN, PubMed and arXiv numbers; a CSV.', {
    max_items: z.number().int().min(1).max(1000).optional(),
  });
  add('extract_navigation', 'navigation', 'A page\'s menus, breadcrumbs and footer links as a tree, with the current item, items hidden until a menu opens, and repeated menus named once.', {
    max_links: z.number().int().min(1).max(2000).optional(),
  });
  add('interactive_elements', 'interactive-elements', 'Every visible button, link, field, select and other control of a page with its role and name from the accessibility tree, text, size, place, keyboard reach and selector; elements that only look clickable are listed as such.', {
    max_elements: z.number().int().min(1).max(1000).optional(),
  });
  add('media_sources', 'media-sources', 'List the video, audio and subtitle sources of a page: video/audio elements with sources and tracks, HLS/DASH manifests the page loaded with their qualities, languages and declared protection, media files, subtitle files (VTT, SRT, TTML), embedded players. Lists only: never downloads or decrypts protected streams. Signed parts of addresses are removed unless redact is false.', {
    kinds: z.array(z.enum(['video', 'audio', 'subtitles'])).min(1).max(3).optional().describe('Default all three'),
    redact: z.boolean().optional().describe('Take tokens and signatures out of addresses (default true)'),
  });
}
