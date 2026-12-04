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
    <label className="settings-capacity">Capacity per window<input name="capacity" type="number" min="1" max="100" defaultValue={queue.settings.capacity} required /></label>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
  </form>;
}

export function ProgressButton({ path, body, submit, children, secondary = false }) {
  const [busy, setBusy] = useState(false);
  return <button className={'button ' + (secondary ? 'secondary' : 'primary')} disabled={busy} onClick={async () => {
    setBusy(true);
    await submit(path, 'POST', body);
    setBusy(false);
  }}>{busy ? 'Updating…' : children}</button>;
}

function DutyButton({ queue, submit, secondary }) {
  const [busy, setBusy] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState('');
  const room = queue.room ?? selectedRoom;
  return (
    <>
      {!queue.onDuty && !queue.room && queue.rooms?.length > 1 && <label>Room for this shift
        <select value={selectedRoom} onChange={event => setSelectedRoom(event.target.value)}>
          <option value="">All authorized rooms</option>
          {queue.rooms.map(room => <option key={room}>{room}</option>)}
        </select>
      </label>}
      <button
      type="button"
      className={queue.onDuty || secondary ? 'button secondary' : 'button primary'}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await submit('/operations/queues/' + queue.key + '/duty', 'POST', { active: !queue.onDuty, ...(room && { room }) });
        setBusy(false);
      }}
    >
      {busy ? 'Updating…' : queue.onDuty ? 'End shift' : 'Start shift'}
      </button>
    </>
  );
}

export default function Queues({ queues, canConfigure, canCall, submit }) {
  return <Section title="Queue overview">
        <div className="operations-queues">{queues.map(queue => {
          const hasWaiting = queue.entries?.some(entry => entry.status === 'checked_in');
          const canAdvance = (!queue.roomRequired || queue.onDuty) && (queue.currentId || hasWaiting);
          return <article className="panel stack" key={queue.key + ':' + queue.room}>
          <h3>{queue.name}{queue.room && ' · ' + queue.room}</h3>
          <div className="operations-number"><span>Now serving</span><strong>{queue.nowServing || '—'}</strong></div>
          <p className={queue.staffWorking > 0 ? 'pill live-pill' : 'pill'}>
            {queue.staffWorking ?? 0} staff working now{canCall ? (queue.onDuty ? ' · You are on duty' : ' · You are off duty') : ''}
          </p>
          <dl className="admissions-stat-grid">
            <div><dt>In Queue</dt><dd>{queue.peopleAhead}</dd></div>
            <div><dt>Est. Wait</dt><dd>{queue.estimatedMinutes}m</dd></div>
            <div><dt>Booked</dt><dd>{queue.booked}</dd></div>
            <div><dt>Done</dt><dd>{queue.completed}</dd></div>
          </dl>
          {canCall && (
            <div className="queue-staff-actions">
              {canAdvance &&
                <ProgressButton path={'/operations/queues/' + queue.key + '/next'} body={{ currentId: queue.currentId }} submit={submit}>
                  {queue.currentId && !hasWaiting ? 'Complete current ticket' : 'Call next'}
                </ProgressButton>}
              <DutyButton queue={queue} submit={submit} secondary={canAdvance} />
            </div>
          )}
          {canCall && queue.entries?.length > 0 && <details className="stack">
            <summary>Queue tickets ({queue.entries.length})</summary>
            {queue.entries.map(entry => <div className="queue-entry-row" key={entry.id}>
            <strong>{entry.label} · {entry.name}</strong>
            <span>{[entry.room, entry.handoff, entry.fileRequirement].filter(Boolean).join(' · ')}</span>
            {(!queue.roomRequired || queue.onDuty) && (entry.status !== 'called' || entry.owned) &&
              <div className="admissions-actions">
                <ProgressButton path={'/operations/queues/' + queue.key + '/entries/' + entry.id}
                  body={{ action: entry.status === 'skipped' ? 'return' : 'skip' }} submit={submit} secondary>
                  {entry.status === 'skipped' ? 'Return to queue' : 'Skip temporarily'}
                </ProgressButton>
                {entry.owned && <ProgressButton path={'/operations/queues/' + queue.key + '/entries/' + entry.id}
                  body={{ action: 'complete' }} submit={submit} secondary>Complete service</ProgressButton>}
              </div>}
            </div>)}
          </details>}
          <details className="queue-settings-panel">
            <summary>{canConfigure ? 'Hours, capacity and totals' : 'Hours and totals'}</summary>
            <p>{queue.booked} reservations · {queue.completed} completed</p>
            <p className="muted">{windowLabel(queue.settings.start, queue.settings.end)} · {queue.settings.capacity} per window</p>
            {canConfigure && <QueueSettings key={JSON.stringify(queue.settings)} queue={queue} submit={submit} />}
          </details>
        </article>;
        })}</div>
      </Section>;
}
