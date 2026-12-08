import type { Channel } from 'amqplib';

import { LMS_EVENTS_DEAD_LETTERS, LMS_EVENTS_EXCHANGE, LMS_EVENTS_QUEUE } from './lms-events.ts';

/** Both sides declare the same setup, so it doesn't matter which one starts first. */
export async function declareLmsEvents(channel: Channel) {
  await channel.assertExchange(LMS_EVENTS_EXCHANGE, 'topic', { durable: true });
  await channel.assertQueue(LMS_EVENTS_DEAD_LETTERS, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.assertQueue(LMS_EVENTS_QUEUE, {
    durable: true,
    arguments: {
      'x-queue-type': 'quorum',
      'x-delivery-limit': 20,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': LMS_EVENTS_DEAD_LETTERS,
    },
  });
  await channel.bindQueue(LMS_EVENTS_QUEUE, LMS_EVENTS_EXCHANGE, 'order.*');
}
