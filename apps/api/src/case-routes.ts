import { WorkflowNotFoundError, type Client, type WorkflowHandle } from '@temporalio/client';
import type { UpdateDefinition } from '@temporalio/common';
import { tsToMs } from '@temporalio/common/lib/time';
import { Router, type Request } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { CaseSnapshot } from '@demo/contracts';
import {
  acceptRecords,
  addRecords,
  cancelCase,
  CASE_TASK_QUEUE,
  CASE_WORKFLOW,
  caseWorkflowId,
  requestRecords,
  reviewDesign,
  uploadDesign,
  type CaseInput,
} from '@demo/contracts/workflow';

const text = z.string().trim().min(1).max(500);
const files = z.array(text).min(1).max(20);

const newCase = z.object({ id: z.uuid(), patientRef: text, clinic: text, appliance: text, records: files });
const designReview = z.discriminatedUnion('decision', [
  z.object({ version: z.number().int(), decision: z.literal('approve') }),
  z.object({ version: z.number().int(), decision: z.literal('request_changes'), comment: text }),
]);

export function caseRoutes({
  temporal,
  db,
  reminderAfterMs,
}: {
  temporal: Client;
  db: Pool;
  reminderAfterMs: number;
}) {
  const router = Router();
  router.param('id', (_req, res, next, id) => {
    if (z.uuid().safeParse(id).success) next();
    else res.status(404).json({ error: 'Case not found' });
  });

  // The browser picks the case ID, so sending the same form twice starts one workflow.
  router.post('/', async (req, res) => {
    const input: CaseInput = { ...newCase.parse(req.body), reminderAfterMs };
    await temporal.workflow.start(CASE_WORKFLOW, {
      workflowId: caseWorkflowId(input.id),
      taskQueue: CASE_TASK_QUEUE,
      workflowIdConflictPolicy: 'USE_EXISTING',
      workflowIdReusePolicy: 'REJECT_DUPLICATE',
      args: [input],
    });
    res.status(202).json({ id: input.id });
  });

  router.get('/', async (_req, res) => {
    const { rows } = await db.query('SELECT snapshot FROM cases ORDER BY created_at DESC LIMIT 50');
    res.json(rows.map((row) => row.snapshot));
  });

  router.get('/:id', async (req, res) => {
    const { id } = req.params;
    const [cases, events, notifications, pending] = await Promise.all([
      db.query('SELECT snapshot FROM cases WHERE id = $1', [id]),
      db.query('SELECT revision, actor, message, at FROM case_events WHERE case_id = $1 ORDER BY revision', [
        id,
      ]),
      db.query(
        'SELECT key, recipient AS "to", message, sent_at AS "sentAt" FROM notifications WHERE case_id = $1 ORDER BY sent_at',
        [id],
      ),
      pendingActivities(temporal, id),
    ]);
    if (!cases.rows[0]) return void res.status(404).json({ error: 'Case not found' });
    res.json({
      case: cases.rows[0].snapshot,
      events: events.rows,
      notifications: notifications.rows,
      pending,
    });
  });

  router.post('/:id/accept-records', async (req, res) => {
    const updateId = req.get('idempotency-key');
    res.json(await withCase(req.params.id, (item) => item.executeUpdate(acceptRecords, { updateId })));
  });
  router.post('/:id/request-records', async (req, res) => {
    res.json(await update(req, requestRecords, z.object({ message: text }).parse(req.body)));
  });
  router.post('/:id/add-records', async (req, res) => {
    res.json(await update(req, addRecords, z.object({ files }).parse(req.body)));
  });
  router.post('/:id/upload-design', async (req, res) => {
    res.json(await update(req, uploadDesign, z.object({ fileName: text }).parse(req.body)));
  });
  router.post('/:id/review-design', async (req, res) => {
    res.json(await update(req, reviewDesign, designReview.parse(req.body)));
  });
  router.post('/:id/cancel', async (req, res) => {
    res.json(await update(req, cancelCase, z.object({ reason: text }).parse(req.body)));
  });

  /** Runs a workflow update. Repeating a request with the same key returns the first result. */
  function update<Input>(
    req: Request<{ id: string }>,
    definition: UpdateDefinition<CaseSnapshot, [Input]>,
    input: Input,
  ) {
    const updateId = req.get('idempotency-key');
    return withCase(req.params.id, (item) => item.executeUpdate(definition, { args: [input], updateId }));
  }

  /** Gives up after ten seconds, so the browser gets an answer when no worker is running. */
  function withCase<Result>(id: string, run: (item: WorkflowHandle) => Promise<Result>) {
    return temporal.withDeadline(Date.now() + 10_000, () =>
      run(temporal.workflow.getHandle(caseWorkflowId(id))),
    );
  }

  return router;
}

async function pendingActivities(temporal: Client, caseId: string) {
  try {
    const { raw } = await temporal.workflow.getHandle(caseWorkflowId(caseId)).describe();
    return (raw.pendingActivities ?? []).map((activity) => ({
      name: activity.activityType?.name,
      attempt: activity.attempt,
      lastError: activity.lastFailure?.message,
      nextAttemptAt: activity.nextAttemptScheduleTime && tsToMs(activity.nextAttemptScheduleTime),
    }));
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) return [];
    throw error;
  }
}
