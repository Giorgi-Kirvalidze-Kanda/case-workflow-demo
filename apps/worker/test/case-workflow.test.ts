import { fileURLToPath } from 'node:url';
import type { CaseSnapshot, LmsEvent, Notification } from '@demo/contracts';
import {
  acceptRecords,
  addRecords,
  cancelCase,
  type CaseInput,
  lmsEventReceived,
  requestRecords,
  reviewDesign,
  uploadDesign,
} from '@demo/contracts/workflow';
import { type WorkflowHandle, WorkflowUpdateFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker, type WorkflowBundleWithSourceMap } from '@temporalio/worker';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { CaseActivities, LmsActivities } from '../src/activities/types.ts';
import type { caseWorkflow } from '../src/case-workflow.ts';

const DAY = 24 * 60 * 60 * 1000;

let env: TestWorkflowEnvironment;
let workflowBundle: WorkflowBundleWithSourceMap;
let saved: CaseSnapshot[];
let notifications: Notification[];
let activities: CaseActivities & LmsActivities;

beforeAll(async () => {
  env = await TestWorkflowEnvironment.createTimeSkipping();
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL('../src/case-workflow.ts', import.meta.url)),
  });
});

afterAll(() => env?.teardown());

beforeEach(() => {
  saved = [];
  notifications = [];
  activities = {
    saveCase: async (snapshot) => void saved.push(snapshot),
    sendNotification: async (notification) => void notifications.push(notification),
    createLmsOrder: async () => ({ orderId: 'LMS-1' }),
    cancelLmsOrder: async () => 'cancelled',
  };
});

type Handle = WorkflowHandle<typeof caseWorkflow>;

async function withCase(run: (handle: Handle) => Promise<void>) {
  const id = crypto.randomUUID();
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: id,
    workflowBundle,
    activities,
  });
  const input: CaseInput = {
    id,
    patientRef: 'P-1042',
    clinic: 'Lakeside Orthodontics',
    appliance: 'Palatal expander',
    records: ['upper-arch.stl'],
    reminderAfterMs: 3 * DAY,
  };
  await worker.runUntil(async () => {
    const handle = await env.client.workflow.start<typeof caseWorkflow>('caseWorkflow', {
      workflowId: `case-${id}`,
      taskQueue: id,
      args: [input],
    });
    await until(() => saved.length > 0);
    try {
      await run(handle);
    } finally {
      // An open case with no worker would stop the test server from skipping time.
      await handle.terminate().catch(() => undefined);
    }
  });
}

async function until(condition: () => boolean) {
  await expect.poll(condition, { timeout: 5_000, interval: 20 }).toBe(true);
}

const status = () => saved.at(-1)?.status;

function lmsEvent(sequence: number, change: Pick<LmsEvent, 'status' | 'trackingNumber'>): LmsEvent {
  return { eventId: `evt-${sequence}`, caseId: 'any', orderId: 'LMS-1', sequence, ...change };
}

async function sendDesign(handle: Handle) {
  await handle.executeUpdate(acceptRecords);
  await handle.executeUpdate(uploadDesign, { args: [{ fileName: 'expander-v1.stl' }] });
}

async function approveDesign(handle: Handle) {
  await sendDesign(handle);
  await handle.executeUpdate(reviewDesign, { args: [{ version: 1, decision: 'approve' }] });
  await until(() => status() === 'ordered');
}

async function rejection(update: Promise<unknown>): Promise<string> {
  const error = await update.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(WorkflowUpdateFailedError);
  return (error as WorkflowUpdateFailedError).cause?.message ?? '';
}

test('takes a case from submission to shipping, and its history replays', async () => {
  await withCase(async (handle) => {
    await handle.executeUpdate(requestRecords, { args: [{ message: 'Please add the CBCT scan' }] });
    await handle.executeUpdate(addRecords, { args: [{ files: ['cbct.dcm'] }] });
    await approveDesign(handle);
    await handle.signal(lmsEventReceived, lmsEvent(1, { status: 'in_production' }));
    await handle.signal(lmsEventReceived, lmsEvent(2, { status: 'shipped', trackingNumber: 'TRK-9' }));

    const result = await handle.result();
    expect(result).toMatchObject({
      status: 'shipped',
      records: ['upper-arch.stl', 'cbct.dcm'],
      orderId: 'LMS-1',
      trackingNumber: 'TRK-9',
    });

    await Worker.runReplayHistory({ workflowBundle }, await handle.fetchHistory(), handle.workflowId);
  });
});

test('goes back to design when the doctor asks for changes, and rejects an outdated approval', async () => {
  await withCase(async (handle) => {
    await sendDesign(handle);
    await handle.executeUpdate(reviewDesign, {
      args: [{ version: 1, decision: 'request_changes', comment: 'More clearance on the left' }],
    });
    expect(status()).toBe('designing');
    await handle.executeUpdate(uploadDesign, { args: [{ fileName: 'expander-v2.stl' }] });

    const message = await rejection(
      handle.executeUpdate(reviewDesign, { args: [{ version: 1, decision: 'approve' }] }),
    );
    expect(message).toContain('version 2');
    expect(status()).toBe('doctor_review');
  });
});

test('reminds the doctor three times, then asks the lab to call the clinic', async () => {
  await withCase(async (handle) => {
    await sendDesign(handle);
    await env.sleep(13 * DAY);
    await until(() => notifications.some((n) => n.to === 'lab'));

    expect(notifications.map((n) => n.key.replace(/^.*?:/, ''))).toEqual([
      'design-1-ready',
      'design-1-reminder-1',
      'design-1-reminder-2',
      'design-1-reminder-3',
      'design-1-call-clinic',
    ]);
    await handle.executeUpdate(reviewDesign, { args: [{ version: 1, decision: 'approve' }] });
    await until(() => status() === 'ordered');
  });
});

test('keeps retrying the order while the LMS is down', async () => {
  let attempts = 0;
  activities.createLmsOrder = async () => {
    attempts += 1;
    if (attempts < 4) throw new Error('LMS is offline');
    return { orderId: 'LMS-1' };
  };
  await withCase(async (handle) => {
    await sendDesign(handle);
    await handle.executeUpdate(reviewDesign, { args: [{ version: 1, decision: 'approve' }] });
    await env.sleep('1 minute');
    await until(() => status() === 'ordered');
    expect(attempts).toBe(4);
  });
});

test('ignores repeated and late LMS events', async () => {
  await withCase(async (handle) => {
    await approveDesign(handle);
    await handle.signal(lmsEventReceived, lmsEvent(1, { status: 'in_production' }));
    await until(() => status() === 'in_production');
    const revision = saved.at(-1)?.revision;

    await handle.signal(lmsEventReceived, lmsEvent(1, { status: 'in_production' }));
    await handle.signal(lmsEventReceived, lmsEvent(2, { status: 'shipped', trackingNumber: 'TRK-9' }));
    await handle.signal(lmsEventReceived, lmsEvent(1, { status: 'in_production' }));

    expect(await handle.result()).toMatchObject({ status: 'shipped', revision: revision! + 1 });
  });
});

test('cancels the LMS order when the case is cancelled before production', async () => {
  const cancelled: string[] = [];
  activities.cancelLmsOrder = async (orderId) => {
    cancelled.push(orderId);
    return 'cancelled';
  };
  await withCase(async (handle) => {
    await approveDesign(handle);
    await handle.executeUpdate(cancelCase, { args: [{ reason: 'Patient moved away' }] });
    expect(await handle.result()).toMatchObject({ status: 'cancelled' });
    expect(cancelled).toEqual(['LMS-1']);
  });
});

test('keeps the case open when the LMS says production has already started', async () => {
  activities.cancelLmsOrder = async () => 'too_late';
  await withCase(async (handle) => {
    await approveDesign(handle);
    const message = await rejection(handle.executeUpdate(cancelCase, { args: [{ reason: 'Changed plan' }] }));
    expect(message).toContain('production has already started');

    await handle.signal(lmsEventReceived, lmsEvent(1, { status: 'in_production' }));
    await handle.signal(lmsEventReceived, lmsEvent(2, { status: 'shipped' }));
    expect(await handle.result()).toMatchObject({ status: 'shipped' });
  });
});
