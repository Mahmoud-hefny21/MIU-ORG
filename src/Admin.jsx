import { useState } from 'react';
import { ChartNoAxesColumn, ClipboardCheck, Download, LayoutList, RefreshCw, ScanLine, UsersRound } from 'lucide-react';
import { api, date, downloadExcel } from './api.js';
import { ErrorNote, Section, useData } from './components.jsx';
import Operations from './Operations.jsx';
import { roleLabels as roles } from './role-labels.js';
import './admin.css';

const pages = { overview: [ChartNoAxesColumn, 'Overview'], accounts: [UsersRound, 'Accounts & roles'],
  queues: [LayoutList, 'Service queues'], arrivals: [ScanLine, 'Arrivals'], handoff: [ClipboardCheck, 'Handoffs'] };

function AccountForm({ save, busy }) {
  const [role, setRole] = useState('student');
  const applicant = role === 'applicant';
  return <form className="panel stack" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await save('/admin/accounts', 'POST', Object.fromEntries(new FormData(form)))) {
      form.reset();
      setRole('student');
    }
  }}>
    <h2>Add account</h2>
    <label>Role<select name="role" value={role} onChange={event => setRole(event.target.value)}>
      {Object.entries(roles).filter(([key]) => key !== 'disabled').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>Display name<input name="name" maxLength={120} required /></label>
    <label>{applicant ? 'Username' : 'MIU email'}<input key={applicant ? 'username' : 'email'} name="identifier" type={applicant ? 'text' : 'email'} maxLength={190} required /></label>
    {applicant && <label>Initial password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /></label>}
    <button className="button primary" disabled={busy}>Add account</button>
  </form>;
}

function Accounts() {
  const { data, error, reload } = useData('/admin/accounts');
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  async function save(path, method, body) {
    setBusy(true);
    setNotice('');
    setSaved('');
    try {
      await api(path, method, body);
      setSaved(method === 'POST' ? 'Account added.' : path.endsWith('/password') ? 'Password reset.' : 'Role updated.');
      reload();
      return true;
    } catch (error) { setNotice(error.message); return false; }
    finally { setBusy(false); }
  }

  const matches = data?.filter(account => [account.name, account.email, account.username, roles[account.role]]
    .some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));
  return <section className="admin-content">
    <h1>Accounts &amp; roles</h1>
    <ErrorNote message={error || notice} />
    {saved && <p role="status">{saved}</p>}
    <AccountForm save={save} busy={busy} />
    <Section title="Account directory">
      <label>Search accounts<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      {data && !matches.length && <p>No matching accounts.</p>}
      <div className="admin-account-list">{matches?.map(account => <article className="panel admin-account" key={account.id}>
        <div><strong>{account.name}</strong><p>{account.email || account.username}</p><span className="pill">{roles[account.role]}</span></div>
        {account.email && account.role !== 'admin' && <form onSubmit={event => {
          event.preventDefault();
          const role = new FormData(event.currentTarget).get('role');
          if (role !== account.role) save('/admin/accounts/' + account.id + '/role', 'PUT', { role });
        }}>
          <label>Assigned role<select key={account.role} name="role" defaultValue={account.role}>
            {Object.entries(roles).filter(([key]) => key !== 'applicant').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <button className="button secondary" disabled={busy}>Save role</button>
        </form>}
        {account.role === 'applicant' && <details>
          <summary>Reset password</summary>
          <form onSubmit={async event => {
            event.preventDefault();
            const form = event.currentTarget;
            const password = new FormData(form).get('password');
            if (await save('/admin/accounts/' + account.id + '/password', 'PUT', { password })) form.reset();
          }}>
            <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={200} required /></label>
            <button className="button secondary" disabled={busy}>Reset password</button>
          </form>
        </details>}
      </article>)}</div>
    </Section>
  </section>;
}

function Stats({ items, className = '' }) {
  return <dl className={`dashboard-stats ${className}`}>{items.map(([label, value]) => <div className="panel" key={label}>
    <dt>{label}</dt><dd>{value}</dd>
  </div>)}</dl>;
}

function Overview() {
  const { data, error, reload } = useData('/admin/overview', 10000);
  const [selectedDate, setSelectedDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const day = data?.days.find(day => day.day === selectedDate) || data?.days[0];
  const completed = data?.history.completed || 0;
  const total = data?.history.total || 0;
  async function exportReservations() {
    setExporting(true);
    setExportError('');
    try { await downloadExcel('/admin/reservations.xlsx'); }
    catch (error) { setExportError(error.message); }
    finally { setExporting(false); }
  }

  return <section className="admin-content dashboard-overview">
    <header className="dashboard-header panel">
      <h1>Administration overview</h1>
      <div className="dashboard-header-actions">
        {day && <label className="dashboard-day">Report date
          <select value={day.day} onChange={event => setSelectedDate(event.target.value)}>
            {data.days.map(({ day }, index) => <option key={day} value={day}>{index === 0 ? 'Today' : 'Tomorrow'} · {date(day)}</option>)}
          </select>
        </label>}
        <button className="button secondary dashboard-export" type="button" disabled={exporting} onClick={exportReservations}>
          <Download size={17} aria-hidden="true" /> {exporting ? 'Preparing Excel…' : 'Download past reservations'}
        </button>
      </div>
    </header>
    <ErrorNote message={exportError} />
    <ErrorNote message={error} />
    {error && <button className="text-button" type="button" onClick={reload}><RefreshCw size={16} aria-hidden="true" /> Refresh overview</button>}
    {!day && !error && <p role="status">Loading overview…</p>}
    {day && <>
      <Stats className="dashboard-summary" items={[[ 'Reservations', day.total ], [ 'Booked', day.booked ],
        [ 'Waiting', day.waiting ], [ 'Now serving', day.called ], [ 'Completed', day.completed ]]} />
      <Section title="Service activity"><div className="dashboard-services">{day.services.map(service => <article className="panel stack" key={service.key}>
        <div className="dashboard-service-heading"><h3>{service.name}</h3><span className="muted">{service.completed}/{service.total} complete</span></div>
        <progress className="dashboard-progress" aria-label={service.name + ' completion'} value={service.completed} max={Math.max(1, service.total)} />
        <dl className="dashboard-service-metrics">
          <div><dt>Waiting</dt><dd>{service.waiting}</dd></div>
          <div><dt>Serving</dt><dd>{service.called}</dd></div>
          <div><dt>Available</dt><dd>{service.remaining}</dd></div>
        </dl>
      </article>)}</div></Section>
      <div className="dashboard-details">
        <Section title="Registrar room reservations"><Stats items={day.rooms.map(room => [room.room, room.total])} /></Section>
        <Section title="All-time activity"><Stats items={[[ 'Reservations', total ], [ 'Completed', completed ],
          [ 'Completion rate', (total ? Math.round(completed * 100 / total) : 0) + '%' ]]} /></Section>
      </div>
      <Section title="Accounts by role">
        <dl className="dashboard-role-counts panel">{Object.entries(data.accounts).map(([role, count]) => (
          <div key={role}><dt>{roles[role] || role}</dt><dd>{count}</dd></div>
        ))}</dl>
      </Section>
    </>}
  </section>;
}

export default function Admin({ user, view }) {
  return <div className="admin-workspace">
    <nav className="admin-navigation" aria-label="Administration">
      {Object.entries(pages).map(([id, [Icon, label]]) => (
        <a key={id} href={'/staff/' + id} aria-current={id === view ? 'page' : undefined}>
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
        </a>
      ))}
    </nav>
    {view === 'overview' ? <Overview /> : view === 'accounts' ? <Accounts /> : <Operations user={user} view={view} embedded />}
  </div>;
}
