import { z } from 'zod';

import type { LmsEvent } from './case.ts';

export const LMS_EVENTS_EXCHANGE = 'lms.events';
export const LMS_EVENTS_QUEUE = 'lms.events.cases';
export const LMS_EVENTS_DEAD_LETTERS = 'lms.events.cases.dead';

export const lmsEventSchema: z.ZodType<LmsEvent> = z.object({
  eventId: z.string(),
  caseId: z.uuid(),
  orderId: z.string(),
  sequence: z.number().int().positive(),
  status: z.enum(['in_production', 'shipped', 'cancelled']),
  trackingNumber: z.string().optional(),
});
