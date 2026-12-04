import { useState } from 'react';
import { CalendarDays, Clock3, PauseCircle, PlayCircle, Search, Settings } from 'lucide-react';
import { DashboardHeading, ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { api } from './api.js';

const controlDescriptions = {
  onlineBookings: 'Allow students and applicants to reserve new arrival windows online. Existing reservations remain unaffected.',
  walkIns: 'Allow ushers and staff to register walk-in visitors on campus. Active queues continue operating normally.',
};

export function AdminControls() {
  const { data, error, reload } = useData('/admin/controls');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(feature, label) {
    const expected = Boolean(data[feature]);
    if (!window.confirm(expected ? 'Resume ' + label + '?' : 'Pause ' + label + '? Existing visits and active queues can continue.')) return;
    setBusy(true);
    setNotice('');
    try { await api('/admin/controls', 'PUT', { feature, paused: !expected, expected, confirm: true }); }
    catch (error) { setNotice(error.message); }
    finally { reload(); setBusy(false); }
  }
  return <section className="admin-content">
    <DashboardHeading
      title="System Controls"
      subtitle="Pause or resume new online bookings and campus walk-ins without interrupting active queues."
      icon={Settings}
    />
    <ErrorNote message={error || notice} />
    {!data && !error && <LoadingScreen label="Loading your page…" />}
    {data && <div className="admissions-grid-2">
      {[['onlineBookings', 'New online bookings'], ['walkIns', 'New walk-ins']].map(([feature, label]) => {
        const paused = Boolean(data[feature]);
        return (
          <article className="panel admin-card admin-control-card" key={feature}>
            <div className="dashboard-card-head">
              <h3>{label}</h3>
              <span className={paused ? 'pill' : 'pill live-pill'}>{paused ? 'Paused' : 'Open'}</span>
            </div>
            <p className="muted">{controlDescriptions[feature]}</p>
            <div className="admissions-actions">
              <button className={paused ? 'button primary' : 'button secondary'} disabled={busy} onClick={() => change(feature, label)}>
                {paused ? <><PlayCircle size={16} aria-hidden="true" /> Resume</> : <><PauseCircle size={16} aria-hidden="true" /> Pause</>}
              </button>
            </div>
          </article>
        );
      })}
    </div>}
  </section>;
}

export function AdminInsights({ data }) {
  const [metric, setMetric] = useState('bookings');
  const maximum = Math.max(1, ...data.activity.map(item => item[metric]));
  return <>
    <div className="dashboard-details">
      <Section title="Live room operations">
        <div className="panel dashboard-room-list">
          {data.rooms.map(room => <a className="dashboard-room-row" key={room.room}
            href={'/staff/bookings?day=' + data.days[0].day + '&room=' + encodeURIComponent(room.room)}>
            <strong>{room.room}</strong><span>{room.waiting} waiting · {room.serving} serving · {room.completed} completed</span>
          </a>)}
        </div>
      </Section>
      <Section title="Booking activity">
        <div className="panel stack">
          <label>Measure<select value={metric} onChange={event => setMetric(event.target.value)}>
            <option value="bookings">Online bookings</option><option value="visitors">Checked-in visits</option>
          </select></label>
          <ul className="admin-activity-chart" aria-label="Activity for the last seven calendar days">
            {data.activity.map(item => <li key={item.day} title={item.day}>
              <strong>{item[metric]}</strong>
              <span className="admin-activity-track" aria-hidden="true">
                <span style={{ height: (item[metric] / maximum) * 100 + '%' }} />
              </span>
              <time dateTime={item.day}>{item.day.slice(5)}</time>
            </li>)}
          </ul>
        </div>
      </Section>
    </div>
    <div className="dashboard-details admin-action-columns">
      <Section title="Attention required">
        <div className="panel stack">
          {data.alerts.length ? data.alerts.map(alert => <a key={alert.id} href={alert.href}><strong>{alert.heading}</strong> · {alert.detail}</a>)
            : <p>No issues detected by the current checks.</p>}
        </div>
      </Section>
      <Section title="System health">
        <div className="panel stack">
          <p>Database snapshot read · {data.health.readMs} ms</p>
          <p>Checked <time dateTime={new Date(data.health.checkedAt).toISOString()}>{new Date(data.health.checkedAt).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo' })}</time> Cairo time</p>
          <p className="muted">Backup status and push delivery metrics unavailable.</p>
        </div>
      </Section>
      <Section title="Quick actions">
        <div className="admin-shortcuts">
          <a className="panel" href="/staff/accounts">Manage accounts</a>
          <a className="panel" href="/staff/bookings">Find a booking</a>
          <a className="panel" href="/staff/queues">Open queues</a>
          <a className="panel" href="/admissions">Admissions workspace</a>
          <a className="panel" href="/staff/reports">Export reports</a>
          <a className="panel" href="/staff/controls">System controls</a>
        </div>
      </Section>
    </div>
  </>;
}

function VisitTimeline({ id }) {
  const { data, error } = useData('/admin/bookings/' + encodeURIComponent(id));
  return <div className="admin-timeline-wrap">
    <ErrorNote message={error} />
    {!data && !error && <LoadingScreen compact label="Loading timeline…" />}
    {data && (data.events.length ? <ol className="admin-timeline">{data.events.map((item, index) => <li key={index}>
      <strong>{item.label}</strong>
      <time dateTime={new Date(item.at).toISOString()}>{new Date(item.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })}</time>
      {item.detail && <span className="muted">{item.detail}</span>}
    </li>)}</ol> : <p className="muted">No timestamped events are recorded for this visit.</p>)}
  </div>;
}

export function AdminBookings() {
  const [filters, setFilters] = useState(() => Object.fromEntries(new URLSearchParams(window.location.search)));
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState(null);
  const { data, error, reload } = useData('/admin/bookings?' + new URLSearchParams({ ...filters, page }));
  const totalPages = data ? Math.max(1, Math.ceil(data.total / 25)) : 1;
  return <section className="admin-content">
    <DashboardHeading
      title="Bookings"
      subtitle="Search reservations and walk-ins across dates, rooms, and statuses, and inspect full visit timelines."
      icon={CalendarDays}
    />
    <form className="panel stack admin-card" onSubmit={event => {
      event.preventDefault();
      setFilters(Object.fromEntries(new FormData(event.currentTarget)));
      setPage(1);
      setOpened(null);
      reload();
    }}>
      <div className="admissions-fields">
        <label>Find a booking<input name="q" type="search" defaultValue={filters.q} placeholder="Name, ID, email, or ticket" maxLength={120} /></label>
        <label>Date<input name="day" type="date" defaultValue={filters.day} /></label>
        <label>Room<input name="room" placeholder="e.g. Room 007" defaultValue={filters.room} /></label>
        <label>Type<select name="type" defaultValue={filters.type}><option value="">All types</option><option value="online">Online</option><option value="walk-in">Walk-in</option></select></label>
        <label>Status<select name="status" defaultValue={filters.status}><option value="">All statuses</option>
          {['booked', 'checked_in', 'called', 'skipped', 'completed', 'replaced'].map(status => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
        </select></label>
      </div>
      <div className="admissions-actions">
        <button className="button primary"><Search size={16} aria-hidden="true" /> Search bookings</button>
      </div>
    </form>
    <ErrorNote message={error} />
    {!data && !error && <LoadingScreen label="Loading your page…" />}
    {data && <>
      <div className="admin-bookings-head">
        <strong>{data.total} matching {data.total === 1 ? 'booking' : 'bookings'}</strong>
        <span className="muted">Page {page} of {totalPages}</span>
      </div>
      {data.items.length === 0 && <p className="panel muted">No bookings match your current filters.</p>}
      <div className="admin-booking-list">
        {data.items.map(ticket => <article className="panel admin-booking-card" key={ticket.id}>
          <div className="admin-booking-top">
            <div className="admin-booking-title">
              <span className="admin-booking-code">{ticket.label}</span>
              <strong>{ticket.name}</strong>
            </div>
            <div className="admissions-pills">
              {ticket.type && <span className="pill">{ticket.type}</span>}
              <span className={ticket.status === 'completed' || ticket.status === 'called' ? 'pill live-pill' : 'pill'}>{ticket.status.replace('_', ' ')}</span>
            </div>
          </div>
          <p className="muted">{[ticket.day, ticket.service, ticket.room].filter(Boolean).join(' · ')}</p>
          <div className="admissions-actions">
            <button className="button secondary" type="button" aria-expanded={opened === ticket.id}
              onClick={() => setOpened(opened === ticket.id ? null : ticket.id)}>
              <Clock3 size={15} aria-hidden="true" /> {opened === ticket.id ? 'Hide timeline' : 'Visit timeline'}
            </button>
          </div>
          {opened === ticket.id && <VisitTimeline id={ticket.id} />}
        </article>)}
      </div>
      {data.total > 25 && (
        <div className="admissions-actions">
          <button className="button secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="button secondary" disabled={page * 25 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>}
  </section>;
}
