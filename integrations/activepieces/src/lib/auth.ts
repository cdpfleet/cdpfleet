import { HttpMethod } from '@activepieces/pieces-common';
import { PieceAuth } from '@activepieces/pieces-framework';
import { cdpfleetApi } from './common/client';

export const cdpfleetAuth = PieceAuth.SecretText({
  displayName: 'API Key',
  description: `1. Sign in at https://cdpfleet.com/app (or create an account).
2. Open **API keys** and copy a key.
3. Paste it here.`,
  required: true,
  validate: async ({ auth }) => {
    try {
      await cdpfleetApi.request({ apiKey: auth, method: HttpMethod.GET, path: '/me' });
      return { valid: true };
    } catch (error) {
      return { valid: false, error: (error as Error).message };
    }
  },
});
