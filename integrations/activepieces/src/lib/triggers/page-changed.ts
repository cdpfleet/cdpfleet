import { HttpMethod } from '@activepieces/pieces-common';
import { Property, TriggerStrategy, createTrigger } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps, pageBody } from '../common/props';

const STORE_KEY = 'monitorId';

const sampleData = {
  monitor_id: '0b0f7a52-3f0c-4a53-8f53-5a4c5b0f2d10',
  change_id: '5d7f0f7e-6f2a-4f2e-9c39-0f5a0d4b1c11',
  url: 'https://example.com/pricing',
  at: '2026-12-14T09:00:00.000Z',
  added: 1,
  removed: 1,
  diff: '--- before\n+++ after\n@@ -1 +1 @@\n-Basic 10 USD\n+Basic 12 USD',
  snapshot_url: 'https://cdpfleet.com/',
};

export const pageChanged = createTrigger({
  auth: cdpfleetAuth,
  name: 'page_changed',
  classification: 'READ',
  displayName: 'Page Changed',
  description: 'Triggers when the content of a web page changes. Needs a paid cdpfleet plan.',
  aiMetadata: {
    description: 'Fires when the text of a watched page, or one part of it, differs from the last check. Carries a diff of what changed.',
  },
  props: {
    url: cdpfleetProps.url(),
    every: Property.StaticDropdown({
      displayName: 'Check Every',
      description: 'How often to load the page. Each check uses browser time on your plan.',
      required: true,
      defaultValue: '1h',
      options: {
        options: [
          { label: '15 Minutes', value: '15m' },
          { label: 'Hour', value: '1h' },
          { label: 'Day', value: '1d' },
          { label: 'Week', value: '1w' },
        ],
      },
    }),
    selector: Property.ShortText({
      displayName: 'CSS Selector',
      description: 'Compare only this part of the page, for example .price. Leave empty for the whole page.',
      required: false,
    }),
    country: cdpfleetProps.country(),
  },
  type: TriggerStrategy.WEBHOOK,
  sampleData,
  async onEnable({ auth, propsValue, store, webhookUrl }) {
    const selector = propsValue.selector?.trim();
    const monitor = await cdpfleetApi.request<{ monitor_id: string }>({
      apiKey: auth.secret_text,
      method: HttpMethod.POST,
      path: '/monitors',
      body: {
        ...pageBody(propsValue),
        every: propsValue.every,
        ...(selector ? { selector } : {}),
        deliver: { webhook: { url: webhookUrl } },
      },
    });
    await store.put(STORE_KEY, monitor.monitor_id);
  },
  async onDisable({ auth, store }) {
    const monitorId = await store.get<string>(STORE_KEY);
    if (!monitorId) {
      return;
    }
    await cdpfleetApi.request({ apiKey: auth.secret_text, method: HttpMethod.DELETE, path: `/monitors/${monitorId}` });
    await store.delete(STORE_KEY);
  },
  // The monitor also reports failed checks (monitor.error), which are not changes.
  async run({ payload, store }) {
    const { type, data } = payload.body as { type?: string; data?: { monitor_id?: string } };
    const monitorId = await store.get<string>(STORE_KEY);
    return type === 'monitor.change' && data && data.monitor_id === monitorId ? [data] : [];
  },
  async test() {
    return [sampleData];
  },
});
