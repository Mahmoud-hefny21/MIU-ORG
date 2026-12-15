import { useState } from 'react';
import { CalendarClock, ClipboardList, Headphones, Home, LayoutGrid, Megaphone, ScanLine, Ticket, UserRound, Users } from 'lucide-react';
import { AdmissionsNavigation, AdmissionsWorkspace, MembershipEditor, MembershipRoleBadge, membershipRoleLabels, useAdmissionsView } from './admissions-components.jsx';
import MembershipImport from './MembershipImport.jsx';
import { Section } from './components.jsx';
import AdmissionsScheduling from './AdmissionsScheduling.jsx';
import AdmissionsCommunications from './AdmissionsCommunications.jsx';
import Operations from './Operations.jsx';

// Home is the day's work: task assignment for leaders, "my task" for members.
const pages = [
  ['home', CalendarClock, 'Daily tasks', 'Tasks'],
  ['team', Users, 'Team', 'Team'],
  ['updates', Megaphone, 'Updates & events', 'Updates'],
  ['operations', ClipboardList, 'Live operations', 'Ops'],
];
const operationLabels = { 'check-in': 'Check in a visitor', 'walk-in': 'Register walk-in' };
const operationLabel = data => data.primaryOperation === 'handoffs' && data.rooms?.length
  ? 'Open ' + data.rooms.join(' & ') : operationLabels[data.primaryOperation] ?? 'Open room handoffs';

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
    (value ?? '').toLowerCase().includes(query.trim().toLowerCase())));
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

function viewMeta(view, leads, runs = leads) {
  if (view === 'team') return { title: 'Team', subtitle: leads ? 'Contacts, members and Excel roster import.' : 'Find your teammates’ contacts.', icon: Users };
  if (view === 'updates') return { title: 'Updates & Events', subtitle: leads ? 'Announcements, events and event attendance.' : 'Announcements and events.', icon: Megaphone };
  if (view === 'operations') return { title: 'Live Operations', subtitle: 'Check-ins, walk-ins, handoffs and file requests.', icon: ClipboardList };
  if (runs && !leads) return { title: 'Daily Tasks', subtitle: 'You are the day lead: assign today’s tasks and mark attendance.', icon: CalendarClock };
  return { title: leads ? 'Daily Tasks' : 'My Day', subtitle: leads ? 'Your day, today’s tasks, who’s here and attendance.' : 'Tap “I’m here” when you arrive, then open your tools.', icon: CalendarClock };
}

export default function AdmissionsTeam({ user }) {
  const [selection, navigate] = useAdmissionsView(pages);
  const view = selection.view;
  const leadsOf = data => data.managedScopes?.length > 0;
  const runsOf = data => leadsOf(data) || data.backupScopes?.length > 0;
  const pagesOf = data => pages
    .filter(([id]) => (id !== 'team' || leadsOf(data) || data.directory?.length) && (id !== 'operations' || data.operations))
    .map(page => page[0] === 'home' && !runsOf(data) ? ['home', CalendarClock, 'My day', 'My day'] : page);
  const viewOf = data => pagesOf(data).some(([id]) => id === view) ? view : 'home';
  const meta = data => {
    const selectedView = viewOf(data);
    const page = viewMeta(selectedView, leadsOf(data), runsOf(data));
    if (selectedView !== 'home') return page;
    const role = ['leader', 'assistant', 'senior_star', 'senior', 'junior'].find(item => data.ownRoles?.includes(item));
    return { ...page, title: (membershipRoleLabels[role] ?? 'Admissions Team') + ' Dashboard' };
  };
  return <AdmissionsWorkspace
    title={data => meta(data).title}
    subtitle={data => meta(data).subtitle}
    icon={data => meta(data).icon}
    compact={view !== 'home'}
    nav={data => <AdmissionsNavigation
      pages={pagesOf(data)} view={viewOf(data)} select={navigate} team menuLinks={menuLinks} />}
  >{({ data, submit, busy, reload }) => { const view = viewOf(data); return <>
    {view === 'home' && <AdmissionsScheduling data={data} submit={submit} busy={busy} initialDay={selection.day} initialScope={selection.scope}
      memberAction={data.operations ? ({ primary }) => <button type="button" className={'button ' + (primary ? 'primary' : 'secondary')}
        onClick={() => navigate('operations', { tool: data.primaryOperation })}>
        <ScanLine size={16} aria-hidden="true" /> {operationLabel(data)}
      </button> : null} />}
    {view === 'operations' && <Operations user={user} view="admissions" initialTool={selection.tool} embedded />}
    {view === 'team' && <>
      <Directory members={data.directory} />
      {leadsOf(data) && <>
        <details className="panel stack"><summary>Manage members</summary><MembershipEditor data={data}
          members={data.memberships.filter(member => !['leader', 'assistant'].includes(member.role))}
          submit={submit} busy={busy} /></details>
        <MembershipImport data={data} reload={reload} />
      </>}
    </>}
    {view === 'updates' && <AdmissionsCommunications data={data} submit={submit} busy={busy} />}
  </>; }}</AdmissionsWorkspace>;
}
