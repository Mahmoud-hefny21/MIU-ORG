import { useState } from 'react';
import { windowLabel } from './api.js';
import { Section } from './components.jsx';

function QueueSettings({ queue, submit }) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  return <form className="settings" onChange={() => setSaved(false)} onSubmit={async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setSaved(Boolean(await submit('/operations/queues/' + queue.key + '/settings', 'PUT', { ...fields, capacity: Number(fields.capacity) })));
    setBusy(false);
  }}>
    <label>Opens<input name="start" type="time" defaultValue={queue.settings.start} required /></label>
    <label>Closes<input name="end" type="time" defaultValue={queue.settings.end} required /></label>
    <label>Capacity per window<input name="capacity" type="number" min="1" max="100" defaultValue={queue.settings.capacity} required /></label>
    <button className="button secondary" disabled={busy}>Save settings</button>
    {saved && <span role="status">Settings saved</span>}
  </form>;
}

export function ProgressButton({ path, body, submit, children }) {
  const [busy, setBusy] = useState(false);
  return <button className="button primary" disabled={busy} onClick={async () => {
    setBusy(true);
    await submit(path, 'POST', body);
    setBusy(false);
  }}>{busy ? 'Updating…' : children}</button>;
}

function DutyButton({ queue, submit }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={queue.onDuty ? 'button secondary' : 'button primary'}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await submit('/operations/queues/' + queue.key + '/duty', 'POST', { active: !queue.onDuty });
        setBusy(false);
      }}
    >
      {busy ? 'Updating…' : queue.onDuty ? 'End shift (Go off duty)' : 'Start shift (Go on duty)'}
    </button>
  );
}

export default function Queues({ queues, canConfigure, canCall, submit }) {
  return <Section title="Queue overview">
        <div className="operations-queues">{queues.map(queue => <article className="panel stack" key={queue.key}>
          <h3>{queue.name}</h3>
          <div className="operations-number"><span>Now serving</span><strong>{queue.nowServing || '—'}</strong></div>
          <p className={queue.staffWorking > 0 ? 'pill live-pill' : 'pill'}>
            {queue.staffWorking ?? 0} staff working now{canCall ? (queue.onDuty ? ' · You are on duty' : ' · You are off duty') : ''}
          </p>
          <p>{queue.peopleAhead} in queue · {queue.estimatedMinutes} min estimated</p>
          <p>{queue.booked} reservations · {queue.completed} completed</p>
          <p className="muted">{windowLabel(queue.settings.start, queue.settings.end)} · {queue.settings.capacity} per window</p>
          {canConfigure && <details className="queue-settings-panel">
            <summary>Edit hours and capacity</summary>
            <QueueSettings key={JSON.stringify(queue.settings)} queue={queue} submit={submit} />
          </details>}
          {canCall && (
            <div className="queue-staff-actions">
              <DutyButton queue={queue} submit={submit} />
              {(queue.currentId || queue.peopleAhead > 0) &&
                <ProgressButton path={'/operations/queues/' + queue.key + '/next'} body={{ currentId: queue.currentId }} submit={submit}>
                  {queue.currentId && queue.peopleAhead === 1 ? 'Complete service' : 'Call next'}
                </ProgressButton>}
            </div>
          )}
          {queue.key === 'registrar' && queue.currentId && <p className="muted">Check the Registrar handoff workspace for file preparation status.</p>}
        </article>)}</div>
      </Section>;
}
