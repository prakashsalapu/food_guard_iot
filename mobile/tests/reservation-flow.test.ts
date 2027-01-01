import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findReservation, withReservationDeadline } from '../src/lib/reservation-flow.ts';
import { foodAmount, foodDate, foodQuantity, pickupLocality } from '../src/lib/food-display.ts';
import { statusColors } from '../src/lib/status-colors.ts';

test('a hung reservation finishes with a timeout and aborts the request', async () => {
  let signal: AbortSignal | undefined;
  await assert.rejects(withReservationDeadline(s => { signal = s; return new Promise(() => {}); }, 10), /timed out/);
  assert.equal(signal?.aborted, true);
});

test('ambiguous reservations are recovered by donation id across request pages', async () => {
  const paths: string[] = [];
  const request = async <T>(path: string): Promise<T> => {
    paths.push(path);
    return (paths.length === 1 ? { data: [{ id:'old', donationId:'other', deliveryId:'d0', status:'ACCEPTED' }], nextCursor:'next' } : { data:[{ id:'request', donationId:'target', deliveryId:'delivery', status:'ACCEPTED' }], nextCursor:null }) as T;
  };
  assert.deepEqual(await findReservation(request, 'target'), { requestId:'request', deliveryId:'delivery' });
  assert.match(paths[1], /cursor=next/);
});

test('a failed reservation check does not pretend the request is absent', async () => {
  await assert.rejects(findReservation(async () => { throw new Error('offline'); }, 'target'), /offline/);
});

test('food quantities remove redundant zeroes while retaining decimals', () => {
  assert.equal(foodAmount('3.000', 'SERVING'), '3 servings');
  assert.equal(foodAmount('1.000', 'SERVING'), '1 serving');
  assert.equal(foodAmount('2.500', 'KG'), '2.5 kg');
  assert.equal(foodQuantity('12345678901234567890.1234000'), '12345678901234567890.1234');
  assert.equal(foodAmount('0.125', 'KG'), '0.125 kg');
  assert.equal(foodDate('invalid'), 'Unavailable');
  assert.match(foodDate('2026-12-31T12:34:00'), /^31 Dec 2026 · 12:34 PM$/);
});

test('dark status chips use readable non-white surfaces', () => {
  assert.deepEqual(statusColors('AVAILABLE', true), { color: '#46EAA0', backgroundColor: '#123B28' });
  assert.deepEqual(statusColors('REJECTED', true), { color: '#FF777E', backgroundColor: '#3B2224' });
});

test('pickup locality never returns a complete or unstructured address', () => {
  assert.equal(pickupLocality('QQPH+4J2, Ravikamatam, Medivada, Andhra Pradesh, 531025, India'), 'Medivada');
  assert.equal(pickupLocality('Ravikamatam, Medivada, Andhra Pradesh 531025, India'), 'Medivada');
  assert.equal(pickupLocality('123 Main Street, Andhra Pradesh, India'), undefined);
  assert.equal(pickupLocality('QQPH+4J2, Andhra Pradesh, 531025, India'), undefined);
  assert.equal(pickupLocality(undefined), undefined);
});

