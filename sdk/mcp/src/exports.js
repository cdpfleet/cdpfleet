// Page tools that make a file of a page or a site (cdpfleet.com/docs/functions/page-tools#ebook on): an e-book, a
// PowerPoint, a WARC archive, a contact sheet. Their MCP tools and how each answer reads as text. Registered by tools.js,
// like checks.js.

export const EXPORT_NAMES = {
  website_to_ebook: 'Make an e-book of web pages',
  website_to_slides: 'Make a PowerPoint of web pages',
  website_to_warc: 'Archive web pages as WARC',
  contact_sheet: 'Make a contact sheet of a site',
};

const fileLine = (label, f) => (f ? `\n${label} (kept an hour, ${Math.round(f.bytes / 1024)} KB): ${f.url}` : '');
const failed = (pages) => pages.filter((p) => p.error).map((p) => `\n- left out: ${p.url} (${p.message || p.error})`).join('');
const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}). No file was made.`;

const TEXT = {
  ebook: (r) => {
    const im = r.images;
    const cut = [im.images_over_count && `${im.images_over_count} pictures over the limit of ${im.cap_count}`, im.images_over_size && `${im.images_over_size} pictures over the plan's ${Math.round(im.cap_bytes / 1048576)} MB of pictures`, r.text_cut && 'the end of the text'].filter(Boolean);
    return `"${r.title}"${r.author ? ` by ${r.author}` : ''}: ${r.chapters} chapters, ${r.words} words, ${im.kept} pictures.${cut.length ? ` Cut to fit: ${cut.join('; ')}.` : ''}${im.images_unreadable ? ` ${im.images_unreadable} pictures couldn't be fetched or read.` : ''}\n${r.pages.filter((p) => !p.error).map((p) => `- ${p.title} (${p.final_url}): ${p.words} words${p.main_text_found ? '' : ', no article found, the whole page taken'}`).join('\n')}${failed(r.pages)}${fileLine('EPUB', r.files?.book)}${fileLine('FB2', r.files?.['book-fb2'])}`;
  },
  slides: (r) => `"${r.title}": ${r.slides} slides (a title slide and a page each) at ${r.width}×${r.height}.\n${r.pages.filter((p) => !p.error).map((p) => `- slide ${p.slide}: ${p.title} (${p.final_url})${p.access ? ` [${p.access.verdict_text}]` : ''}`).join('\n')}${failed(r.pages)}${fileLine('PowerPoint', r.files?.slides)}`,
  warc: (r) => {
    const L = r.left_out;
    const cut = [L.over_size && `${L.over_size} answers over the plan's size limit`, L.over_count && `${L.over_count} requests over the limit of ${r.cap_records}`].filter(Boolean);
    return `WARC 1.1: ${r.exchanges} requests with their answers (${r.records} records), ${Math.round(r.body_bytes / 1024)} KB of content.${r.redacted ? ' Logins were taken out.' : ' Logins were kept.'}${cut.length ? ` Cut to fit: ${cut.join('; ')}.` : ''}${L.no_body ? ` ${L.no_body} answers had no body to keep.` : ''}\n${r.pages.map((p) => `- ${p.final_url || p.url}: ${p.error ? `left out (${p.message || p.error})` : `HTTP ${p.http_status}, ${p.records} requests${p.access ? ` [${p.access.verdict_text}]` : ''}`}`).join('\n')}${fileLine('WARC', r.files?.page)}`;
  },
  'contact-sheet': (r, head) => `${head(r)}\n${r.pictures} pages on the sheet, ${r.columns} a row${r.stopped && r.stopped !== 'done' ? ` (stopped: ${r.stopped})` : ''}.\n${r.pages.map((p) => `- ${p.final_url || p.url}${p.title ? ` "${p.title}"` : ''}${p.error ? `: ${p.message || p.error}` : ''}`).join('\n')}${fileLine('Picture', r.files?.sheet)}${fileLine('Page', r.files?.['contact-sheet'])}`,
};

// → the text of an answer, or null for another tool.
export const exportToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));

export function registerExports({ server, z, tool, pageInput, run }) {
  const page = ({ url, country, max_wait: maxWait, browser }) => ({ url, country, max_wait: maxWait, browser });
  const urls = z.array(z.string().url()).max(40).optional().describe('More pages after url, opened one after another');
  const add = (name, id, description, extra = {}) => server.registerTool(name, { description, inputSchema: { ...pageInput, ...extra } }, tool(async (a) => run(id, { ...page(a), ...Object.fromEntries(Object.keys(extra).map((k) => [k, a[k]])) })));
  add('website_to_ebook', 'ebook', 'An article, or a few pages as chapters, as an e-book: the main text picked out as a reader view does (headings, paragraphs, lists, tables, code, pictures; no menus or ads), written as EPUB 3 and FB2. Links to the files, and what a limit left out.', {
    urls: urls.describe('More pages as chapters (3 in all on the free plan)'),
    formats: z.array(z.enum(['epub', 'fb2'])).min(1).optional().describe('Default both'),
    images: z.boolean().optional().describe('The pictures of the text (default true)'),
    title: z.string().max(200).optional(), author: z.string().max(200).optional(),
  });
  add('website_to_slides', 'slides', 'Pages as a PowerPoint (.pptx): a title slide, then a slide for each page with its title, a picture of its first screen and its address as a link.', {
    urls: urls.describe('More pages, a slide each (5 in all on the free plan)'),
    size: z.union([z.enum(['phone', 'tablet', 'laptop', 'desktop']), z.object({ width: z.number().int(), height: z.number().int() })]).optional().describe('Screen size of the pictures (default laptop)'),
    title: z.string().max(200).optional(),
  });
  add('website_to_warc', 'warc', 'A page load, or a few, as a WARC 1.1 web archive: a request and a response record for every request the browser made. Logins are taken out unless redact is false. Link to the file and what a limit left out.', {
    urls: urls.describe('More pages into the same file (3 in all on the free plan)'),
    redact: z.boolean().optional().describe('Take out logins (default true)'),
    scroll: z.boolean().optional().describe('Scroll each page down first (default false)'),
  });
  add('contact_sheet', 'contact-sheet', 'Thumbnails of a site\'s pages on one sheet, as a picture and as an HTML page with links: from a crawl of the site (one page at a time, as robots.txt allows) or from a list of its pages.', {
    max_pages: z.number().int().min(1).max(100).optional().describe('Default 12; 10 at most on the free plan'),
    max_depth: z.number().int().min(0).max(10).optional(),
    urls: urls.describe('Only these pages of the site; links aren\'t followed then'),
    columns: z.number().int().min(2).max(6).optional(),
  });
}
