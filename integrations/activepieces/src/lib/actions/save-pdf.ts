import { HttpMethod } from '@activepieces/pieces-common';
import { Property, createAction } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps, pageBody } from '../common/props';

export const savePdf = createAction({
  auth: cdpfleetAuth,
  name: 'save_pdf',
  classification: 'READ',
  displayName: 'Save Page as PDF',
  description: 'Save a page as a PDF file.',
  audience: 'both',
  aiMetadata: {
    description: 'Opens a URL in a real browser and returns the page as a PDF file. For an image use Take Screenshot. Each call stores a new file.',
    idempotent: false,
  },
  props: {
    url: cdpfleetProps.url(),
    format: Property.StaticDropdown({
      displayName: 'Page Size',
      required: true,
      defaultValue: 'A4',
      options: {
        options: [
          { label: 'A4', value: 'A4' },
          { label: 'Letter', value: 'Letter' },
        ],
      },
    }),
    country: cdpfleetProps.country(),
  },
  async run({ auth, propsValue, files }) {
    const data = await cdpfleetApi.request<ArrayBuffer>({
      apiKey: auth.secret_text,
      method: HttpMethod.POST,
      path: '/functions/pdf',
      body: { ...pageBody(propsValue), format: propsValue.format },
      file: true,
    });
    const file = await files.write({ fileName: 'page.pdf', data: Buffer.from(data) });
    return { url: propsValue.url, file };
  },
});
