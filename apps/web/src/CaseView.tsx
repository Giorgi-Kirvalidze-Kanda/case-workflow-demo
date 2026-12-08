import type { CSSProperties } from 'react';

import type { CaseSnapshot } from '@demo/contracts';

import { RequestError, useCase, useCaseAction, type CaseDetails } from './api.ts';
import { BehindTheScenes } from './BehindTheScenes.tsx';
import { NextStep } from './NextStep.tsx';
import { actorLabel, stationOf, STATIONS, turnOf } from './status.ts';

export function CaseView({ id }: { id: string }) {
  const { data, error } = useCase(id);
  const action = useCaseAction(id);

  if (!data) {
    const notSavedYet = !error || (error instanceof RequestError && error.status === 404);
    return (
      <p className="empty">
        {notSavedYet
          ? 'Temporal has the case. It shows up here as soon as a worker picks it up.'
          : error.message}
      </p>
    );
  }

  return (
    <>
      <header>
        <h2>{data.case.appliance}</h2>
        <p>
          Patient {data.case.patientRef}, {data.case.clinic}
        </p>
      </header>
      <Route item={data.case} />
      <div className="workspace">
        <NextStep key={data.case.status} details={data} action={action} />
        <BehindTheScenes details={data} />
      </div>
      <History details={data} />
    </>
  );
}

function Route({ item }: { item: CaseSnapshot }) {
  if (item.status === 'cancelled') return null;
  const current = stationOf[item.status];
  return (
    <section className="route" aria-label="Case progress">
      <div
        className={`tray ${turnOf[item.status] ?? 'finished'}`}
        style={{ '--station': current } as CSSProperties}
      >
        {item.patientRef}
      </div>
      <ol>
        {STATIONS.map((station, index) => (
          <li
            key={station}
            className={index < current ? 'done' : undefined}
            aria-current={index === current ? 'step' : undefined}
          >
            {station}
          </li>
        ))}
      </ol>
    </section>
  );
}

function History({ details }: { details: CaseDetails }) {
  const entries = [
    ...details.events.map((event) => ({
      key: String(event.revision),
      at: event.at,
      who: event.actor,
      text: event.message,
    })),
    ...details.notifications.map((item) => ({
      key: item.key,
      at: item.sentAt,
      who: 'system' as const,
      text: `Message to the ${item.to}: ${item.message}`,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return (
    <section className="history">
      <h3>What happened so far</h3>
      <ol>
        {entries.map(({ key, at, who, text }) => (
          <li key={key}>
            <time dateTime={at}>{new Date(at).toLocaleTimeString('en-GB')}</time>
            <span className={`actor ${who}`}>{actorLabel[who]}</span>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
