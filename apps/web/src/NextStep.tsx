import { useState, type FormEvent, type ReactNode } from 'react';

import type { CaseSnapshot } from '@demo/contracts';

import { useLms, useLmsControl, type CaseDetails, type useCaseAction } from './api.ts';
import { ApplianceDrawing } from './ApplianceDrawing.tsx';
import { actorLabel, turnOf } from './status.ts';

interface Props {
  details: CaseDetails;
  action: ReturnType<typeof useCaseAction>;
}

const CANCELLABLE = ['records_review', 'records_requested', 'designing', 'doctor_review', 'ordered'];

export function NextStep({ details, action }: Props) {
  const item = details.case;
  const turn = turnOf[item.status];
  return (
    <section className={`next-step ${turn ?? 'finished'}`}>
      <p className="turn">{turn ? `${actorLabel[turn]}'s turn` : 'Finished'}</p>
      <Step details={details} action={action} />
      {action.error && (
        <p className="error" role="alert">
          {action.error.message}
        </p>
      )}
      {CANCELLABLE.includes(item.status) && (
        <button
          className="quiet"
          disabled={action.busy}
          onClick={() => action.run('cancel', { reason: 'Treatment plan changed' })}
        >
          Cancel this case as the doctor
        </button>
      )}
    </section>
  );
}

function Step({ details, action }: Props) {
  const item = details.case;
  const nextVersion = (item.design?.version ?? 0) + 1;

  switch (item.status) {
    case 'records_review':
      return (
        <Layout title="Check the records" text="Is everything here to start the design?">
          <Files names={item.records} />
          <button className="primary" disabled={action.busy} onClick={() => action.run('accept-records')}>
            Accept records
          </button>
          <TextAction
            label="Or ask for something that is missing"
            initial="Please add the CBCT scan"
            button="Request records"
            busy={action.busy}
            onSubmit={(message) => action.run('request-records', { message })}
          />
        </Layout>
      );
    case 'records_requested':
      return (
        <Layout title="Send the missing records" text="The lab wrote:">
          <blockquote>{item.recordsRequest}</blockquote>
          <button
            className="primary"
            disabled={action.busy}
            onClick={() => action.run('add-records', { files: ['cbct-scan.dcm'] })}
          >
            Add cbct-scan.dcm
          </button>
        </Layout>
      );
    case 'designing':
      return (
        <Layout
          title="Design the appliance"
          text={
            item.changeRequest
              ? 'The doctor asked for changes:'
              : 'Send the first version to the doctor when it is ready.'
          }
        >
          {item.changeRequest ? (
            <blockquote>{item.changeRequest}</blockquote>
          ) : (
            <Files names={item.records} />
          )}
          <button
            className="primary"
            disabled={action.busy}
            onClick={() => action.run('upload-design', { fileName: `design-v${nextVersion}.stl` })}
          >
            Send design version {nextVersion}
          </button>
        </Layout>
      );
    case 'doctor_review': {
      const { version } = item.design!;
      return (
        <Layout
          title={`Approve design version ${version}`}
          text="Production starts only after the doctor agrees."
          aside={<ApplianceDrawing appliance={item.appliance} version={version} />}
        >
          <button
            className="primary"
            disabled={action.busy}
            onClick={() => action.run('review-design', { version, decision: 'approve' })}
          >
            Approve design
          </button>
          <TextAction
            label="Or say what should change"
            initial="A little wider, please"
            button="Request changes"
            busy={action.busy}
            onSubmit={(comment) =>
              action.run('review-design', { version, decision: 'request_changes', comment })
            }
          />
        </Layout>
      );
    }
    case 'ordering':
      return <Ordering item={item} />;
    case 'ordered':
    case 'in_production':
      return <Production item={item} />;
    case 'shipped':
      return (
        <Layout
          title="The appliance is on its way"
          text={`Tracking number ${item.trackingNumber}`}
          aside={<ApplianceDrawing appliance={item.appliance} version={item.design!.version} />}
        >
          <OrderSummary caseId={item.id} />
        </Layout>
      );
    case 'cancelled':
      return (
        <Layout title="This case was cancelled" text="Nothing else will happen to it.">
          <OrderSummary caseId={item.id} />
        </Layout>
      );
  }
}

function Ordering({ item }: { item: CaseSnapshot }) {
  const lms = useLms();
  const control = useLmsControl();
  return (
    <Layout
      title="Sending the order to the LMS"
      text="Nobody has to do anything. The workflow keeps trying until the LMS confirms."
      aside={<ApplianceDrawing appliance={item.appliance} version={item.design!.version} />}
    >
      {lms.data?.mode === 'offline' && (
        <button
          className="primary"
          onClick={() => control.mutate({ path: 'mode', body: { mode: 'online' } })}
        >
          Bring the LMS back online
        </button>
      )}
    </Layout>
  );
}

function Production({ item }: { item: CaseSnapshot }) {
  const control = useLmsControl();
  const started = item.status === 'in_production';
  return (
    <Layout
      title={started ? 'Ship the appliance' : 'Start production'}
      text="The lab floor works in the LMS. Our app only hears about it through an event."
      aside={<ApplianceDrawing appliance={item.appliance} version={item.design!.version} />}
    >
      <OrderSummary caseId={item.id} />
      <button
        className="primary"
        disabled={control.isPending}
        onClick={() => control.mutate({ path: `orders/${item.orderId}/${started ? 'ship' : 'start'}` })}
      >
        {started ? 'Ship order' : 'Start production'}
      </button>
    </Layout>
  );
}

function OrderSummary({ caseId }: { caseId: string }) {
  const orders = useLms().data?.orders.filter((order) => order.caseId === caseId) ?? [];
  if (orders.length === 0) return null;
  return (
    <ul className="orders">
      {orders.map((order) => (
        <li key={order.orderId}>
          <strong>{order.orderId}</strong>
          {order.requests > 1 ? `Requested ${order.requests} times, created once` : 'Created in the LMS'}
        </li>
      ))}
    </ul>
  );
}

function Layout({
  title,
  text,
  aside,
  children,
}: {
  title: string;
  text: string;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="step">
      <div className="step-body">
        <h3>{title}</h3>
        <p>{text}</p>
        {children}
      </div>
      {aside}
    </div>
  );
}

function Files({ names }: { names: string[] }) {
  return (
    <ul className="files">
      {names.map((name) => (
        <li key={name}>{name}</li>
      ))}
    </ul>
  );
}

interface TextActionProps {
  label: string;
  initial: string;
  button: string;
  busy: boolean;
  onSubmit: (text: string) => void;
}

function TextAction({ label, initial, button, busy, onSubmit }: TextActionProps) {
  const [text, setText] = useState(initial);
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(text.trim());
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="text-action">{label}</label>
      <div>
        <input
          id="text-action"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={400}
          required
          pattern=".*\S.*"
        />
        <button disabled={busy}>{button}</button>
      </div>
    </form>
  );
}
