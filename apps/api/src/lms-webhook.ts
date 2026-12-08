import { createHmac, timingSafeEqual } from 'node:crypto';

import type { ConfirmChannel } from 'amqplib';
import express, { Router } from 'express';

import { LMS_EVENTS_EXCHANGE, lmsEventSchema } from '@demo/contracts/lms-events';

/** Checks the event, stores it in the queue and answers. The consumer does the rest. */
export function lmsWebhook({ channel, secret }: { channel: ConfirmChannel; secret: string }) {
  const router = Router();

  router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !isSigned(req.body, req.get('x-lms-signature'), secret)) {
      return void res.status(401).json({ error: 'Invalid signature' });
    }
    const event = lmsEventSchema.parse(JSON.parse(req.body.toString()));
    channel.publish(LMS_EVENTS_EXCHANGE, `order.${event.status}`, Buffer.from(JSON.stringify(event)), {
      persistent: true,
      messageId: event.eventId,
      contentType: 'application/json',
    });
    await channel.waitForConfirms();
    res.sendStatus(202);
  });

  return router;
}

function isSigned(body: Buffer, signature: string | undefined, secret: string) {
  const expected = createHmac('sha256', secret).update(body).digest();
  const received = Buffer.from(signature ?? '', 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
