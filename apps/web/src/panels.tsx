import type { CaseSnapshot } from '@demo/contracts';
import { type FormEvent, type ReactNode, useState } from 'react';
import { type CaseDetails, type LmsMode, useCaseAction, useLms, useLmsControl } from './api.ts';

interface PanelProps {
  item: CaseSnapshot;
  action: ReturnType<typeof useCaseAction>;
  notices: CaseDetails['notifications'];
}

const CANCELLABLE = ['records_review', 'records_requested', 'designing', 'doctor_review', 'ordered'];

export function ClinicPanel({ item, action, notices }: PanelProps) {
  const { status, design } = item;
  return (
    <Panel title="Doctor" notices={notices}>
      <dl>
        <dt>Records</dt>
        <dd>{item.records.join(', ')}</dd>
      </dl>
      {status === 'records_requested' && (
        <>
          <p className="request">{item.recordsRequest}</p>
          <button className="primary" disabled={action.busy} onClick={() => action.run('add-records', { files: ['cbct-scan.dcm'] })}>
            Add CBCT scan
          </button>
        </>
      )}
      {status === 'doctor_review' && design && (
        <>
          <p>Design version {design.version}: {design.fileName}</p>
          <button
            className="primary"
            disabled={action.busy}
            onClick={() => action.run('review-design', { version: design.version, decision: 'approve' })}
          >
            Approve design
          </button>
          <TextAction
            label="What should change?"
            button="Request changes"
            busy={action.busy}
            onSubmit={(comment) => action.run('review-design', { version: design.version, decision: 'request_changes', comment })}
          />
        </>
      )}
      {CANCELLABLE.includes(status) && (
        <button className="quiet" disabled={action.busy} onClick={() => action.run('cancel', { reason: 'Treatment plan changed' })}>
          Cancel case
        </button>
      )}
    </Panel>
  );
}

export function LabPanel({ item, action, notices }: PanelProps) {
  const nextVersion = (item.design?.version ?? 0) + 1;
  return (
    <Panel title="Lab" notices={notices}>
      {item.design && (
        <dl>
          <dt>Latest design</dt>
          <dd>{item.design.fileName}</dd>
        </dl>
      )}
      {item.status === 'records_review' && (
        <>
          <button className="primary" disabled={action.busy} onClick={() => action.run('accept-records')}>
            Accept records
          </button>
          <TextAction
            label="What is missing?"
            button="Request records"
            busy={action.busy}
            onSubmit={(message) => action.run('request-records', { message })}
          />
        </>
      )}
      {item.status === 'designing' && (
        <>
          {item.changeRequest && <p className="request">{item.changeRequest}</p>}
          <button
            className="primary"
            disabled={action.busy}
            onClick={() => action.run('upload-design', { fileName: `design-v${nextVersion}.stl` })}
          >
            Send design version {nextVersion}
          </button>
        </>
      )}
      {!['records_review', 'designing'].includes(item.status) && <p className="muted">Nothing to do right now.</p>}
    </Panel>
  );
}

const MODES: { value: LmsMode; label: string }[] = [
  { value: 'online', label: 'Working normally' },
  { value: 'offline', label: 'Offline' },
  { value: 'drops_responses', label: 'Saves the order, then drops the connection' },
];

export function LmsPanel({ item }: { item: CaseSnapshot }) {
  const { data } = useLms();
  const control = useLmsControl();
  if (!data) return <Panel title="LMS"><p className="muted">The LMS simulator is not answering.</p></Panel>;

  const orders = data.orders.filter((order) => order.caseId === item.id);
  return (
    <Panel title="LMS">
      <fieldset>
        <legend>How the LMS behaves</legend>
        {MODES.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name="lms-mode"
              checked={data.mode === value}
              onChange={() => control.mutate({ path: 'mode', body: { mode: value } })}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {orders.length === 0 && <p className="muted">No order for this case yet.</p>}
      {orders.map((order) => (
        <div key={order.orderId} className="order">
          <p>
            <strong>{order.orderId}</strong> {order.status.replace('_', ' ')}
            <span className="muted">
              {order.requests === 1 ? 'Requested once' : `Requested ${order.requests} times, created once`}
            </span>
          </p>
          {order.status === 'queued' && (
            <button className="primary" onClick={() => control.mutate({ path: `orders/${order.orderId}/start` })}>
              Start production
            </button>
          )}
          {order.status === 'in_production' && (
            <button className="primary" onClick={() => control.mutate({ path: `orders/${order.orderId}/ship` })}>
              Ship order
            </button>
          )}
        </div>
      ))}
    </Panel>
  );
}

function Panel({ title, notices = [], children }: { title: string; notices?: CaseDetails['notifications']; children: ReactNode }) {
  return (
    <section className="panel">
      <h3>{title}</h3>
      {children}
      {notices.length > 0 && (
        <div className="notices">
          <h4>Messages</h4>
          <ul>
            {notices.toReversed().map((notice) => <li key={notice.key}>{notice.message}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

function TextAction({ label, button, busy, onSubmit }: { label: string; button: string; busy: boolean; onSubmit: (text: string) => void }) {
  const [text, setText] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(text.trim());
    setText('');
  }
  return (
    <form onSubmit={submit}>
      <label>
        {label}
        <input value={text} onChange={(event) => setText(event.target.value)} maxLength={500} required pattern=".*\S.*" />
      </label>
      <button disabled={busy}>{button}</button>
    </form>
  );
}
