import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoUploadError } from '../src/lib/photo-upload-error.ts';

test('photo upload failures distinguish retryable and image validation errors', () => {
  assert.match(photoUploadError(413), /too large/);
  assert.match(photoUploadError(415), /format/);
  assert.match(photoUploadError(429), /Wait/);
  assert.match(photoUploadError(503), /could not save the photo/);
  assert.match(photoUploadError(), /connection/);
  assert.match(photoUploadError(undefined, undefined, true), /timed out/);
  assert.equal(photoUploadError(403, 'Access denied.'), 'Access denied.');
});
