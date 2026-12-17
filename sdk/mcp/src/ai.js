// Page tools that ask the user's own AI model (cdpfleet.com/docs/functions/page-tools, from ask-page on), registered by
// tools.js like sites.js. They use the AI model key saved in the account: a key is never an argument here.
export const AI_NAMES = { ask_page: 'Ask a page', extract_to_format: 'Extract to a format' };

const refused = (r, head) => `${head(r)}\nThe site didn't show its page: ${r.access.verdict_text} (${r.access.indicators.join('; ')}).`;
const cut = (r) => (r.truncated ? '\nThe page is longer than one run reads: only its first part was used.' : '');
const TEXT = {
  'ask-page': (r, head) => `${head(r)}\n${!r.answered ? 'The page doesn\'t answer this.' : `${r.answer}\n\n${r.confirmed ? `Found on the page:\n${r.quotes.map((q) => `> ${q}`).join('\n')}` : 'Not confirmed: the passage the model gave isn\'t on the page. Don\'t rely on this answer.'}`}${cut(r)}`,
  'extract-format': (r, head) => `${head(r)}\n${JSON.stringify(r.data)}${r.left_out.length ? `\n\nLeft out (null now), our check failed:\n${r.left_out.slice(0, 50).map((x) => `- ${x.path}: ${JSON.stringify(x.value)} (${x.reason})`).join('\n')}` : ''}${r.derived.length ? `\n\nNot on the page word for word: ${r.derived.slice(0, 50).join(', ')}` : ''}${cut(r)}`,
};
// → the text of an answer, or null for another tool.
export const aiToolText = (id, r, head) => (!Object.hasOwn(TEXT, id) ? null : r.access ? refused(r, head) : TEXT[id](r, head));

export function registerAi({ server, z, tool, pageInput, run }) {
  const model = z.string().max(200).describe('provider/model, such as openrouter/google/gemini-4-hydrogen; the provider\'s key must be saved in the account (dashboard: API keys → AI model keys). The provider bills it.');
  const add = (name, id, description, extra) => server.registerTool(name, { description, inputSchema: { url: pageInput.url, country: pageInput.country, max_wait: pageInput.max_wait, browser: pageInput.browser, model, ...extra } },
    tool(async (a) => run(id, Object.fromEntries(['url', 'country', 'max_wait', 'browser', 'model', ...Object.keys(extra)].map((k) => [k, a[k]])))));
  add('ask_page', 'ask-page', 'Ask one question about a page. The account\'s own AI model answers from the page\'s text, with the passage it rests on, which is checked to be on the page; says so when the page doesn\'t answer.', {
    question: z.string().min(1).max(1000),
  });
  add('extract_to_format', 'extract-format', 'Read a page into your own fields or JSON Schema with the account\'s own AI model. Every text, number, date and address is checked against the page; what the page doesn\'t say is null.', {
    fields: z.array(z.object({ name: z.string().max(64), type: z.enum(['text', 'number', 'integer', 'boolean', 'date', 'url', 'list']).optional(), description: z.string().max(300).optional() })).min(1).max(40).optional().describe('This or schema'),
    schema: z.record(z.string(), z.any()).optional().describe('A JSON Schema instead of fields'),
    many: z.boolean().optional().describe('The page has several records: answer a list'),
    instructions: z.string().max(1000).optional(),
    allow_derived: z.boolean().optional().describe('Keep values that are not on the page word for word (default false: null)'),
  });
}
