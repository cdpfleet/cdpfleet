import { Property } from '@activepieces/pieces-framework';

export const cdpfleetProps = {
  url: () =>
    Property.ShortText({
      displayName: 'Page URL',
      description: 'The public address of the page, for example https://example.com. Use sites you own or are allowed to access.',
      required: true,
    }),
  country: () =>
    Property.ShortText({
      displayName: 'Country',
      description: 'Two-letter code of the country to load the page from, for example de.',
      required: false,
    }),
};

export function pageBody({ url, country }: { url: string; country?: string }): Record<string, unknown> {
  const code = country?.trim().toLowerCase();
  return { url: url.trim(), ...(code ? { country: code } : {}) };
}
