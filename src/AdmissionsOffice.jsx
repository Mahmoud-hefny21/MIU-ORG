import { useState } from 'react';
import { CalendarClock, ChartNoAxesColumn, ClipboardList, FileSpreadsheet, LayoutDashboard, Megaphone, Settings, Users } from 'lucide-react';
import { AdmissionsNavigation, AdmissionsWorkspace, MembershipEditor } from './admissions-components.jsx';
import MembershipImport from './MembershipImport.jsx';
import AdmissionsScheduling from './AdmissionsScheduling.jsx';
import Operations from './Operations.jsx';
import AdmissionsConfiguration from './AdmissionsConfiguration.jsx';
import AdmissionsCommunications from './AdmissionsCommunications.jsx';
import AdmissionsDashboard from './AdmissionsDashboard.jsx';

const pages = [
  ['home', LayoutDashboard, 'Overview', 'Overview'],
  ['schedule', CalendarClock, 'Tasks & schedule', 'Tasks'],
  ['members', Users, 'Teams & membership', 'Members'],
  ['operations', ClipboardList, 'Live operations', 'Ops'],
  ['updates', Megaphone, 'Updates & events', 'Updates'],
  ['settings', Settings, 'Services & rooms', 'Settings'],
  ['reports', FileSpreadsheet, 'Reports', 'Reports'],
];

const officeViewMeta = {
  home: { title: 'Admissions Office', subtitle: 'Manage teams, daily schedules, attendance, rooms, and live operations.', icon: LayoutDashboard },
  schedule: { title: 'Tasks & Schedule', subtitle: 'Assign daily tasks, manage shift batches, and export attendance.', icon: CalendarClock },
  members: { title: 'Teams & Membership', subtitle: 'Create teams & seasons, manage student rosters, and import from Excel.', icon: Users },
  operations: { title: 'Live Operations', subtitle: 'Verify arrivals, register walk-ins, handle handoffs, and track file requests.', icon: ClipboardList },
  updates: { title: 'Updates & Events', subtitle: 'Manage campus events, record attendance, and publish team announcements.', icon: Megaphone },
  settings: { title: 'Services & Rooms', subtitle: 'Configure services, room numbering, reset times, and staff room access.', icon: Settings },
  reports: { title: 'Reports', icon: FileSpreadsheet },
};

export default function AdmissionsOffice({ user }) {
  const [selection, setSelection] = useState(() => {
    const view = new URLSearchParams(window.location.search).get('view');
    return { view: pages.some(([id]) => id === view) ? view : 'home' };
  });
  const { view } = selection;
  const navigate = (view, options) => setSelection({ ...options, view });
  const adminLink = user.role === 'admin' ? { href: '/staff/overview', icon: ChartNoAxesColumn, label: 'Admin panel', shortLabel: 'Admin' } : null;
  const meta = officeViewMeta[view] || officeViewMeta.home;
  return <AdmissionsWorkspace
    title={meta.title}
    subtitle={meta.subtitle}
    icon={meta.icon}
    nav={<AdmissionsNavigation pages={pages} view={view} select={navigate} extraLink={adminLink} />}
  >{({ data, submit, busy, reload }) => <>
    {view === 'home' && <AdmissionsDashboard overview={data} onNavigate={navigate} isOffice />}
    {view === 'reports' && <AdmissionsDashboard overview={data} onNavigate={navigate} isOffice reportsOnly />}
    {view === 'operations' && <Operations user={user} view="admissions" initialTool={selection.tool} embedded />}
    {view === 'settings' && <>
      <AdmissionsConfiguration seasons={data.seasons} submit={submit} busy={busy} />
      {data.assignmentOnly === false && <details className="panel stack">
        <summary>Switch ushers to daily task-based access (Cutover)</summary>
        <p className="muted">Convert mapped usher accounts to student access and verify published assignments before enabling assignment-only access.</p>
        <div className="admissions-actions">
          <button className="button primary" disabled={busy} onClick={() => submit('/admissions/cutover', 'POST', { confirm: true })}>Enable assignment-only access</button>
        </div>
      </details>}
    </>}
    {view === 'members' && <>
      <details className="panel stack" open={!data.teams.length || undefined}>
        <summary>Add a team</summary>
        <form className="stack" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          if (await submit('/admissions/quick-setup', 'POST', Object.fromEntries(new FormData(form)))) form.reset();
        }}>
          <label>Team name<input name="name" placeholder="e.g. Admissions Ushers" required maxLength={120} /></label>
          <div className="admissions-actions"><button className="button primary" disabled={busy}>Create team</button></div>
        </form>
      </details>
      {data.teams.length > 0 && !data.seasons.some(period => period.start <= data.day && period.end >= data.day) &&
        <button className="button primary" type="button" disabled={busy} onClick={() =>
          submit('/admissions/quick-setup', 'POST', {})}>Open team roster</button>}
      <details className="panel stack"><summary>Manage members</summary>
        <MembershipEditor data={data} members={data.memberships} oversight submit={submit} busy={busy} />
      </details>
      <MembershipImport data={data} reload={reload} />
    </>}
    {view === 'schedule' && <AdmissionsScheduling data={data} submit={submit} busy={busy} initialDay={selection.day} initialScope={selection.scope} oversight />}
    {view === 'updates' && <AdmissionsCommunications data={data} submit={submit} busy={busy} oversight />}
  </>}</AdmissionsWorkspace>;
}
