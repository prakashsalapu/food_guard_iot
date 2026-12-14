import { z } from 'zod';
import { publicRoleSchema } from './contracts';

const route = z.object({ flowId: z.uuid(), role: publicRoleSchema.optional() });
export function readGoogleRoute(state: unknown) {
  return route.safeParse(state).data;
}
