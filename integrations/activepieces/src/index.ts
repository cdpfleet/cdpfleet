import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { PieceCategory, createPiece } from '@activepieces/pieces-framework';
import { checkPage } from './lib/actions/check-page';
import { compareCountries } from './lib/actions/compare-countries';
import { readPage } from './lib/actions/read-page';
import { savePdf } from './lib/actions/save-pdf';
import { takeScreenshot } from './lib/actions/take-screenshot';
import { cdpfleetAuth } from './lib/auth';
import { pageChanged } from './lib/triggers/page-changed';

export const cdpfleet = createPiece({
  displayName: 'cdpfleet',
  description: 'Read, screenshot and check web pages in real browsers, and start flows when a page changes.',
  minimumSupportedRelease: '0.88.2',
  logoUrl: 'https://cdpfleet.com/assets/landing/brand/logo.svg',
  categories: [PieceCategory.DEVELOPER_TOOLS],
  authors: ['cdpfleet'],
  auth: cdpfleetAuth,
  actions: [
    readPage,
    takeScreenshot,
    savePdf,
    compareCountries,
    checkPage,
    createCustomApiCallAction({
      auth: cdpfleetAuth,
      baseUrl: () => 'https://cdpfleet.com/v1',
      authMapping: async (auth) => ({ 'x-api-key': auth.secret_text }),
    }),
  ],
  triggers: [pageChanged],
});
