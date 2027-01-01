/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptableAccuracy, confirmedLocation, fieldErrors, passwordError } from '../src/lib/registration-validation.ts';

test('backend registration validation is mapped to visible fields', () => {
  assert.deepEqual(fieldErrors([{ field: 'adultContact', message: 'Invalid number.' }, { field: 'servicePoint.lat', message: 'Invalid location.' }, { field: 'unknown', message: 'ignored' }]), { adultContact: 'Invalid number.', servicePoint: 'Invalid location.' });
});
test('GPS and location confirmation reject inaccurate, unresolved and invalid points', () => {
  for (const value of [null, -1, 51, NaN, Infinity]) assert.equal(acceptableAccuracy(value), false);
  assert.equal(acceptableAccuracy(50), true);
  assert.equal(confirmedLocation(null), false);
  assert.equal(confirmedLocation({ point: { lat: NaN, lng: 10 }, address: 'Address' }), false);
  assert.equal(confirmedLocation({ point: { lat: 10, lng: 181 }, address: 'Address' }), false);
  assert.equal(confirmedLocation({ point: { lat: 10, lng: 10 }, address: '   ' }), false);
  assert.equal(confirmedLocation({ point: { lat: 10, lng: 10 }, address: 'A selected address' }), true);
});
test('password guidance follows the web rules and counts UTF-8 bytes', () => {
  assert.equal(passwordError('Ab1!'), 'Use at least 8 characters.');
  assert.equal(passwordError('a'.repeat(73)), 'Use at most 72 UTF-8 bytes.');
  assert.equal(passwordError('😀'.repeat(19)), 'Use at most 72 UTF-8 bytes.');
  assert.equal(passwordError('lower123!'), 'Include an uppercase letter.');
  assert.equal(passwordError('UPPER123!'), 'Include a lowercase letter.');
  assert.equal(passwordError('Letters!!'), 'Include a number.');
  assert.equal(passwordError('Letters12'), 'Include a special character.');
  assert.equal(passwordError('Letters12!'), undefined);
});
