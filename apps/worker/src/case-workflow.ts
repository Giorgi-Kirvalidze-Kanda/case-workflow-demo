import {
  allHandlersFinished,
  ApplicationFailure,
  condition,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';

import type { Actor, CaseSnapshot, CaseStatus, LmsEvent, Notification } from '@demo/contracts';
import {
  acceptRecords,
  addRecords,
  cancelCase,
  lmsEventReceived,
  requestRecords,
  reviewDesign,
  uploadDesign,
  type CaseInput,
} from '@demo/contracts/workflow';

import type { CaseActivities, LmsActivities } from './activities/types.ts';

const MAX_REMINDERS = 3;

const { saveCase, sendNotification } = proxyActivities<CaseActivities>({
  startToCloseTimeout: '10 seconds',
});

// The LMS can be down for hours, so ordering retries until it answers.
const { createLmsOrder } = proxyActivities<LmsActivities>({
  startToCloseTimeout: '10 seconds',
  retry: { initialInterval: '1 second', backoffCoefficient: 2, maximumInterval: '15 seconds' },
});

// Someone is waiting on screen for a cancellation, so it gives up quickly.
const { cancelLmsOrder } = proxyActivities<LmsActivities>({
  startToCloseTimeout: '3 seconds',
  retry: { initialInterval: '500 milliseconds', maximumAttempts: 2 },
});

class CaseCancelled extends Error {}

export async function caseWorkflow(input: CaseInput): Promise<CaseSnapshot> {
  const { reminderAfterMs, ...details } = input;
  const state: CaseSnapshot = { ...details, status: 'records_review', revision: 0 };
  let latestLmsEvent: LmsEvent | undefined;

  registerHandlers();

  try {
    await commit('doctor', 'Submitted the case');
    await waitUntil(() => state.status === 'designing');
    await agreeOnDesign();
    await placeOrder();
    await followProduction();
  } catch (error) {
    if (!(error instanceof CaseCancelled)) throw error;
  }

  await condition(allHandlersFinished);
  return state;

  async function agreeOnDesign() {
    while (state.status !== 'ordering') {
      await waitUntil(() => state.status === 'doctor_review');
      await waitForDoctor(state.design!.version);
    }
  }

  async function waitForDoctor(version: number) {
    const answered = () => state.status !== 'doctor_review' || state.design?.version !== version;

    await notify('doctor', `design-${version}-ready`, `Design version ${version} is ready for your approval`);
    for (let reminder = 1; reminder <= MAX_REMINDERS; reminder++) {
      if (await waitUntil(answered, reminderAfterMs)) return;
      await notify(
        'doctor',
        `design-${version}-reminder-${reminder}`,
        `Design version ${version} is still waiting for you`,
      );
    }
    if (await waitUntil(answered, reminderAfterMs)) return;
    await notify(
      'lab',
      `design-${version}-call-clinic`,
      'The doctor has not answered. Please call the clinic',
    );
    await waitUntil(answered);
  }

  async function placeOrder() {
    const { orderId } = await createLmsOrder({
      caseId: state.id,
      appliance: state.appliance,
      designFile: state.design!.fileName,
    });
    await commit('system', `Created order ${orderId} in the LMS`, { status: 'ordered', orderId });
  }

  async function followProduction() {
    let applied = 0;
    while (state.status !== 'shipped') {
      await waitUntil(() => (latestLmsEvent?.sequence ?? 0) > applied);
      const { sequence, status, trackingNumber } = latestLmsEvent!;
      applied = sequence;
      await commit('lms', lmsMessage(status, trackingNumber), { status, trackingNumber });
    }
    await notify(
      'doctor',
      'shipped',
      `Your appliance is on its way. Tracking number: ${state.trackingNumber ?? 'pending'}`,
    );
  }

  function registerHandlers() {
    setHandler(
      acceptRecords,
      async () => {
        await commit('lab', 'Accepted the records', { status: 'designing' });
        return state;
      },
      { validator: () => requireStatus('records_review') },
    );

    setHandler(
      requestRecords,
      async ({ message }) => {
        await commit('lab', `Asked for more records: ${message}`, {
          status: 'records_requested',
          recordsRequest: message,
        });
        return state;
      },
      { validator: (_request) => requireStatus('records_review') },
    );

    setHandler(
      addRecords,
      async ({ files }) => {
        await commit('doctor', `Added ${files.join(', ')}`, {
          status: 'records_review',
          records: [...state.records, ...files],
          recordsRequest: undefined,
        });
        return state;
      },
      { validator: (_request) => requireStatus('records_requested') },
    );

    setHandler(
      uploadDesign,
      async ({ fileName }) => {
        const version = (state.design?.version ?? 0) + 1;
        await commit('lab', `Sent design version ${version} for approval`, {
          status: 'doctor_review',
          design: { version, fileName },
          changeRequest: undefined,
        });
        return state;
      },
      { validator: (_request) => requireStatus('designing') },
    );

    setHandler(
      reviewDesign,
      async (review) => {
        if (review.decision === 'approve') {
          await commit('doctor', `Approved design version ${review.version}`, { status: 'ordering' });
        } else {
          await commit('doctor', `Asked for changes: ${review.comment}`, {
            status: 'designing',
            changeRequest: review.comment,
          });
        }
        return state;
      },
      {
        validator: ({ version }) => {
          requireStatus('doctor_review');
          if (version !== state.design?.version) {
            throw notAllowed(`The lab has sent version ${state.design?.version}. Review that one instead.`);
          }
        },
      },
    );

    setHandler(
      cancelCase,
      async ({ reason }) => {
        if (state.status === 'ordered' && (await cancelLmsOrder(state.orderId!)) === 'too_late') {
          throw notAllowed('The case can no longer be cancelled because production has already started.');
        }
        // The LMS also reports the cancellation, and that event may have arrived first.
        if (state.status !== 'cancelled') {
          await commit('doctor', `Cancelled the case: ${reason}`, { status: 'cancelled' });
        }
        return state;
      },
      {
        validator: (_request) =>
          requireStatus('records_review', 'records_requested', 'designing', 'doctor_review', 'ordered'),
      },
    );

    setHandler(lmsEventReceived, (event) => {
      if (event.sequence > (latestLmsEvent?.sequence ?? 0)) latestLmsEvent = event;
    });
  }

  async function commit(actor: Actor, message: string, change: Partial<CaseSnapshot> = {}) {
    Object.assign(state, change, { revision: state.revision + 1 });
    await saveCase({ ...state }, { revision: state.revision, actor, message, at: new Date().toISOString() });
  }

  async function notify(to: Notification['to'], key: string, message: string) {
    await sendNotification({ key: `${state.id}:${key}`, caseId: state.id, to, message });
  }

  async function waitUntil(predicate: () => boolean, timeoutMs?: number): Promise<boolean> {
    const ready = () => state.status === 'cancelled' || predicate();
    let met = true;
    if (timeoutMs === undefined) await condition(ready);
    else met = await condition(ready, timeoutMs);
    if (state.status === 'cancelled') throw new CaseCancelled();
    return met;
  }

  function requireStatus(...allowed: CaseStatus[]) {
    if (!allowed.includes(state.status)) {
      throw notAllowed(`This isn't possible while the case is "${state.status.replaceAll('_', ' ')}".`);
    }
  }
}

function notAllowed(message: string) {
  return ApplicationFailure.nonRetryable(message, 'NotAllowed');
}

function lmsMessage(status: LmsEvent['status'], trackingNumber?: string) {
  if (status === 'in_production') return 'Started production';
  if (status === 'cancelled') return 'Cancelled the order';
  return trackingNumber ? `Shipped with tracking number ${trackingNumber}` : 'Shipped';
}
