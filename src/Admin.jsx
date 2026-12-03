import { useState } from 'react';
import { ChartNoAxesColumn, ClipboardCheck, LayoutList, ScanLine, UsersRound } from 'lucide-react';
import { api, date } from './api.js';
import { ErrorNote, Section, useData } from './components.jsx';
import Operations from './Operations.jsx';
import './admin.css';

const roles = {
  applicant: 'Applicant', student: 'MIU Student', outside: 'Outside Usher', inside: 'Inside Usher (both rooms)',
  inside_007: 'Usher · Room 007', inside_oob: 'Usher · Room OOB',
  registrar: 'Registrar Staff', advising_staff: 'Academic Advising Staff', finance_staff: 'Tuition Payment Staff',
  operator: 'Queue Operator', admin: 'Administrator', disabled: 'Disabled',
};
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

function Stats({ items }) {
  return <dl className="dashboard-stats">{items.map(([label, value]) => <div className="panel" key={label}>
    <dt>{label}</dt><dd>{value}</dd>
  </div>)}</dl>;
}

function Overview() {
  const { data, error } = useData('/admin/overview', 10000);
  const [tomorrow, setTomorrow] = useState(false);
  const day = data?.days[Number(tomorrow)];
  return <section className="admin-content">
    <h1>Administration dashboard</h1>
    <ErrorNote message={error} />
    {day && <>
      <label className="dashboard-day">Report date<select value={String(tomorrow)} onChange={event => setTomorrow(event.target.value === 'true')}>
        {data.days.map(({ day }, index) => <option key={day} value={String(Boolean(index))}>{date(day)}</option>)}
      </select></label>
      <Stats items={[[ 'Reservations', day.total ], [ 'Booked', day.booked ], [ 'Waiting', day.waiting ], [ 'Now serving', day.called ], [ 'Completed', day.completed ]]} />
      <Section title="Service activity"><div className="dashboard-services">{day.services.map(service => <article className="panel stack" key={service.key}>
        <h3>{service.name}</h3>
        <div className="dashboard-progress" role="progressbar" aria-label={service.name + ' completion'} aria-valuenow={service.completed} aria-valuemin={0} aria-valuemax={Math.max(1, service.total)}><span style={{ width: (service.total ? 100 * service.completed / service.total : 0) + '%' }} /></div>
        <p>{service.completed} of {service.total} completed</p><p>{service.waiting} waiting · {service.called} serving</p><p>{service.remaining} places available</p>
      </article>)}</div></Section>
      <Section title="Registrar rooms"><Stats items={day.rooms.map(room => [room.room + ' reservations', room.total])} /></Section>
      <Section title="All-time activity"><Stats items={[[ 'Reservations', data.history.total ], [ 'Completed', data.history.completed ], [ 'Completion rate', (data.history.total ? Math.round(data.history.completed * 100 / data.history.total) : 0) + '%' ]]} /></Section>
      <Section title="Accounts by role"><Stats items={Object.entries(data.accounts).map(([role, count]) => [roles[role], count])} /></Section>
    </>}
  </section>;
}

export default function Admin({ user, view }) {
  return <div className="admin-workspace">
    <nav className="admin-navigation" aria-label="Administration">
      {Object.entries(pages).map(([id, [Icon, label]]) => <a key={id} href={'/staff/' + id} aria-current={id === view ? 'page' : undefined}><Icon size={18} />{label}</a>)}
    </nav>
    {view === 'overview' ? <Overview /> : view === 'accounts' ? <Accounts /> : <Operations user={user} view={view} embedded />}
  </div>;
}
