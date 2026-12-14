import { HttpMethod } from '@activepieces/pieces-common';
import { Property, createAction } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps, pageBody } from '../common/props';

export const readPage = createAction({
  auth: cdpfleetAuth,
  name: 'read_page',
  classification: 'READ',
  displayName: 'Read Page',
  description: 'Open a page in a real browser and get its content.',
  audience: 'both',
  aiMetadata: {
    description:
      'Opens a URL in a real browser and returns its content as Markdown, text or HTML, with its links. Use it to read a page whose address you know, including pages that need JavaScript. Safe to retry.',
    idempotent: true,
  },
  props: {
    url: cdpfleetProps.url(),
    format: Property.StaticDropdown({
      displayName: 'Content Format',
      description: 'Markdown keeps headings and links and suits AI steps.',
      required: true,
      defaultValue: 'markdown',
      options: {
        options: [
          { label: 'Markdown', value: 'markdown' },
          { label: 'Plain Text', value: 'text' },
          { label: 'HTML', value: 'html' },
        ],
      },
    }),
    country: cdpfleetProps.country(),
  },
  async run({ auth, propsValue }) {
    const { format } = propsValue;
    const page = await cdpfleetApi.request<Record<string, unknown>>({
      apiKey: auth.secret_text,
      method: HttpMethod.POST,
      path: '/functions/scrape',
      body: { ...pageBody(propsValue), formats: [format, 'links'] },
    });
    return {
      url: page['url'],
      http_status: page['status'],
      content: page[format],
      links: page['links'],
      partly_loaded: page['partial'] === true,
    };
  },
});
