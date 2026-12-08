import { fileURLToPath } from 'node:url';

import { Client, Connection } from '@temporalio/client';
import amqp from 'amqplib';
import express from 'express';
import pg from 'pg';

import { declareLmsEvents } from '@demo/contracts/lms-topology';

import { caseRoutes } from './case-routes.ts';
import { handleErrors } from './errors.ts';
import { lmsWebhook } from './lms-webhook.ts';

const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://demo:demo@localhost:5432/demo',
});
db.on('error', (error) => console.error('Idle database connection failed', error.message));

const temporal = new Client({
  connection: await Connection.connect({ address: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233' }),
});

const rabbit = await amqp.connect(process.env.RABBITMQ_URL ?? 'amqp://localhost:5672');
rabbit.on('error', (error) => console.error('RabbitMQ connection failed', error.message));
rabbit.on('close', () => process.exit(1)); // Docker restarts the process, which reconnects
const channel = await rabbit.createConfirmChannel();
await declareLmsEvents(channel);

const app = express();
app.use(
  '/webhooks/lms',
  lmsWebhook({ channel, secret: process.env.LMS_WEBHOOK_SECRET ?? 'local-demo-secret' }),
);
app.use('/api', express.json());
app.use(
  '/api/cases',
  caseRoutes({ temporal, db, reminderAfterMs: Number(process.env.REMINDER_AFTER_MS ?? 30_000) }),
);
app.use(express.static(fileURLToPath(new URL('../../web/dist', import.meta.url))));
app.use(handleErrors);

app.listen(3000, () => console.log('API on http://localhost:3000'));
