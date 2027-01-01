import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consumePublishedDonation, rememberPublishedDonation } from '../src/lib/donation-publication-notice.ts';

test('a publication notice is shown only once for the confirmed donation', () => {
  assert.equal(consumePublishedDonation('other'), false);
  rememberPublishedDonation('saved-id');
  assert.equal(consumePublishedDonation('other'), false);
  assert.equal(consumePublishedDonation('saved-id'), true);
  assert.equal(consumePublishedDonation('saved-id'), false);
});
