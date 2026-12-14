import { HttpMethod } from '@activepieces/pieces-common';
import { Property, createAction } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps } from '../common/props';

const MAX_POLLS = 5;

export const checkPage = createAction({
  auth: cdpfleetAuth,
  name: 'check_page',
  classification: 'READ',
  displayName: 'Check Page',
  description: 'Check a page for errors, broken links, SEO issues or missing security headers.',
  audience: 'both',
  aiMetadata: {
    description:
      'Checks one URL and returns what is wrong with it: JavaScript errors and failed requests, broken links, SEO tags, or security headers. Pick one check per call. Can take a few minutes. Safe to retry.',
    idempotent: true,
  },
  props: {
    url: cdpfleetProps.url(),
    check: Property.StaticDropdown({
      displayName: 'Check',
      description: 'What to look for on the page.',
      required: true,
      defaultValue: 'page-health',
      options: {
        options: [
          { label: 'Page Health (errors and failed requests)', value: 'page-health' },
          { label: 'Broken Links', value: 'broken-links' },
          { label: 'SEO', value: 'seo' },
          { label: 'Security Headers', value: 'security-headers' },
        ],
      },
    }),
  },
  async run({ auth, propsValue }) {
    const apiKey = auth.secret_text;
    let result = await cdpfleetApi.request<Run>({
      apiKey,
      method: HttpMethod.POST,
      path: `/tools/${propsValue.check}`,
      body: { url: propsValue.url.trim(), wait: 50 },
    });
    for (let i = 0; result.status === 'running' && i < MAX_POLLS; i++) {
      result = await cdpfleetApi.request<Run>({
        apiKey,
        method: HttpMethod.GET,
        path: `/tools/runs/${result.run_id}?wait=50`,
      });
    }
    if (result.status === 'running') {
      throw new Error(`The check is still running. Read it later in your cdpfleet dashboard, run ${result.run_id}.`);
    }
    return result;
  },
});

type Run = { run_id: string; status: string } & Record<string, unknown>;
