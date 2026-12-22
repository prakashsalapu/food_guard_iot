import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '../src/generated/prisma/client.js';
import { syncRequirementFromDelivery } from '../src/allocation/requirement-status.js';
import type { Tx } from '../src/donations/repository.js';

function fixture(status: string, delivery: string, completed = false, available = true) {
  const events: Array<{ from_state: string; to_state: string }> = [];
  let current = status;
  let statement = '';
  const tx = {
    $queryRaw: async (query: Prisma.Sql | TemplateStringsArray) => {
      if (Array.isArray(query)) return [{ available }];
      const sql = query as Prisma.Sql;
      statement = sql.text;
      const [to, , from, expectedDelivery] = sql.values;
      if (current !== from || delivery !== expectedDelivery || (to === 'FULFILLED' && !completed)) return [];
      current = String(to);
      return [{ id: 'requirement' }];
    },
    auditLog: { create: async ({ data }: { data: { from_state: string; to_state: string } }) => { events.push(data); return {}; } },
  } as unknown as Tx;
  return { tx, events, get status() { return current; }, get statement() { return statement; } };
}

for (const [action, delivery] of [['claim', 'ASSIGNED'], ['pickup', 'PICKED_UP'], ['transit', 'IN_TRANSIT']] as const) {
  test(`${action} advances an accepted requirement only once`, async () => {
    const f = fixture('ACCEPTED', delivery);
    await syncRequirementFromDelivery(f.tx, 'delivery', action, 'actor', 'trace');
    await syncRequirementFromDelivery(f.tx, 'delivery', action, 'actor', 'trace');
    assert.equal(f.status, 'IN_PROGRESS');
    assert.equal(f.events.length, 1);
    assert.match(f.statement, /r\.reservation_id=d\.request_id/);
    assert.match(f.statement, /r\.status=/);
    assert.match(f.statement, /d\.status=/);
  });
}
test('confirmed delivery completes only an in-progress requirement and is idempotent', async () => {
  const f = fixture('IN_PROGRESS', 'DELIVERED', true);
  await syncRequirementFromDelivery(f.tx, 'delivery', 'volunteer-receipt', 'actor', 'trace');
  await syncRequirementFromDelivery(f.tx, 'delivery', 'volunteer-receipt', 'actor', 'trace');
  assert.equal(f.status, 'FULFILLED');
  assert.equal(f.events.length, 1);
  assert.match(f.statement, /d\.completed_at IS NOT NULL/);
});
test('unconfirmed, invalid and outdated events cannot advance or roll back status', async () => {
  for (const [status, delivery, action, completed] of [
    ['IN_PROGRESS', 'IN_TRANSIT', 'volunteer-receipt', false],
    ['IN_PROGRESS', 'DELIVERED', 'volunteer-receipt', false],
    ['ACCEPTED', 'DELIVERED', 'volunteer-receipt', true],
    ['FULFILLED', 'ASSIGNED', 'claim', true],
    ['CANCELLED', 'PICKED_UP', 'pickup', false],
  ] as const) {
    const f = fixture(status, delivery, completed);
    await syncRequirementFromDelivery(f.tx, 'delivery', action, 'actor', 'trace');
    assert.equal(f.status, status);
    assert.equal(f.events.length, 0);
  }
});
test('regular deliveries remain unaffected when the requirement migration is absent', async () => {
  const f = fixture('ACCEPTED', 'ASSIGNED', false, false);
  await syncRequirementFromDelivery(f.tx, 'delivery', 'claim', 'actor', 'trace');
  assert.equal(f.events.length, 0);
  assert.equal(f.statement, '');
});
