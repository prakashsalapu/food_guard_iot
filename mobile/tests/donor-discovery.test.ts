import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverRequirements, type Requirement } from '../src/lib/donor-requirements.ts';

test('nearby discovery loads each page and sorts urgent requests by distance', async () => {
  const paths: string[] = [];
  const item = (id: string, urgent: boolean, distanceM: number | null) => ({ id, urgent, distanceM }) as Requirement;
  const request = async <T>(path: string): Promise<T> => {
    paths.push(path);
    return (paths.length === 1
      ? { data: [item('far', false, 300), item('urgent', true, 800)], nextCursor: 'next & page' }
      : { data: [item('near', false, 100), item('unknown', false, null)], nextCursor: null }) as T;
  };
  const result = await discoverRequirements(request);
  assert.deepEqual(result.map(row => row.id), ['urgent', 'near', 'far', 'unknown']);
  assert.equal(paths[0], '/v1/food-requirements?status=PENDING&sort=priority');
  assert.match(paths[1], /cursor=next%20%26%20page$/);
});

test('nearby discovery reports service failures rather than returning empty results', async () => {
  await assert.rejects(discoverRequirements(async () => { throw new Error('Service unavailable'); }), /Service unavailable/);
});
