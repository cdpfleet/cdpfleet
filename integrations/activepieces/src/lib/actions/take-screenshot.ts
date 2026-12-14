import { HttpMethod } from '@activepieces/pieces-common';
import { Property, createAction } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps, pageBody } from '../common/props';

export const takeScreenshot = createAction({
  auth: cdpfleetAuth,
  name: 'take_screenshot',
  classification: 'READ',
  displayName: 'Take Screenshot',
  description: 'Take a screenshot of a page in a real browser.',
  audience: 'both',
  aiMetadata: {
    description:
      'Takes a PNG screenshot of a URL in a real browser and returns a file. Use it when how the page looks matters; to read its text use Read Page. Each call stores a new file.',
    idempotent: false,
  },
  props: {
    url: cdpfleetProps.url(),
    fullPage: Property.Checkbox({
      displayName: 'Full Page',
      description: 'Capture the whole page instead of the visible part.',
      required: false,
      defaultValue: false,
    }),
    country: cdpfleetProps.country(),
  },
  async run({ auth, propsValue, files }) {
    const data = await cdpfleetApi.request<ArrayBuffer>({
      apiKey: auth.secret_text,
      method: HttpMethod.POST,
      path: '/functions/screenshot',
      body: { ...pageBody(propsValue), full_page: propsValue.fullPage === true, format: 'png' },
      file: true,
    });
    const file = await files.write({ fileName: 'screenshot.png', data: Buffer.from(data) });
    return { url: propsValue.url, file };
  },
});
