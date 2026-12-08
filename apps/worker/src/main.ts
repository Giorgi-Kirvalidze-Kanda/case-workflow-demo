import { fileURLToPath } from 'node:url';

import { NativeConnection, Worker } from '@temporalio/worker';
import pg from 'pg';

import { CASE_TASK_QUEUE } from '@demo/contracts/workflow';

import { createCaseActivities } from './activities/cases.ts';
import { createLmsActivities } from './activities/lms.ts';

const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://demo:demo@localhost:5432/demo',
});
db.on('error', (error) => console.error('Idle database connection failed', error.message));
const connection = await NativeConnection.connect({
  address: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
});

const worker = await Worker.create({
  connection,
  taskQueue: CASE_TASK_QUEUE,
  workflowsPath: fileURLToPath(new URL('./case-workflow.ts', import.meta.url)),
  activities: {
    ...createCaseActivities(db),
    ...createLmsActivities(process.env.LMS_URL ?? 'http://localhost:4000'),
  },
});

try {
  await worker.run();
} finally {
  await connection.close();
  await db.end();
}
