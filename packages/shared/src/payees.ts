import { z } from './zod-config.ts';
import { sealed, shareId } from './fields.ts';

export const addPayeeRequest = z.strictObject({ id: shareId, sealed: sealed(29, 2048) });
export const listPayeesResponse = z.object({
  payees: z.array(z.object({ id: z.string(), sealed: z.string() })),
});
