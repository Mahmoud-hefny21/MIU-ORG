import { useState } from 'react';
import { CalendarClock, ClipboardList, Headphones, Home, LayoutGrid, Megaphone, ScanLine, Ticket, UserRound, Users } from 'lucide-react';
import { AdmissionsNavigation, AdmissionsWorkspace, MembershipEditor, MembershipRoleBadge, useAdmissionsView } from './admissions-components.jsx';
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

function viewMeta(view, leads) {
  if (view === 'team') return { title: 'Team', subtitle: leads ? 'Contacts, members and Excel roster import.' : 'Find your teammates’ contacts.', icon: Users };
  if (view === 'updates') return { title: 'Updates & Events', subtitle: leads ? 'Announcements, events and event attendance.' : 'Announcements and events.', icon: Megaphone };
  if (view === 'operations') return { title: 'Live Operations', subtitle: 'Check-ins, walk-ins, handoffs and file requests.', icon: ClipboardList };
  return { title: leads ? 'Daily Tasks' : 'My Day', subtitle: leads ? 'Assign today’s tasks, batches and attendance.' : 'Your task, who works with you, and your attendance.', icon: CalendarClock };
}

export default function AdmissionsTeam({ user }) {
  const [selection, navigate] = useAdmissionsView(pages);
  const view = selection.view;
  const leadsOf = data => data.managedScopes?.length > 0;
  return <AdmissionsWorkspace
    title={data => viewMeta(view, leadsOf(data)).title}
    subtitle={data => viewMeta(view, leadsOf(data)).subtitle}
    icon={data => viewMeta(view, leadsOf(data)).icon}
    nav={data => <AdmissionsNavigation
      pages={pages.filter(([id]) => id !== 'operations' || data.operations)
        .map(page => page[0] === 'home' && !leadsOf(data) ? ['home', CalendarClock, 'My day', 'My day'] : page)}
      view={view} select={navigate} team menuLinks={menuLinks} />}
  >{({ data, submit, busy, reload }) => <>
    {view === 'home' && <AdmissionsScheduling data={data} submit={submit} busy={busy} initialDay={selection.day} initialScope={selection.scope}
      memberAction={data.operations && <button type="button" className="button primary" onClick={() => navigate('operations', { tool: data.primaryOperation })}>
        <ScanLine size={16} aria-hidden="true" /> {operationLabels[data.primaryOperation] ?? 'Open room handoffs'}
      </button>} />}
    {view === 'operations' && (data.operations ? <Operations user={user} view="admissions" initialTool={selection.tool} embedded /> : <p className="panel muted">No operational tools are assigned.</p>)}
    {view === 'team' && <>
      <Directory members={data.directory} />
      {leadsOf(data) && <details className="panel stack"><summary>Manage members</summary><MembershipEditor data={data}
        members={data.memberships.filter(member => !['leader', 'assistant'].includes(member.role))}
        submit={submit} busy={busy} /></details>}
      {leadsOf(data) && <MembershipImport data={data} reload={reload} />}
    </>}
    {view === 'updates' && <AdmissionsCommunications data={data} submit={submit} busy={busy} />}
  </>}</AdmissionsWorkspace>;
}
