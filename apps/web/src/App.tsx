import { useState } from 'react';

import { useCases, useSubmitCase } from './api.ts';
import { CaseView } from './CaseView.tsx';
import { statusLabel, turnOf } from './status.ts';

const EXAMPLES = [
  { clinic: 'Lakeside Orthodontics', appliance: 'Palatal expander' },
  { clinic: 'Northgate Dental', appliance: 'Sleep appliance' },
  { clinic: 'Maple Street Clinic', appliance: 'Expander with implants' },
];

export function App() {
  const [selected, setSelected] = useState<string>();
  const { data: cases = [], isError } = useCases();
  const submit = useSubmitCase(setSelected);
  const current = selected ?? cases[0]?.id;

  function submitCase() {
    const example = EXAMPLES[cases.length % EXAMPLES.length]!;
    submit.mutate({
      ...example,
      id: crypto.randomUUID(),
      patientRef: `P-${Math.floor(1000 + Math.random() * 9000)}`,
      records: ['upper-arch.stl', 'lower-arch.stl'],
    });
  }

  return (
    <div className="app">
      <aside className="cases">
        <h1>Lab cases</h1>
        <button className="primary" onClick={submitCase} disabled={submit.isPending}>
          Submit a sample case
        </button>
        {submit.error && (
          <p className="error" role="alert">
            {submit.error.message}
          </p>
        )}
        {isError && (
          <p className="error" role="alert">
            The API is not answering. Check that the containers are running.
          </p>
        )}
        <ul>
          {cases.map((item) => (
            <li key={item.id}>
              <button aria-current={item.id === current} onClick={() => setSelected(item.id)}>
                <strong>{item.patientRef}</strong>
                <span className="muted">{item.appliance}</span>
                <span className={`case-status ${turnOf[item.status] ?? 'finished'}`}>
                  {statusLabel[item.status]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main>
        {current ? (
          <CaseView key={current} id={current} />
        ) : (
          <p className="empty">
            Submit a sample case. You play the doctor, the lab and the LMS, and the screen always shows whose
            turn it is.
          </p>
        )}
      </main>
    </div>
  );
}
