import { expect, it } from 'vitest';
import { updateArrivalState, type ArrivalState } from './arrival';

it('debounces a single outside reading but accepts repeated outside or unavailable results', () => {
  const arrived: ArrivalState = { status: 'arrived', awayCount: 0, updatedAt: 1 };
  const jitter = updateArrivalState(arrived, 'away', 2);
  expect(jitter.status).toBe('arrived');
  expect(updateArrivalState(jitter, 'arrived', 3)).toEqual({ status: 'arrived', awayCount: 0, updatedAt: 3 });
  expect(updateArrivalState(jitter, 'away', 3).status).toBe('away');
  expect(updateArrivalState(arrived, 'unavailable', 2).status).toBe('unavailable');
});
