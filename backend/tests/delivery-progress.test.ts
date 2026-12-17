import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deliveryProgress, heldStage, headingRecorded } from '../src/deliveries/progress.js';

test('existing transit/delivered records imply every mandatory predecessor without invented dates', () => {
  for (const status of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
    const progress = deliveryProgress({ status });
    const current = progress.steps.findIndex(step => step.id === status);
    assert.ok(progress.steps.slice(0, current).every(step => step.state === 'completed'));
    assert.ok(progress.steps.every(step => step.timestamp === null));
  }
  assert.ok(deliveryProgress({ status: 'DELIVERED' }).steps.every(step => step.state === 'completed'));
});

test('hold and resume restore the actual custody stage, including historical holds', () => {
  for (const stage of ['PICKED_UP', 'IN_TRANSIT']) {
    const progress = deliveryProgress({ status: 'HOLD', checklist: { heldStage: stage } });
    assert.equal(progress.phase, stage);
    assert.equal(progress.label, 'On Hold');
    assert.equal(progress.steps.find(step => step.id === stage)?.state, 'blocked');
    assert.equal(heldStage({ status: 'HOLD' }, [{ from_state: stage, to_state: 'HOLD', timestamp: '2026-12-17T10:00:00Z' }]), stage);
    const resumed = deliveryProgress({ status: stage, checklist: { resumedAt: '2026-12-17T10:10:00Z' } });
    assert.equal(resumed.current, 'RESUMED');
    assert.equal(resumed.phase, stage);
    assert.equal(resumed.steps.find(step => step.id === stage)?.state, 'active');
  }
  assert.equal(heldStage({ status: 'HOLD' }), 'PICKED_UP');
});

test('cancelled and rejected deliveries block remaining work and retain only recorded timestamps', () => {
  const events = [{ to_state: 'ASSIGNED', timestamp: '2026-12-17T10:00:00Z' }, { to_state: 'CANCELLED', timestamp: '2026-12-17T10:01:00Z' }];
  const cancelled = deliveryProgress({ status: 'CANCELLED' }, events);
  assert.equal(cancelled.steps[0]!.state, 'completed');
  assert.ok(cancelled.steps.slice(1).every(step => step.state === 'blocked' && step.timestamp === null));
  assert.equal(cancelled.timestamp, '2026-12-17T10:01:00.000Z');
  assert.equal(deliveryProgress({ status: 'REJECTED', pickup_at: new Date() }).steps[3]!.state, 'blocked');
});

test('release discards previous assignment progress; heading timestamps must be valid', () => {
  const progress = deliveryProgress({ status: 'ASSIGNED' }, [
    { to_state: 'HEADING_TO_PICKUP', timestamp: '2026-12-17T10:00:00Z' },
    { to_state: 'AWAITING_CLAIM', timestamp: '2026-12-17T10:01:00Z' },
    { to_state: 'ASSIGNED', timestamp: '2026-12-17T10:02:00Z' },
  ]);
  assert.equal(progress.steps[1]!.state, 'pending');
  assert.equal(progress.steps[1]!.timestamp, null);
  assert.equal(headingRecorded({ status: 'ASSIGNED', checklist: { headingToPickupAt: 'invalid' } }), false);
});

test('GPS events do not move stage timestamps and legacy resume does not overwrite pickup time', () => {
  const events = [
    { from_state: 'ASSIGNED', to_state: 'PICKED_UP', timestamp: '2026-12-17T10:00:00Z' },
    { from_state: 'PICKED_UP', to_state: 'HOLD', timestamp: '2026-12-17T10:01:00Z' },
    { from_state: 'HOLD', to_state: 'PICKED_UP', timestamp: '2026-12-17T10:02:00Z' },
    { from_state: 'PICKED_UP', to_state: 'PICKED_UP', timestamp: '2026-12-17T10:03:00Z' },
  ];
  const progress = deliveryProgress({ status: 'PICKED_UP' }, events);
  assert.equal(progress.current, 'RESUMED');
  assert.equal(progress.timestamp, '2026-12-17T10:02:00.000Z');
  assert.equal(progress.steps[2]!.timestamp, '2026-12-17T10:00:00.000Z');
  assert.equal(progress.events.at(-1)!.state, 'RESUMED');
});

test('sparse terminal history uses known custody evidence and waiting records cannot retain stale progress', () => {
  const cancelled = deliveryProgress({ status: 'CANCELLED', checklist: { heldStage: 'IN_TRANSIT' } });
  assert.ok(cancelled.steps.slice(0, 4).every(step => step.state === 'completed'));
  assert.equal(cancelled.steps[4]!.state, 'blocked');
  assert.ok(cancelled.steps.every(step => step.timestamp === null));
  const waiting = deliveryProgress({ status: 'AWAITING_CLAIM' }, [{ to_state: 'HEADING_TO_PICKUP', timestamp: '2026-12-17T10:00:00Z' }]);
  assert.ok(waiting.steps.every(step => step.state === 'pending' && step.timestamp === null));
  const heading = deliveryProgress({ status: 'ASSIGNED', checklist: { headingToPickupAt: '2026-12-17T10:00:00Z' } });
  assert.equal(heading.timestamp, '2026-12-17T10:00:00.000Z');
});

test('confirmed pickup and resumed pickup cannot regress to a retained heading milestone', () => {
  const progress = deliveryProgress({ status: 'PICKED_UP', pickup_at: new Date('2026-12-17T11:00:00Z'), checklist: { headingToPickupAt: '2026-12-17T10:30:00Z', heldStage: 'PICKED_UP', resumedAt: '2026-12-17T11:10:00Z' } }, [{ to_state: 'HEADING_TO_PICKUP', timestamp: '2026-12-17T10:30:00Z' }]);
  assert.equal(progress.phase, 'PICKED_UP');
  assert.notEqual(progress.current, 'HEADING_TO_PICKUP');
  assert.equal(progress.steps.find(step => step.id === 'HEADING_TO_PICKUP')?.state, 'completed');
  assert.equal(progress.steps.find(step => step.id === 'PICKED_UP')?.state, 'active');
  assert.equal(progress.steps.find(step => step.id === 'IN_TRANSIT')?.state, 'pending');
});
