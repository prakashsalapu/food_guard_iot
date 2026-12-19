import { randomUUID } from 'node:crypto';
import { transaction } from '../donations/repository.js';
import { closeBeforePickup } from '../donations/service.js';
import { sweepCustody } from '../deliveries/monitoring.js';

export async function expireBatch() {
  // One transaction per lot keeps donation and attempt locks short across replicas.
  for (let n = 0; n < 25; n++) {
    const expired = await transaction(async (tx) => {
      const [due] = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT id FROM donations
        WHERE status IN ('AVAILABLE','RESERVED') AND use_by<=clock_timestamp()
        ORDER BY use_by,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!due) return false;
      const lot = await tx.donation.findUniqueOrThrow({
        where: { id: due.id },
      });
      await closeBeforePickup(
        tx,
        lot,
        null,
        'EXPIRED',
        'Declared use-by time reached.',
        randomUUID(),
      );
      return true;
    });
    if (!expired) break;
  }
}
export function startExpiry(onError: () => void) {
  let active: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (!active)
      active = expireBatch()
        .then(sweepCustody)
        .catch(onError)
        .finally(() => {
          active = undefined;
        });
  }, 5000);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await active;
  };
}
