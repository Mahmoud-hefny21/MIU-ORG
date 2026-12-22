import { useState } from 'react';
import { CalendarClock, FileSpreadsheet, Headphones, Home, LayoutGrid, Megaphone, Settings, Ticket, UserRound, Users } from 'lucide-react';
import { AdmissionsNavigation, AdmissionsWorkspace, MembershipEditor, MembershipRoleBadge, useAdmissionsView } from './admissions-components.jsx';
import MembershipImport from './MembershipImport.jsx';
import AdmissionsScheduling from './AdmissionsScheduling.jsx';
import AdmissionsCommunications from './AdmissionsCommunications.jsx';
import Operations from './Operations.jsx';

// Today is the whole day's work on one page: the leader's checklist, or a member's task with its tools under it.
// Only Today and Updates sit in the bottom bar; the rest is in Menu.
const pages = [
  ['home', CalendarClock, 'Today', 'Today'],
  ['updates', Megaphone, 'Updates & events', 'Updates'],
  ['team', Users, 'Team', 'Team'],
  ['setup', Settings, 'Tasks & batches', 'Setup'],
  ['attendance', FileSpreadsheet, 'Attendance', 'Attendance'],
];
const inMenu = ['team', 'setup', 'attendance'];

const menuLinks = [
  { id: 'queue-home', icon: Home, label: 'Smart Queue Home', href: '/home' },
  { id: 'tickets', icon: Ticket, label: 'Tickets', href: '/tickets' },
  { id: 'services', icon: LayoutGrid, label: 'Services', href: '/services' },
  { id: 'profile', icon: UserRound, label: 'My Profile', href: '/profile' },
  { id: 'help', icon: Headphones, label: 'Smart Queue Help', href: '/help' },
];

function Directory({ members }) {
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const results = members.filter(member => [member.name, member.email, member.role].some(value =>
    (value ?? '').toLowerCase().includes(query.trim().toLowerCase())));
  const shown = showAll || query.trim() ? results : results.slice(0, 8);
  return <section>
    <div className="panel stack">
      <input type="search" aria-label="Search by name, email or role" placeholder="Search by name, email or role…" value={query} onChange={event => setQuery(event.target.value)} />
      {results.length === 0 && <p className="muted">No matching members.</p>}
      <div className="admissions-directory">
        {shown.map(member => <article className="admissions-directory-card" key={member.id}>
          <div className="admissions-directory-head">
            <strong>{member.name}</strong>
            <MembershipRoleBadge role={member.role} starCount={member.starCount} />
          </div>
          <a href={'mailto:' + member.email}>{member.email}</a>
          {member.phone && <a href={'tel:' + member.phone}>{member.phone}</a>}
        </article>)}
      </div>
      {shown.length < results.length && <button type="button" className="text-button" onClick={() => setShowAll(true)}>Show all {results.length}</button>}
    </div>
  </section>;
}

const titles = { home: 'Today', updates: 'Updates & Events', team: 'Team', setup: 'Tasks & batches', attendance: 'Attendance' };

export default function AdmissionsTeam({ user }) {
  const [selection, navigate] = useAdmissionsView(pages);
  const view = selection.view;
  const leadsOf = data => data.managedScopes?.length > 0;
  const pagesOf = data => pages.filter(([id]) => (id !== 'team' || leadsOf(data) || data.directory?.length) &&
    (id !== 'setup' || leadsOf(data)) &&
    // A day lead's Today is the team's checklist, with no attendance page of its own.
    (id !== 'attendance' || leadsOf(data) || !data.backupScopes?.length));
  const viewOf = data => pagesOf(data).some(([id]) => id === view) ? view : 'home';
  const pageOf = data => pages.find(([id]) => id === viewOf(data));
  return <AdmissionsWorkspace
    title={data => titles[viewOf(data)]}
    icon={data => pageOf(data)[1]}
    compact
    nav={data => <AdmissionsNavigation
      pages={pagesOf(data)} view={viewOf(data)} select={navigate} team inMenu={inMenu} menuLinks={menuLinks} />}
  >{({ data, submit, busy, reload }) => { const view = viewOf(data); return <>
    {['home', 'setup', 'attendance'].includes(view) && <AdmissionsScheduling data={data} submit={submit} busy={busy}
      initialDay={selection.day} initialScope={selection.scope} section={view === 'home' ? 'today' : view} onSection={navigate}
      tools={data.operations ? <Operations user={user} view="admissions" initialTool={data.primaryOperation} embedded /> : null} />}
    {view === 'team' && <>
      <Directory members={data.directory} />
      {leadsOf(data) && <>
        <details className="panel stack"><summary>Manage members</summary><MembershipEditor data={data}
          members={data.memberships.filter(member => !['leader', 'assistant'].includes(member.role))}
          submit={submit} busy={busy} /></details>
        <details className="panel stack"><summary>Import members from Excel</summary><MembershipImport data={data} reload={reload} /></details>
      </>}
    </>}
    {view === 'updates' && <AdmissionsCommunications data={data} submit={submit} busy={busy} />}
  </>; }}</AdmissionsWorkspace>;
}
