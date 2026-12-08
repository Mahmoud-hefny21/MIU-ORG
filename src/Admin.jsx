import { useState } from 'react';
import { Activity, AlertTriangle, BarChart3, Building2, CalendarDays, ChartNoAxesColumn, CheckCircle2, ChevronRight, ClipboardCheck, Clock3, FileSpreadsheet, Layers, LayoutList, Radio, RefreshCw, ScanLine, Settings, UsersRound, Zap } from 'lucide-react';
import { api } from './api.js';
import { DashboardHeading, ErrorNote, LoadingScreen, MobileOverflowMenu, ReportExport, Section, serviceIcons, useData } from './components.jsx';
import Operations from './Operations.jsx';
import { AdminBookings, AdminControls } from './AdminInsights.jsx';
import { roleLabels as roles } from './role-labels.js';
import './admin.css';

const pages = {
  overview: [ChartNoAxesColumn, 'Overview'],
  accounts: [UsersRound, 'Accounts & roles'],
  bookings: [CalendarDays, 'Bookings'],
  queues: [LayoutList, 'Service queues'],
  arrivals: [ScanLine, 'Arrivals'],
  handoff: [ClipboardCheck, 'Handoffs'],
  reports: [FileSpreadsheet, 'Reports'],
  controls: [Activity, 'System controls'],
};

function AccountForm({ save, busy, onClose }) {
  const [role, setRole] = useState('student');
  const applicant = role === 'applicant';
  return <form className="panel stack admin-card" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await save('/admin/accounts', 'POST', Object.fromEntries(new FormData(form)))) {
      form.reset();
      setRole('student');
      onClose?.();
    }
  }}>
    <div className="dashboard-card-head">
      <h3>Add new account</h3>
      {onClose && <button type="button" className="text-button" onClick={onClose}>Close</button>}
    </div>
    <div className="admissions-fields">
      <label>Role<select name="role" value={role} onChange={event => setRole(event.target.value)}>
        {Object.entries(roles).filter(([key]) => key !== 'disabled').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Display name<input name="name" placeholder="e.g. Sara Ahmed" maxLength={120} required /></label>
      <label>{applicant ? 'Username' : 'MIU email'}<input key={applicant ? 'username' : 'email'} name="identifier"
        placeholder={applicant ? 'e.g. mahmoud2406700' : 'name2406700@miuegypt.edu.eg'} type={applicant ? 'text' : 'email'} maxLength={190} required
        {...(applicant && { pattern: '[A-Za-z][A-Za-z._\-]*[0-9]{7}', title: 'First name + year + ID, for example mahmoud2406700' })} />
        {applicant && <small className="muted">First name + year + ID. mahmoud2406700 gives MIU ID 2024/06700.</small>}
      </label>
      {applicant && <label>Initial password<input name="password" type="password" placeholder="Min. 12 characters" autoComplete="new-password" minLength={12} maxLength={200} required /></label>}
    </div>
    <div className="admissions-actions">
      <button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
    </div>
  </form>;
}

function Accounts() {
  const { data, error, reload } = useData('/admin/accounts');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [adding, setAdding] = useState(false);

  async function save(path, method, body) {
    setBusy(true);
    setNotice('');
    try {
      await api(path, method, body);
      reload();
      return true;
    } catch (error) { setNotice(error.message); return false; }
    finally { setBusy(false); }
  }

  const all = data ?? [];
  const totalCount = all.length;
  const studentApplicantCount = all.filter(a => ['student', 'applicant'].includes(a.role)).length;
  const disabledCount = all.filter(a => a.role === 'disabled').length;
  const staffCount = totalCount - studentApplicantCount - disabledCount;

  const matches = all.filter(account => {
    if (roleFilter && account.role !== roleFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return [account.name, account.email, account.username, roles[account.role]].some(value => value?.toLowerCase().includes(q));
  });

  return <section className="admin-content">
    <DashboardHeading
      title="Accounts & Roles"
      subtitle="Create accounts, manage university staff permissions, and reset applicant passwords."
      icon={UsersRound}
    />
    <ErrorNote message={error || notice} />
    {!data && !error && <LoadingScreen label="Loading your page…" />}
    {data && <>
      <dl className="admin-kpi-4" aria-label="Account summary">
        <div className="panel admin-kpi-card is-blush">
          <span className="admin-kpi-icon" aria-hidden="true"><UsersRound size={19} /></span>
          <div><dd>{totalCount}</dd><dt>Total Accounts</dt></div>
        </div>
        <div className="panel admin-kpi-card">
          <span className="admin-kpi-icon" aria-hidden="true"><Settings size={19} /></span>
          <div><dd>{staffCount}</dd><dt>Staff &amp; Admins</dt></div>
        </div>
        <div className="panel admin-kpi-card is-ok">
          <span className="admin-kpi-icon" aria-hidden="true"><CheckCircle2 size={19} /></span>
          <div><dd>{studentApplicantCount}</dd><dt>Students &amp; Applicants</dt></div>
        </div>
        <div className="panel admin-kpi-card">
          <span className="admin-kpi-icon" aria-hidden="true"><AlertTriangle size={19} /></span>
          <div><dd>{disabledCount}</dd><dt>Disabled</dt></div>
        </div>
      </dl>

      <div className="panel admin-filter-bar">
        <div className="admissions-fields admin-filter-fields">
          <label>Search accounts<input type="search" placeholder="Name, email, username, or role…" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <label>Filter by role
            <select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}>
              <option value="">All roles ({totalCount})</option>
              {Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <button type="button" className={adding ? 'button secondary' : 'button primary'} onClick={() => setAdding(value => !value)}>
          {adding ? 'Close form' : '+ Add account'}
        </button>
      </div>

      {adding && <AccountForm save={save} busy={busy} onClose={() => setAdding(false)} />}

      <Section title={`Account directory (${matches.length})`}>
        {!matches.length && <p className="panel muted">No matching accounts found.</p>}
        <div className="admin-account-list">{matches.map(account => {
          const initials = (account.name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
          return (
            <article className="panel admin-account" key={account.id}>
              <div className="admin-account-identity">
                <span className="account-avatar" aria-hidden="true">{initials}</span>
                <div>
                  <strong>{account.name}</strong>
                  <p>{account.email || account.username}</p>
                  <span className={account.role === 'disabled' ? 'pill' : 'pill live-pill'}>{roles[account.role] || account.role}</span>
                </div>
              </div>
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
                  <label>New password<input name="password" type="password" placeholder="Min. 12 characters" autoComplete="new-password" minLength={12} maxLength={200} required /></label>
                  <button className="button secondary" disabled={busy}>Reset password</button>
                </form>
              </details>}
            </article>
          );
        })}</div>
      </Section>
    </>}
  </section>;
}

function Overview() {
  const { data, error, reload } = useData('/admin/overview', 10000);
  const [selectedDate, setSelectedDate] = useState('');
  const [chartMode, setChartMode] = useState('bookings');
  const day = data?.days.find(day => day.day === selectedDate) || data?.days[0];
  const completed = data?.history.completed || 0;
  const total = data?.history.total || 0;
  const allTimeRate = total ? Math.round((completed * 100) / total) : 0;
  const totalAccounts = data?.accounts ? Object.values(data.accounts).reduce((sum, n) => sum + n, 0) : 0;
  const customerCount = (data?.accounts?.student ?? 0) + (data?.accounts?.applicant ?? 0);
  const totalRemaining = day ? day.services.reduce((sum, s) => sum + (s.remaining || 0), 0) : 0;

  const summaryItems = day ? [
    { label: 'Reservations', value: day.total, Icon: UsersRound, tone: 'is-blush' },
    { label: 'Booked', value: day.booked, Icon: CalendarDays, tone: '' },
    { label: 'Waiting', value: day.waiting, Icon: Clock3, tone: '' },
    { label: 'Now Serving', value: day.called, Icon: Activity, tone: '' },
    { label: 'Completed', value: day.completed, Icon: CheckCircle2, tone: 'is-ok' },
    { label: 'Open Slots', value: totalRemaining, Icon: Layers, tone: 'is-accent' },
  ] : [];

  const liveRows = day ? [
    ...day.rooms.map(room => ({
      key: 'room:' + room.room,
      name: room.room,
      href: '/staff/handoff' + (roomLinks[room.room] ? '?room=' + roomLinks[room.room] : ''),
      active: room.waiting > 0 || room.called > 0 || room.total > 0,
      waiting: room.waiting,
      serving: room.called,
      completed: room.completed,
      Icon: Building2,
    })),
    ...day.services.filter(service => service.key !== 'registrar').map(service => ({
      key: 'svc:' + service.key,
      name: service.name,
      href: '/staff/queues',
      active: service.waiting > 0 || service.called > 0 || service.total > 0,
      waiting: service.waiting,
      serving: service.called,
      completed: service.completed,
      Icon: serviceIcons[service.key] || LayoutList,
    })),
  ] : [];

  const chartBars = data?.activity?.length
    ? data.activity.map(item => ({
        key: item.day,
        label: new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(item.day + 'T00:00:00Z')),
        value: item[chartMode] ?? 0,
      }))
    : (data?.days ?? []).map((item, idx) => ({
        key: item.day,
        label: idx === 0 ? 'Today' : idx === 1 ? 'Tomorrow' : new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(item.day + 'T00:00:00Z')),
        value: item.total,
      }));
  const chartMax = Math.max(1, ...chartBars.map(bar => bar.value));

  const backendAlerts = (data?.alerts ?? []).map(alert => ({
    key: 'srv:' + alert.id,
    title: alert.heading,
    detail: alert.detail,
    severity: 'danger',
    href: alert.href || '/staff/queues',
  }));
  const alerts = backendAlerts.length ? backendAlerts : (day ? [
    ...day.services
      .filter(s => s.waiting > 0 && s.called === 0)
      .map(s => ({ key: 'wait:' + s.key, title: s.name, detail: `${s.waiting} waiting with no ticket currently called`, severity: 'danger', href: '/staff/queues' })),
    ...day.services
      .filter(s => s.remaining === 0)
      .map(s => ({ key: 'full:' + s.key, title: s.name, detail: 'No reservations are available for this date', severity: 'warn', href: '/staff/queues' })),
    ...(data?.today?.pendingFiles > 0
      ? [{ key: 'files', title: 'File Requests', detail: `${data.today.pendingFiles} file request(s) currently pending`, severity: 'warn', href: '/staff/handoff' }]
      : []),
  ] : []);

  return <section className="admin-content dashboard-overview">
    <DashboardHeading
      title="Administration Overview"
      subtitle="Central control center for queues, bookings, services, rooms, team, and system"
      icon={ChartNoAxesColumn}
    />
    <div className="panel admissions-toolbar dashboard-priorities">
      <div className="admissions-actions">
        <a className="button primary" href="/staff/queues"><LayoutList size={16} aria-hidden="true" /> Open Queues</a>
        <a className="button secondary" href="/staff/controls"><Settings size={16} aria-hidden="true" /> System Controls</a>
        <a className="button secondary" href="/staff/bookings"><CalendarDays size={16} aria-hidden="true" /> Bookings</a>
        <a className="button secondary" href="/staff/reports"><FileSpreadsheet size={16} aria-hidden="true" /> Export Reports</a>
      </div>
      <div className="admissions-toolbar-left">
        {day && <label className="dashboard-day">Report date
          <select value={day.day} onChange={event => setSelectedDate(event.target.value)}>
            {data.days.map(({ day }, index) => {
              const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
              return <option key={day} value={day}>{index === 0 ? `Today · ${short}` : index === 1 ? `Tomorrow · ${short}` : short}</option>;
            })}
          </select>
        </label>}
        <button className="icon-button dashboard-refresh-btn" type="button" aria-label="Refresh overview" title="Refresh overview" onClick={reload}>
          <RefreshCw size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
    <ErrorNote message={error} />
    {!day && !error && <LoadingScreen label="Loading your page…" />}
    {day && <>
      <dl className="admin-kpi-6" aria-label="Daily reservation summary">
        {summaryItems.map(({ label, value, Icon, tone }) => (
          <div className={`panel admin-kpi-card ${tone}`} key={label}>
            <span className="admin-kpi-icon" aria-hidden="true"><Icon size={19} /></span>
            <div><dd>{value}</dd><dt>{label}</dt></div>
          </div>
        ))}
      </dl>

      <div className="admin-mid-grid">
        <article className="panel admin-card">
          <div className="dashboard-card-head">
            <h3><Radio size={18} aria-hidden="true" /> Live Operations</h3>
            <span className="pill live-pill">Live</span>
          </div>
          <div className="admin-live-list">
            {liveRows.map(row => {
              const Icon = row.Icon;
              return (
                <a className="admin-live-row" key={row.key} href={row.href}>
                  <span className="admin-live-name">
                    <span className="admin-live-icon" aria-hidden="true"><Icon size={15} /></span>
                    <strong>{row.name}</strong>
                    <span className={row.active ? 'admin-live-dot is-on' : 'admin-live-dot'}>{row.active ? 'Active' : 'Idle'}</span>
                  </span>
                  <span className="admin-live-stat"><Clock3 size={13} aria-hidden="true" /> {row.waiting} Waiting</span>
                  <span className="admin-live-stat"><Activity size={13} aria-hidden="true" /> {row.serving} Serving</span>
                  <span className="admin-live-stat is-ok"><CheckCircle2 size={13} aria-hidden="true" /> {row.completed} Done</span>
                  <ChevronRight size={15} className="admin-live-arrow" aria-hidden="true" />
                </a>
              );
            })}
          </div>
        </article>

        <article className="panel admin-card">
          <div className="dashboard-card-head">
            <div>
              <h3><BarChart3 size={18} aria-hidden="true" /> Booking Activity</h3>
              <small className="muted">Last 7 calendar days</small>
            </div>
            <div className="admin-chart-toggle" role="group" aria-label="Chart mode">
              <button type="button" aria-pressed={chartMode === 'bookings'} onClick={() => setChartMode('bookings')}>Bookings</button>
              <button type="button" aria-pressed={chartMode === 'visitors'} onClick={() => setChartMode('visitors')}>Visitors</button>
            </div>
          </div>
          <div className="admin-bar-chart" role="img" aria-label="Booking activity bar chart">
            {chartBars.map(bar => (
              <div className="admin-bar-col" key={bar.key}>
                <span className="admin-bar-val">{bar.value}</span>
                <div className="admin-bar-track">
                  <div className="admin-bar-fill" style={{ height: `${Math.max(8, Math.round((bar.value / chartMax) * 100))}%` }} />
                </div>
                <span className="admin-bar-label">{bar.label}</span>
              </div>
            ))}
          </div>
        </article>
      </div>

      <div className="admin-bottom-grid">
        <article className="panel admin-card">
          <div className="dashboard-card-head">
            <h3><AlertTriangle size={17} aria-hidden="true" /> Attention Required</h3>
            <span className={alerts.length ? 'pill' : 'pill live-pill'}>{alerts.length ? `${alerts.length} ${alerts.length === 1 ? 'Alert' : 'Alerts'}` : 'All Clear'}</span>
          </div>
          {alerts.length > 0 ? (
            <div className="admin-alert-list">
              {alerts.map(item => (
                <a className={`admin-alert-row is-${item.severity}`} key={item.key} href={item.href}>
                  <span className="admin-alert-dot" aria-hidden="true" />
                  <div>
                    <strong>{item.title}</strong>
                    <small className="muted">{item.detail}</small>
                  </div>
                  <ChevronRight size={15} aria-hidden="true" />
                </a>
              ))}
            </div>
          ) : (
            <div className="admin-all-clear">
              <CheckCircle2 size={20} aria-hidden="true" />
              <div>
                <strong>All queues operating smoothly</strong>
                <small className="muted">No blocked queues, full days, or overdue file requests.</small>
              </div>
            </div>
          )}
        </article>

        <article className="panel admin-card">
          <div className="dashboard-card-head">
            <h3><Activity size={17} aria-hidden="true" /> System Health</h3>
            <span className={error ? 'pill' : 'pill live-pill'}>{error ? 'Connection problem' : 'Connected'}</span>
          </div>
          <dl className="admin-health-list">
            {data.health && <div><dt><CheckCircle2 size={14} aria-hidden="true" /> Database Read</dt><dd>{data.health.readMs} ms</dd></div>}
            <div><dt><CheckCircle2 size={14} aria-hidden="true" /> Average Wait Today</dt><dd>{data.today?.averageWait == null ? '—' : `${data.today.averageWait} min`}</dd></div>
            <div><dt><CheckCircle2 size={14} aria-hidden="true" /> Average Service</dt><dd>{data.today?.averageService == null ? '—' : `${data.today.averageService} min`}</dd></div>
            <div><dt><CheckCircle2 size={14} aria-hidden="true" /> Check-ins &amp; Walk-ins</dt><dd>{data.today?.checkedIn ?? 0} / {data.today?.walkIns ?? 0}</dd></div>
            <div><dt><CheckCircle2 size={14} aria-hidden="true" /> All-Time Completion</dt><dd>{completed} / {total} ({allTimeRate}%)</dd></div>
            <div><dt><CheckCircle2 size={14} aria-hidden="true" /> Registered Accounts</dt><dd>{totalAccounts} ({customerCount} users)</dd></div>
          </dl>
        </article>

        <article className="panel admin-card">
          <div className="dashboard-card-head">
            <h3><Zap size={17} aria-hidden="true" /> Quick Actions</h3>
          </div>
          <div className="admin-quick-grid">
            <a className="admin-quick-tile" href="/staff/accounts"><UsersRound size={20} aria-hidden="true" /><span>Manage Users</span></a>
            <a className="admin-quick-tile" href="/staff/bookings"><CalendarDays size={20} aria-hidden="true" /><span>Bookings</span></a>
            <a className="admin-quick-tile" href="/staff/queues"><LayoutList size={20} aria-hidden="true" /><span>Queue Settings</span></a>
            <a className="admin-quick-tile" href="/staff/arrivals"><ScanLine size={20} aria-hidden="true" /><span>Arrivals</span></a>
            <a className="admin-quick-tile" href="/staff/reports"><FileSpreadsheet size={20} aria-hidden="true" /><span>Export Reports</span></a>
            <a className="admin-quick-tile" href="/staff/controls"><Settings size={20} aria-hidden="true" /><span>System Controls</span></a>
          </div>
        </article>
      </div>
    </>}
  </section>;
}

function Reports() {
  return <section className="admin-content">
    <DashboardHeading
      title="Excel Reports"
      subtitle="Export styled MIU reservation workbooks across all services, rooms, and custom date periods."
      icon={FileSpreadsheet}
    />
    <ReportExport
      endpoint="/admin/reservations.xlsx"
      title="Download reservations Excel (All services)"
      subtitle="Administrator export includes all services, rooms, and full student/applicant details for the chosen period."
    />
  </section>;
}

const roomLinks = { 'Room 007': '007', 'Room OOB': 'oob' };
const mobilePrimary = new Set(['overview', 'queues', 'arrivals']);
const shortLabels = { overview: 'Overview', queues: 'Queues', arrivals: 'Arrivals' };

export default function Admin({ user, view }) {
  const overflowItems = [
    ...Object.entries(pages)
      .filter(([id]) => !mobilePrimary.has(id))
      .map(([id, [Icon, label]]) => ({ id, icon: Icon, label, href: '/staff/' + id, active: id === view })),
    { id: 'admissions', icon: UsersRound, label: 'Admissions', href: '/admissions', active: false },
  ];
  return <div className="admin-workspace">
    <nav className="admin-navigation" aria-label="Administration">
      {Object.entries(pages).map(([id, [Icon, label]]) => (
        <a
          key={id}
          href={'/staff/' + id}
          className={mobilePrimary.has(id) ? undefined : 'nav-mobile-overflow'}
          aria-current={id === view ? 'page' : undefined}
        >
          <Icon size={18} aria-hidden="true" />
          <span className="nav-label-full">{label}</span>
          <span className="nav-label-short">{shortLabels[id] || label}</span>
        </a>
      ))}
      <a href="/admissions" className="nav-mobile-overflow"><UsersRound size={18} aria-hidden="true" /><span className="nav-label-full">Admissions</span></a>
      <MobileOverflowMenu items={overflowItems} />
    </nav>
    {view === 'overview' ? <Overview /> : view === 'accounts' ? <Accounts /> : view === 'bookings' ? <AdminBookings /> :
      view === 'reports' ? <Reports /> : view === 'controls' ? <AdminControls /> : <Operations user={user} view={view} embedded />}
  </div>;
}
