import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { monitoringRisk, monitoringSafety } from '../src/lib/monitoring.ts';

test('monitoring risk never treats unknown or missing telemetry as safe', () => {
  assert.equal(monitoringRisk('HOLD'), 'On hold - review required');
  assert.equal(monitoringRisk('WARNING'), 'Warning - inspect conditions');
  assert.equal(monitoringRisk('MONITORING'), 'Monitoring - no configured anomaly detected');
  assert.equal(monitoringRisk(undefined), 'Reading unavailable');
  assert.equal(monitoringRisk('UNKNOWN'), 'Reading unavailable');
});

test('monitoring alerts retain website safety guidance', () => {
  assert.match(monitoringSafety('EXPIRED'), /Do not continue delivery/);
  assert.match(monitoringSafety('MONITORING_STALE'), /Manually inspect/);
  assert.match(monitoringSafety('SPOILAGE'), /Stop transport/);
  assert.equal(monitoringSafety('OTHER_CAUSE'), 'Other cause');
});
