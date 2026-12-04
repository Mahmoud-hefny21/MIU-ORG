import { useState } from 'react';
import { CalendarClock, ClipboardList, FileSpreadsheet, Headphones, Home, LayoutDashboard, LayoutGrid, Megaphone, Ticket, UserRound, Users } from 'lucide-react';
import { AdmissionsNavigation, AdmissionsWorkspace, MembershipEditor, MembershipRoleBadge } from './admissions-components.jsx';
import MembershipImport from './MembershipImport.jsx';
import { Section } from './components.jsx';
import AdmissionsScheduling from './AdmissionsScheduling.jsx';
import AdmissionsCommunications from './AdmissionsCommunications.jsx';
import AdmissionsDashboard from './AdmissionsDashboard.jsx';
import Operations from './Operations.jsx';

const pages = [
  ['home', LayoutDashboard, 'Overview', 'Overview'],
  ['schedule', CalendarClock, 'Tasks & attendance', 'Tasks'],
  ['team', Users, 'Team', 'Team'],
  ['updates', Megaphone, 'Updates & events', 'Updates'],
  ['operations', ClipboardList, 'Live operations', 'Ops'],
  ['reports', FileSpreadsheet, 'Reports', 'Reports'],
];

const menuLinks = [
  { id: 'queue-home', icon: Home, label: 'Smart Queue Home', href: '/home' },
  { id: 'tickets', icon: Ticket, label: 'Tickets', href: '/tickets' },
  { id: 'services', icon: LayoutGrid, label: 'Services', href: '/services' },
  { id: 'profile', icon: UserRound, label: 'My Profile', href: '/profile' },
  { id: 'help', icon: Headphones, label: 'Smart Queue Help', href: '/help' },
];

function Directory({ members }) {
  const [query, setQuery] = useState('');
  const results = members.filter(member => [member.name, member.email, member.role].some(value =>
    value.toLowerCase().includes(query.trim().toLowerCase())));
  return <Section title="Team directory">
    <div className="panel stack">
      <label>Search by name, email or role<input type="search" placeholder="Filter team members…" value={query} onChange={event => setQuery(event.target.value)} /></label>
      {results.length === 0 && <p className="muted">No matching members.</p>}
      <div className="admissions-directory">
        {results.map(member => <article className="admissions-directory-card" key={member.id}>
          <div className="admissions-directory-head">
            <strong>{member.name}</strong>
            <MembershipRoleBadge role={member.role} starCount={member.starCount} />
          </div>
          <a href={'mailto:' + member.email}>{member.email}</a>
          {member.phone && <a href={'tel:' + member.phone}>{member.phone}</a>}
        </article>)}
      </div>
    </div>
  </Section>;
}

const teamViewMeta = {
  schedule: { title: 'Tasks & Attendance', subtitle: 'Assign daily tasks, manage shift batches, and track attendance.', icon: CalendarClock },
  team: { title: 'Team & Directory', subtitle: 'Browse team contacts, update memberships, and import rosters.', icon: Users },
  updates: { title: 'Updates & Events', subtitle: 'View announcements, campus events, and event attendance.', icon: Megaphone },
  operations: { title: 'Live Operations', subtitle: 'Verify arrivals, register walk-ins, handle handoffs, and track file requests.', icon: ClipboardList },
  reports: { title: 'Reports', icon: FileSpreadsheet },
};

function resolveTeamTitle(data, user) {
  const email = user?.email?.toLowerCase();
  const mine = (data.memberships ?? []).filter(m => m.active && m.email?.toLowerCase() === email);
  if (mine.some(m => m.role === 'leader')) return 'Team Leader';
  if (mine.some(m => m.role === 'assistant')) return 'Team Leader Assistant';
  return 'Admissions Team';
}

export default function AdmissionsTeam({ user }) {
  const [selection, setSelection] = useState({});
  const navigate = (view, options) => setSelection({ ...options, view });
  const currentView = selection.view ?? 'home';
  const meta = teamViewMeta[currentView];
  return <AdmissionsWorkspace
    title={data => (meta ? meta.title : resolveTeamTitle(data, user))}
    subtitle={data => (meta ? meta.subtitle : (data.managedScopes?.length ? 'Assignments, attendance, and team operations.' : 'Your schedule, attendance, and team updates.'))}
    icon={meta ? meta.icon : LayoutDashboard}
    nav={data => {
      const view = selection.view ?? 'home';
      return <AdmissionsNavigation pages={pages.filter(([id]) => {
        if (id === 'operations') return data.operations;
        if (id === 'reports') return data.managedScopes.length > 0;
        return true;
      })}
        view={view} select={navigate} team menuLinks={menuLinks} />;
    }}
  >{({ data, submit, busy, reload }) => {
    const view = selection.view ?? 'home';
    return <>
    {view === 'operations' && (data.operations ? <Operations user={user} view="admissions" initialTool={selection.tool} embedded /> : <p className="panel muted">No operational tools are assigned.</p>)}
    {view === 'home' && <AdmissionsDashboard overview={data} onNavigate={navigate} />}
    {view === 'reports' && data.managedScopes.length > 0 && <AdmissionsDashboard overview={data} onNavigate={navigate} reportsOnly />}
    {view === 'team' && <>
      {data.teams.length > 0 && <div className="admissions-pills">{data.teams.map(team => <span className="pill" key={team.id}>{team.name}</span>)}</div>}
      <Directory members={data.directory} />
      {data.managedScopes.length > 0 && <details className="panel stack"><summary>Manage members</summary><MembershipEditor data={data}
        members={data.memberships.filter(member => ['junior', 'senior', 'senior_star'].includes(member.role))}
        submit={submit} busy={busy} /></details>}
      <MembershipImport data={data} reload={reload} />
    </>}
    {view === 'schedule' && <AdmissionsScheduling data={data} submit={submit} busy={busy} initialDay={selection.day} initialScope={selection.scope} />}
    {view === 'updates' && <AdmissionsCommunications data={data} submit={submit} busy={busy} />}
    </>;
  }}</AdmissionsWorkspace>;
}
