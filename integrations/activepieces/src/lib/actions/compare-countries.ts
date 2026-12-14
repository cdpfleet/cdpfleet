import { HttpMethod } from '@activepieces/pieces-common';
import { Property, createAction } from '@activepieces/pieces-framework';
import { cdpfleetAuth } from '../auth';
import { cdpfleetApi } from '../common/client';
import { cdpfleetProps } from '../common/props';

export const compareCountries = createAction({
  auth: cdpfleetAuth,
  name: 'compare_countries',
  classification: 'READ',
  displayName: 'Compare Countries',
  description: 'Load the same page from 2 to 5 countries and see what differs.',
  audience: 'both',
  aiMetadata: {
    description:
      'Loads one URL from 2 to 5 countries at once and returns the text each country gets, with a diff against the first. Use it for prices, language or availability that depend on the country. Safe to retry.',
    idempotent: true,
  },
  props: {
    url: cdpfleetProps.url(),
    countries: Property.Array({
      displayName: 'Countries',
      description: '2 to 5 two-letter country codes, for example us and de. The others are compared with the first.',
      required: true,
    }),
  },
  async run({ auth, propsValue }) {
    const countries = propsValue.countries.map((country) => String(country).trim().toLowerCase()).filter(Boolean);
    const { results, diff } = await cdpfleetApi.request<GeoResponse>({
      apiKey: auth.secret_text,
      method: HttpMethod.POST,
      path: '/functions/geo',
      body: { url: propsValue.url.trim(), countries, formats: ['markdown'] },
    });
    return countries.map((country) => ({
      country,
      url: results[country]?.url ?? null,
      http_status: results[country]?.status ?? null,
      content: results[country]?.markdown ?? null,
      difference: diff?.markdown?.[country] ?? null,
      error: results[country]?.error ?? null,
    }));
  },
});

type GeoResponse = {
  results: Record<string, { url?: string; status?: number; markdown?: string; error?: unknown }>;
  diff?: { markdown?: Record<string, string | null> };
};
