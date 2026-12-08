import type { CaseSnapshot } from '@demo/contracts';
import { type CaseDetails, RequestError, useCase, useCaseAction } from './api.ts';
import { ClinicPanel, LabPanel, LmsPanel } from './panels.tsx';
import { STATIONS, stationOf, statusLabel } from './status.ts';

export function CaseView({ id }: { id: string }) {
  const { data, error } = useCase(id);
  const action = useCaseAction(id);

  if (!data) {
    const notSavedYet = !error || (error instanceof RequestError && error.status === 404);
    return (
      <p className="empty">
        {notSavedYet ? 'Temporal has the case. It shows up here as soon as a worker picks it up.' : error.message}
      </p>
    );
  }

  const notices = (to: 'doctor' | 'lab') => data.notifications.filter((item) => item.to === to);

  return (
    <>
      <header className="case-header">
        <div>
          <h2>{data.case.patientRef}</h2>
          <p>{data.case.appliance} for {data.case.clinic}</p>
        </div>
        <a href={`http://localhost:8233/namespaces/default/workflows/case-${id}`} target="_blank" rel="noreferrer">
          Open in Temporal
        </a>
      </header>

      <Route item={data.case} pending={data.pending} />
      {action.error && <p className="error" role="alert">{action.error.message}</p>}

      <div className="panels">
        <ClinicPanel item={data.case} action={action} notices={notices('doctor')} />
        <LabPanel item={data.case} action={action} notices={notices('lab')} />
        <LmsPanel item={data.case} />
      </div>

      <section className="history">
        <h3>What happened</h3>
        <ol>
          {data.events.toReversed().map((event) => (
            <li key={event.revision}>
              <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString('en-GB')}</time>
              <span className={`actor ${event.actor}`}>{actorLabel[event.actor]}</span>
              <span>{event.message}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

const actorLabel = { doctor: 'Doctor', lab: 'Lab', lms: 'LMS', system: 'Workflow' };

function Route({ item, pending }: { item: CaseSnapshot; pending: CaseDetails['pending'] }) {
  const retrying = pending.find((activity) => activity.attempt > 1);
  if (item.status === 'cancelled') return <p className="route-cancelled">This case was cancelled.</p>;

  const current = stationOf[item.status];
  return (
    <section className="route" aria-label="Case progress">
      <div className={retrying ? 'tray retrying' : 'tray'} style={{ '--station': current } as React.CSSProperties}>
        {item.patientRef}
      </div>
      <ol>
        {STATIONS.map((station, index) => (
          <li key={station} className={index < current ? 'done' : undefined} aria-current={index === current ? 'step' : undefined}>
            {station}
          </li>
        ))}
      </ol>
      <p className="route-status" aria-live="polite">
        {statusLabel[item.status]}
        {retrying && (
          <span className="retry">
            Attempt {retrying.attempt}. Last problem: {retrying.lastError}
          </span>
        )}
      </p>
    </section>
  );
}
