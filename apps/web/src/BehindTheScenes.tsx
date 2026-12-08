import { useEffect, useState } from 'react';

import type { CaseStatus } from '@demo/contracts';

import { useLms, useLmsControl, type CaseDetails, type LmsMode } from './api.ts';

const WAITING: Record<CaseStatus, { title: string; text: string }> = {
  records_review: {
    title: 'Waiting for an update',
    text: 'acceptRecords or requestRecords. The case can wait here for weeks without using a worker.',
  },
  records_requested: {
    title: 'Waiting for an update',
    text: 'addRecords, sent when the doctor uploads the files.',
  },
  designing: { title: 'Waiting for an update', text: 'uploadDesign, sent when the lab finishes a version.' },
  doctor_review: {
    title: 'Waiting for an update, with a timer',
    text: 'reviewDesign. If the doctor stays quiet, the timer sends up to three reminders and then asks the lab to call.',
  },
  ordering: {
    title: 'Running an activity',
    text: 'createLmsOrder calls the LMS with the case ID as its idempotency key.',
  },
  ordered: {
    title: 'Waiting for a signal',
    text: 'lmsEventReceived. It comes from the LMS webhook, through RabbitMQ.',
  },
  in_production: {
    title: 'Waiting for a signal',
    text: 'lmsEventReceived. Repeated and late events are ignored.',
  },
  shipped: { title: 'Workflow completed', text: 'The full history stays in Temporal.' },
  cancelled: { title: 'Workflow completed', text: 'If an order existed, it was cancelled in the LMS too.' },
};

const MODES: { value: LmsMode; label: string; text: string }[] = [
  { value: 'online', label: 'Works', text: 'Orders go through the first time.' },
  { value: 'offline', label: 'Offline', text: 'Orders retry until it is back.' },
  {
    value: 'drops_responses',
    label: 'Loses its answer',
    text: 'It saves the order but we never hear back. The retry must not create a second one.',
  },
];

export function BehindTheScenes({ details }: { details: CaseDetails }) {
  const lms = useLms();
  const control = useLmsControl();
  const waiting = WAITING[details.case.status];
  const retrying = details.pending.find((activity) => activity.attempt > 1);

  return (
    <aside className="scenes">
      <section>
        <h3>In Temporal right now</h3>
        <p className="now">{waiting.title}</p>
        <p>{waiting.text}</p>
        {retrying && (
          <p className="retry" role="status">
            <strong>Attempt {retrying.attempt}</strong>
            {retrying.lastError}
            <NextAttempt at={retrying.nextAttemptAt} />
          </p>
        )}
        <a
          href={`http://localhost:8233/namespaces/default/workflows/case-${details.case.id}`}
          target="_blank"
          rel="noreferrer"
        >
          Open this workflow in Temporal
        </a>
      </section>

      <fieldset>
        <legend>Break the LMS</legend>
        {MODES.map(({ value, label, text }) => (
          <label key={value}>
            <input
              type="radio"
              name="lms-mode"
              disabled={!lms.data}
              checked={lms.data?.mode === value}
              onChange={() => control.mutate({ path: 'mode', body: { mode: value } })}
            />
            <span>
              <strong>{label}</strong>
              {text}
            </span>
          </label>
        ))}
        {lms.isError && <p>The LMS simulator is not answering.</p>}
      </fieldset>
    </aside>
  );
}

function NextAttempt({ at }: { at?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const seconds = at ? Math.ceil((at - now) / 1000) : 0;
  return <span>{seconds > 0 ? `Next attempt in ${seconds} s` : 'Trying now'}</span>;
}
