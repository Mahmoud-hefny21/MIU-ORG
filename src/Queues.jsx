import { useState } from 'react';
import { Clock3, Play, Settings, SlidersHorizontal, Square, Ticket, Users } from 'lucide-react';
import { windowLabel } from './api.js';
import { Section, serviceIcons } from './components.jsx';

// Staff count only students who have checked in; peopleAhead (for visitors) also counts bookings and the ones being served.
export const waitingCount = queue => queue.waiting ?? 0;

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
    <label className="settings-capacity">Daily capacity<input name="capacity" type="number" min="1" max="5000" defaultValue={queue.settings.capacity} required /></label>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : saved ? 'Saved' : 'Save settings'}</button>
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
    <div className="queue-duty-control">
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
        {queue.onDuty ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
        {busy ? 'Updating…' : queue.onDuty ? 'End shift' : 'Start shift'}
      </button>
    </div>
  );
}

export default function Queues({ queues, canConfigure, canCall, submit }) {
  return <Section title="Queue overview">
    <div className="operations-queues">
      {queues.map(queue => {
        const hasWaiting = queue.entries?.some(entry => entry.status === 'checked_in');
        const canAdvance = (!queue.roomRequired || queue.onDuty) && (queue.currentId || hasWaiting);
        const ServiceIcon = serviceIcons[queue.key] ?? Ticket;
        const isLive = Boolean(queue.nowServing) || (queue.staffWorking ?? 0) > 0;

        return (
          <article className="panel queue-control-card" key={queue.key + ':' + queue.room}>
            <div className="queue-card-head">
              <div className="queue-card-title">
                <span className="icon-box" aria-hidden="true"><ServiceIcon size={20} /></span>
                <div>
                  <h3>{queue.name}</h3>
                  <div className="queue-card-sub">
                    {queue.room && <span className="queue-room-tag">{queue.room}</span>}
                    <span className="muted"><Clock3 size={12} aria-hidden="true" /> {windowLabel(queue.settings.start, queue.settings.end)}</span>
                  </div>
                </div>
              </div>
              <span className={isLive ? 'pill live-pill' : 'pill'}>
                {queue.staffWorking ?? 0} staff{canCall ? (queue.onDuty ? ' · On duty' : ' · Off duty') : ''}
              </span>
            </div>

            <div className={queue.nowServing ? 'queue-serving-banner is-active' : 'queue-serving-banner'}>
              <div>
                <span className="queue-serving-label">Now serving</span>
                <strong className="queue-serving-code">{queue.nowServing || '—'}</strong>
              </div>
              <div className="queue-serving-cap">
                <span>Capacity</span>
                <strong>{queue.settings.capacity} / day</strong>
              </div>
            </div>

            <dl className="queue-card-metrics" aria-label={`${queue.name} metrics`}>
              <div><dt>Waiting</dt><dd>{waitingCount(queue)}</dd></div>
              <div><dt>Est. Wait</dt><dd>{queue.estimatedMinutes}m</dd></div>
              <div><dt>Booked</dt><dd>{queue.booked}</dd></div>
              <div className="is-ok"><dt>Done</dt><dd>{queue.completed}</dd></div>
            </dl>

            {queue.cancelled?.length > 0 && (
              <ul className="stack admissions-plain-list" aria-label="Cancelled tickets">
                {queue.cancelled.map(item => (
                  <li className="admissions-published-item" key={item.id}>
                    <strong>{item.label}</strong><span className="pill is-muted">Cancelled</span>
                  </li>
                ))}
              </ul>
            )}

            {canCall && (
              <div className="queue-staff-actions">
                {canAdvance && (
                  <ProgressButton path={'/operations/queues/' + queue.key + '/next'} body={{ currentId: queue.currentId }} submit={submit}>
                    {queue.currentId && !hasWaiting ? 'Complete current ticket' : 'Call next'}
                  </ProgressButton>
                )}
                <DutyButton queue={queue} submit={submit} secondary={canAdvance} />
              </div>
            )}

            {canCall && queue.entries?.length > 0 && (
              <details className="queue-tickets-panel">
                <summary>
                  <span><Users size={15} aria-hidden="true" /> Queue tickets</span>
                  <span className="pill">{queue.entries.length}</span>
                </summary>
                <div className="queue-tickets-list">
                  {queue.entries.map(entry => (
                    <div className="queue-entry-row" key={entry.id}>
                      <div className="queue-entry-head">
                        <span className="queue-entry-code">{entry.label}</span>
                        <strong>{entry.name}</strong>
                      </div>
                      {[entry.room, entry.handoff, entry.fileRequirement].filter(Boolean).length > 0 && (
                        <span className="queue-entry-meta">{[entry.room, entry.handoff, entry.fileRequirement].filter(Boolean).join(' · ')}</span>
                      )}
                      {(!queue.roomRequired || queue.onDuty) && (entry.status !== 'called' || entry.owned) && (
                        <div className="admissions-actions">
                          <ProgressButton path={'/operations/queues/' + queue.key + '/entries/' + entry.id}
                            body={{ action: entry.status === 'skipped' ? 'return' : 'skip' }} submit={submit} secondary>
                            {entry.status === 'skipped' ? 'Return to queue' : 'Skip temporarily'}
                          </ProgressButton>
                          {entry.owned && (
                            <ProgressButton path={'/operations/queues/' + queue.key + '/entries/' + entry.id}
                              body={{ action: 'complete' }} submit={submit} secondary>
                              Complete service
                            </ProgressButton>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            <details className="queue-settings-panel">
              <summary>
                <span className="queue-settings-label">
                  {canConfigure ? <Settings size={15} aria-hidden="true" /> : <SlidersHorizontal size={15} aria-hidden="true" />}
                  {canConfigure ? 'Hours & capacity settings' : 'Hours & totals'}
                </span>
              </summary>
              <div className="queue-settings-body">
                <p className="queue-settings-summary">{queue.booked} reservations · {queue.completed} completed · {windowLabel(queue.settings.start, queue.settings.end)} ({queue.settings.capacity}/day)</p>
                {canConfigure && <QueueSettings key={JSON.stringify(queue.settings)} queue={queue} submit={submit} />}
              </div>
            </details>
          </article>
        );
      })}
    </div>
  </Section>;
}
