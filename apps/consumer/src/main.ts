import { Client, Connection, WorkflowNotFoundError } from '@temporalio/client';
import amqp from 'amqplib';

import type { LmsEvent } from '@demo/contracts';
import { LMS_EVENTS_QUEUE, lmsEventSchema } from '@demo/contracts/lms-events';
import { declareLmsEvents } from '@demo/contracts/lms-topology';
import { caseWorkflowId, lmsEventReceived } from '@demo/contracts/workflow';

const temporal = new Client({
  connection: await Connection.connect({ address: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233' }),
});
const rabbit = await amqp.connect(process.env.RABBITMQ_URL ?? 'amqp://localhost:5672');
rabbit.on('error', (error) => console.error('RabbitMQ connection failed', error.message));
rabbit.on('close', () => process.exit(1)); // Docker restarts the process, which reconnects

const channel = await rabbit.createChannel();
await declareLmsEvents(channel);
await channel.prefetch(10);

await channel.consume(LMS_EVENTS_QUEUE, async (message) => {
  if (!message) return process.exit(1); // the queue was deleted

  const event = parse(message.content);
  if (!event) return channel.nack(message, false, false);

  try {
    const result = await forward(event);
    if (result === 'unknown_case') channel.nack(message, false, false);
    else channel.ack(message);
  } catch (error) {
    console.error(`Could not forward ${event.eventId}, trying again`, error);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    channel.nack(message, false, true);
  }
});
console.log('Waiting for LMS events');

async function forward(event: LmsEvent): Promise<'forwarded' | 'case_closed' | 'unknown_case'> {
  const handle = temporal.workflow.getHandle(caseWorkflowId(event.caseId));
  try {
    await handle.signal(lmsEventReceived, event);
    return 'forwarded';
  } catch (error) {
    if (!(error instanceof WorkflowNotFoundError)) throw error;
  }
  // Temporal gives the same error for a finished case, where a repeated event is harmless.
  try {
    await handle.describe();
    return 'case_closed';
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) return 'unknown_case';
    throw error;
  }
}

function parse(content: Buffer): LmsEvent | undefined {
  try {
    return lmsEventSchema.parse(JSON.parse(content.toString()));
  } catch {
    return undefined;
  }
}
