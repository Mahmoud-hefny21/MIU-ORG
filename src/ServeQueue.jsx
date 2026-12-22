import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Building2, Check, CheckCheck, ChevronRight, Clock3, Coffee, ListOrdered, Pause, Play, RotateCcw, Search,
  Ticket, UserRound, Users, X } from 'lucide-react';
import { serviceIcons } from './components.jsx';
import { waitingCount } from './Queues.jsx';
import './serve-queue.css';
import { facultyCode, formatMiuId } from './miu-id.js';

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
const duration = ms => {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
};
const minutesSince = (at, now) => (at ? Math.max(0, Math.round((now - at) / 60000)) + ' min' : '—');

function useNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function Popup({ title, icon: Icon, onClose, children, wide = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  return <dialog ref={dialog} className={'reservation-confirmation serve-dialog' + (wide ? ' is-wide' : '')} aria-label={title}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === dialog.current) onClose(); }}>
    <div className="reservation-confirm-head">
      <div className="reservation-confirm-title">
        {Icon && <span className="reservation-confirm-icon" aria-hidden="true"><Icon size={18} /></span>}
        <h2>{title}</h2>
      </div>
      <button type="button" className="mobile-menu-close" aria-label="Close" onClick={onClose}><X size={17} /></button>
    </div>
    <div className="reservation-confirm-body">{children}</div>
  </dialog>;
}

// The student's details, shared by the Current Student card and the waiting-list popup.
function StudentDetails({ entry, serviceName }) {
  const visit = entry.visit ?? {};
  const rows = [
    [UserRound, null, entry.name],
    [Ticket, 'MIU ID', formatMiuId(visit.studentId)],
    [Building2, 'Faculty', [visit.faculty && facultyCode(visit.faculty), visit.major].filter(Boolean).join(' · ')],
    [ListOrdered, 'Service', serviceName],
    [ChevronRight, 'Visit purpose', visit.purpose],
    [ChevronRight, 'Notes', entry.note],
  ];
  return <dl className="serve-student-details">
    {rows.filter(([, , value]) => value).map(([Icon, label, value], index) => <div key={index} className={index === 0 ? 'is-name' : undefined}>
      <Icon size={15} aria-hidden="true" />
      {label && <dt>{label}:</dt>}<dd>{value}</dd>
    </div>)}
  </dl>;
}

// Page 1 — pick the room and service, then start serving. The last choice on this device is picked already.
const lastServiceKey = 'miu-serve-last';
function SelectService({ queues, submit }) {
  const rooms = [...new Set(queues.flatMap(queue => queue.rooms ?? []))];
  const last = (() => { try { return JSON.parse(localStorage.getItem(lastServiceKey)) ?? {}; } catch { return {}; } })();
  const [room, setRoom] = useState(rooms.length === 1 ? rooms[0] : rooms.includes(last.room) ? last.room : '');
  const forRoom = queues.filter(queue => !room || (queue.rooms ?? []).includes(room));
  // One option per service; use that room's own numbers when the server sent them.
  const options = [...new Map(forRoom.map(queue => [queue.key, forRoom.find(item => item.key === queue.key && item.room === room) ?? queue])).values()];
  const [key, setKey] = useState(options.length === 1 ? options[0].key : options.some(queue => queue.key === last.key) ? last.key : '');
  const [busy, setBusy] = useState(false);
  const chosen = options.find(queue => queue.key === key) ?? (options.length === 1 ? options[0] : null);
  return <section className="serve-select stack">
    <div className="panel stack">
      <h2 className="serve-title">Select service</h2>
      {rooms.length > 0 && <label>Room<select value={room} onChange={event => { setRoom(event.target.value); setKey(''); }}>
        {rooms.length > 1 && <option value="">Choose a room</option>}
        {rooms.map(item => <option key={item}>{item}</option>)}
      </select></label>}
    </div>
    {(room || !rooms.length) && <div className="serve-service-list" role="radiogroup" aria-label="Available services">
      {options.map(queue => {
        const Icon = serviceIcons[queue.key] ?? Ticket;
        return <button type="button" role="radio" aria-checked={chosen?.key === queue.key} key={queue.key}
          className={'panel serve-service-option' + (chosen?.key === queue.key ? ' is-selected' : '')} onClick={() => setKey(queue.key)}>
          <span className="icon-box" aria-hidden="true"><Icon size={20} /></span>
          <span className="serve-service-name"><strong>{queue.name}</strong>{room && <small>{room}</small>}</span>
          <span className="serve-service-stats">
            <span><Users size={14} aria-hidden="true" /> <b>{waitingCount(queue)}</b> waiting</span>
            <span><UserRound size={14} aria-hidden="true" /> <b>{queue.staffWorking ?? 0}</b> staff</span>
            <span><Clock3 size={14} aria-hidden="true" /> {queue.staffWorking ? '~' + queue.estimatedMinutes + ' min' : 'No staff yet'}</span>
          </span>
          {chosen?.key === queue.key && <Check className="serve-service-check" size={20} aria-hidden="true" />}
        </button>;
      })}
      {!options.length && <p className="panel muted">No services in this room.</p>}
    </div>}
    <button type="button" className="button primary serve-start" disabled={!chosen || busy || (rooms.length > 0 && !room)} onClick={async () => {
      setBusy(true);
      try { localStorage.setItem(lastServiceKey, JSON.stringify({ room, key: chosen.key })); } catch { /* private mode: just don't remember */ }
      await submit('/operations/queues/' + chosen.key + '/duty', 'POST', { active: true, ...(room && { room }) });
      setBusy(false);
    }}><Play size={18} aria-hidden="true" /> {busy ? 'Starting…' : 'Start serving'}</button>
  </section>;
}

function TransferPopup({ entry, queue, services, onClose, run }) {
  const choices = services.filter(service => !['online', 'unavailable'].includes(service.mode));
  const [service, setService] = useState(queue.key);
  const rooms = choices.find(item => item.id === service)?.rooms ?? [];
  const [room, setRoom] = useState('');
  return <Popup title={'Transfer ' + entry.label} icon={ArrowLeftRight} onClose={onClose}>
    <p>The student keeps their place by check-in time. A different room gives them that room's number.</p>
    <label>Service<select value={service} onChange={event => { setService(event.target.value); setRoom(''); }}>
      {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Room<select value={room} onChange={event => setRoom(event.target.value)}>
      <option value="">Use the service's routing</option>
      {rooms.map(item => <option key={item}>{item}</option>)}
    </select></label>
    <div className="reservation-confirm-actions">
      <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="button primary" disabled={service === queue.key && (!room || room === queue.room)}
        onClick={async () => { if (await run('transfer', { service, room })) onClose(); }}>Transfer</button>
    </div>
  </Popup>;
}

function WaitingPopup({ queue, current, onClose, run, now }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const waiting = queue.entries.filter(entry => entry.status !== 'called')
    .sort((a, b) => (a.status === 'skipped') - (b.status === 'skipped') || (a.priorityOrder ?? 0) - (b.priorityOrder ?? 0));
  const search = query.trim().toLowerCase();
  const shown = waiting.filter(entry => !search || [entry.label, entry.name, entry.visit?.studentId, formatMiuId(entry.visit?.studentId)]
    .some(value => (value ?? '').toLowerCase().includes(search)));
  const staff = queue.staffWorking ?? 0;
  const estimate = position => staff ? '~' + Math.max(1, Math.ceil(position * (queue.averageMinutes ?? 5) / staff)) + ' min' : 'Waiting for staff';
  const entry = selected && waiting.find(item => item.id === selected);
  if (entry) return <Popup title={entry.label} icon={UserRound} onClose={onClose}>
    <StudentDetails entry={entry} serviceName={queue.name} />
    <p className="muted">Waiting {minutesSince(entry.checkedInAt, now)} · {entry.status === 'skipped' ? 'On hold' : 'Waiting'}</p>
    <div className="reservation-confirm-actions">
      <button type="button" className="button secondary" onClick={() => setSelected(null)}>Back to list</button>
      {entry.status === 'skipped' && <button type="button" className="button secondary" onClick={() => run('resume', {}, entry.id)}>Return to queue</button>}
      {!current && !queue.paused && <button type="button" className="button primary" onClick={async () => {
        if (await run('call', {}, entry.id)) onClose();
      }}>Call this student</button>}
    </div>
  </Popup>;
  return <Popup title={'Waiting list (' + waiting.length + ')'} icon={ListOrdered} onClose={onClose} wide>
    <label className="serve-search"><Search size={16} aria-hidden="true" />
      <input type="search" placeholder="Search by ticket, name or MIU ID" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search waiting list" />
    </label>
    {shown.length ? <div className="serve-table-wrap"><table className="serve-table">
      <thead><tr><th>#</th><th>Ticket</th><th>Student</th><th>MIU ID</th><th>Visit purpose</th><th>Waiting</th><th>Est. wait</th><th>Status</th></tr></thead>
      <tbody>{shown.map(item => {
        const position = waiting.filter(other => other.status !== 'skipped').indexOf(item) + 1;
        return <tr key={item.id} tabIndex={0} onClick={() => setSelected(item.id)} onKeyDown={event => { if (event.key === 'Enter') setSelected(item.id); }}>
          <td>{position || '—'}</td><td className="serve-ticket-cell">{item.label}</td><td>{item.name}</td><td>{formatMiuId(item.visit?.studentId) || '—'}</td>
          <td>{item.visit?.purpose || '—'}</td><td>{minutesSince(item.checkedInAt, now)}</td>
          <td>{item.status === 'skipped' ? '—' : estimate(position)}</td>
          <td><span className={item.status === 'skipped' ? 'pill is-warn' : 'pill'}>{item.status === 'skipped' ? 'On hold' : 'Waiting'}</span></td>
        </tr>;
      })}</tbody>
    </table></div> : <p className="muted">{waiting.length ? 'No student matches your search.' : 'No one is waiting.'}</p>}
    {queue.cancelled?.some(item => item.label.toLowerCase().includes(search)) && (
      <ul className="stack admissions-plain-list" aria-label="Cancelled tickets">
        {queue.cancelled.filter(item => item.label.toLowerCase().includes(search)).map(item => (
          <li className="admissions-published-item" key={item.id}>
            <strong>{item.label}</strong><span className="pill is-muted">Cancelled</span>
          </li>
        ))}
      </ul>
    )}
  </Popup>;
}

function OverviewPopup({ queue, onClose, now }) {
  return <Popup title="Queue overview" icon={Users} onClose={onClose}>
    <p className="muted">{queue.name}{queue.room && ' · ' + queue.room}{queue.staffWorking ? ' · estimated wait ~' + queue.estimatedMinutes + ' min' : ''}</p>
    <ul className="stack admissions-plain-list">
      {queue.team.map(member => <li className="admissions-published-item" key={member.id}>
        <strong>{member.name}{member.you && ' (you)'}</strong>
        <span className={member.paused ? 'pill is-warn' : member.current ? 'pill live-pill' : 'pill'}>
          {member.paused ? 'On break' : member.current ? member.current + ' · ' + duration(now - member.servingSince) : 'Ready'}
        </span>
        <span className="muted">{member.completed} done</span>
      </li>)}
    </ul>
  </Popup>;
}

// Page 2 — serve the queue. The current student and one control panel are the focus.
function Serve({ queue, services, submit, live }) {
  const [busy, setBusy] = useState('');
  const [popup, setPopup] = useState('');
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const current = queue.entries.find(entry => entry.id === queue.currentId) ?? null;
  const now = useNow();
  const waiting = waitingCount(queue);
  const canCall = !queue.paused && queue.entries.some(entry => entry.status === 'checked_in');
  const base = '/operations/queues/' + queue.key;
  async function run(action, body = {}, id = current?.id) {
    if (busy) return false;
    setBusy(action);
    setConfirmNoShow(false);
    const path = action === 'next' ? base + '/next' : base + '/entries/' + id;
    const result = await submit(path, 'POST', action === 'next' ? { currentId: body.currentId ?? null } : { action, ...body });
    setBusy('');
    return result;
  }
  const button = (action, label, Icon, { kind = 'secondary', body, disabled = false } = {}) =>
    <button type="button" className={'button ' + kind + ' serve-action'} disabled={Boolean(busy) || disabled}
      onClick={() => run(action, body)}><Icon size={18} aria-hidden="true" /> {busy === action ? 'Working…' : label}</button>;
  const started = Boolean(current?.startedAt);
  const transfer = <button type="button" className="button secondary serve-action" disabled={Boolean(busy)} onClick={() => setPopup('transfer')}>
    <ArrowLeftRight size={18} aria-hidden="true" /> Transfer
  </button>;
  const noShow = <button type="button" className={'button secondary serve-action serve-danger' + (confirmNoShow ? ' is-confirming' : '')} disabled={Boolean(busy)}
    onClick={() => (confirmNoShow ? run('noshow') : setConfirmNoShow(true))}>
    <X size={18} aria-hidden="true" /> {confirmNoShow ? 'Confirm no show' : 'No show'}
  </button>;

  return <section className="serve-page stack">
    <header className="panel serve-header">
      <div className="serve-header-info">
        <span className="serve-chip"><Building2 size={15} aria-hidden="true" /> {queue.room ?? 'All rooms'}</span>
        <span className="serve-chip"><ListOrdered size={15} aria-hidden="true" /> {queue.name}</span>
        {!live && <span className="pill is-warn">Reconnecting…</span>}
        {queue.paused && <span className="pill is-warn">On break</span>}
        <span className="muted">{queue.servedByYou ?? 0} served today</span>
      </div>
      {/* A break or a switch is only possible between students, so the buttons show only then. */}
      {(!current || queue.paused) && <div className="serve-header-actions">
        <button type="button" className="button secondary" disabled={Boolean(busy)} onClick={async () => {
          setBusy('break'); await submit(base + '/break', 'POST', { paused: !queue.paused }); setBusy('');
        }}>{queue.paused ? <><Play size={16} aria-hidden="true" /> Resume work</> : <><Coffee size={16} aria-hidden="true" /> Take break</>}</button>
        {!current && <button type="button" className="button secondary" disabled={Boolean(busy)}
          onClick={async () => { setBusy('switch'); await submit(base + '/duty', 'POST', { active: false }); setBusy(''); }}>
          <ArrowLeftRight size={16} aria-hidden="true" /> Switch service
        </button>}
      </div>}
    </header>

    <div className="serve-main">
      <article className="panel serve-current" aria-label="Current student">
        <div className="serve-current-head">
          <h2><UserRound size={20} aria-hidden="true" /> Current student</h2>
          {current && <span className="serve-current-meta">
            <span className={started ? 'pill live-pill' : 'pill'}>{started ? 'In service' : 'Called'}</span>
            <span className="pill"><Clock3 size={14} aria-hidden="true" /> {duration(now - (current.startedAt ?? current.calledAt))}</span>
          </span>}
        </div>
        {current ? <div className="serve-current-body">
          <div className="serve-ticket">
            <span>Ticket</span>
            <strong>{current.label}</strong>
            <small>Waited {current.checkedInAt && current.calledAt ? duration(current.calledAt - current.checkedInAt) : '—'}
              {current.calledAt && ' · called ' + clock.format(new Date(current.calledAt))}</small>
          </div>
          <StudentDetails entry={current} serviceName={queue.name} />
        </div> : <div className="serve-empty">
          <Ticket size={28} aria-hidden="true" />
          <p>{queue.paused ? 'You are on a break. Resume work to call students.' : waiting ? 'Press Call next to bring the next student.' : 'No one is waiting right now.'}</p>
        </div>}
      </article>

      <div className="panel serve-controls" aria-label="Queue controls">
        {!current && button('next', 'Call next', Play, { kind: 'primary serve-primary', disabled: !canCall })}
        {current && !started && button('start', 'Start service', Play, { kind: 'primary serve-primary' })}
        {current && started && button('next', canCall ? 'Complete & call next' : 'Complete', CheckCheck,
          { kind: 'primary serve-primary', body: { currentId: current.id } })}
        {current && <>
          <div className="serve-control-grid">
            {started ? transfer : button('recall', 'Recall', RotateCcw)}
            {started ? button('hold', 'Hold', Pause) : noShow}
          </div>
          <details key={current.id}>
            <summary>More actions</summary>
            <div className="serve-control-grid">
              {(!started || canCall) && button('complete', started ? 'Complete only' : 'Complete', Check)}
              {started ? button('recall', 'Recall', RotateCcw) : button('hold', 'Hold', Pause)}
              {started ? noShow : transfer}
            </div>
          </details>
        </>}
        <div className="serve-control-links">
          <button type="button" className="button secondary" onClick={() => setPopup('waiting')}>
            <ListOrdered size={16} aria-hidden="true" /> View waiting list ({waiting})
          </button>
          <button type="button" className="text-button" onClick={() => setPopup('overview')}>
            <Users size={15} aria-hidden="true" /> Queue overview ({queue.team?.length ?? 0} staff)
          </button>
        </div>
      </div>
    </div>

    {popup === 'waiting' && <WaitingPopup queue={queue} current={current} onClose={() => setPopup('')} run={run} now={now} />}
    {popup === 'overview' && <OverviewPopup queue={queue} onClose={() => setPopup('')} now={now} />}
    {popup === 'transfer' && current && <TransferPopup entry={current} queue={queue} services={services} onClose={() => setPopup('')} run={run} />}
  </section>;
}

// Staff portal: Select service, then Serve queue. The server remembers the session, so a refresh returns here.
export default function ServeQueue({ queues, services = [], submit, live = true }) {
  const active = queues.find(queue => queue.onDuty);
  return active ? <Serve queue={active} services={services} submit={submit} live={live} /> : <SelectService queues={queues} submit={submit} />;
}
