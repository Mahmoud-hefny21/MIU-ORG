import { useEffect, useRef } from 'react';
import { Bell, ChevronDown, ChevronRight, Headphones, LayoutGrid, LogOut, Ticket, UserRound } from 'lucide-react';
import { CampusPhoto, ErrorNote, useData } from './components.jsx';
import { roleLabels } from './role-labels.js';

const customerLinks = [
  { href: '/tickets', label: 'My tickets', Icon: Ticket },
  { href: '/services', label: 'Browse services', Icon: LayoutGrid },
  { href: '/help', label: 'Smart Queue help', Icon: Headphones },
];

function Avatar({ user }) {
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return <span className="account-avatar" aria-hidden="true">{initials || <UserRound size={16} />}</span>;
}

function AccountLink({ href, label, Icon }) {
  return <a href={href}><span><Icon size={16} /></span>{label}<ChevronRight size={17} className="account-chevron" /></a>;
}

export function AccountMenu({ user, logout, enablePush, switchTestRole, switchingRole }) {
  const menu = useRef(null);
  useEffect(() => {
    function closeOutside(event) {
      if (!menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);

  return <details className="account-menu" ref={menu} onKeyDown={event => {
    if (event.key === 'Escape' && menu.current.open) {
      menu.current.open = false;
      menu.current.querySelector('summary').focus();
    }
  }}>
    <summary aria-label="My account"><Avatar user={user} /><ChevronDown size={14} /></summary>
    <div className="account-actions">
      <div className="account-menu-heading"><Avatar user={user} /><strong>{user.name}</strong></div>
      {user.role === 'admin' ? <>
        <AccountLink href="/staff/overview" label="Admin Dashboard" Icon={LayoutGrid} />
        <AccountLink href="/staff/accounts" label="Accounts & roles" Icon={UserRound} />
      </> : ['applicant', 'student'].includes(user.role) && <>
        <AccountLink href="/profile" label="My Profile" Icon={UserRound} />
        {customerLinks.map(link => <AccountLink key={link.href} {...link} />)}
      </>}
      {switchTestRole && <label className="account-test-role">Local test role
        <select value={user.testRole || ''} disabled={switchingRole} onChange={event => {
          menu.current.open = false;
          switchTestRole(event.target.value || null);
        }}>
          <option value="">Administrator · live data</option>
          {Object.entries(roleLabels).filter(([role]) => role !== 'disabled').map(([role, label]) => (
            <option key={role} value={role}>{label}{role === 'admin' ? ' · test data' : ''}</option>
          ))}
        </select>
      </label>}
      {enablePush && <button onClick={() => { menu.current.open = false; enablePush(); }}><span><Bell size={16} /></span>Enable queue notifications</button>}
      <button onClick={() => { menu.current.open = false; logout(); }}><span><LogOut size={16} /></span>Sign out</button>
    </div>
  </details>;
}

export function Profile({ user, campusImage }) {
  const { data: tickets, error } = useData('/tickets', 10000);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const upcoming = tickets?.filter(ticket => ticket.day >= today && ticket.status !== 'completed' && ticket.status !== 'replaced').length;
  const completed = tickets?.filter(ticket => ticket.status === 'completed').length;

  return <div className="workspace profile-page panel">
    <section className="profile-cover">
      <CampusPhoto url={campusImage} caption={false} />
      <h1>My Profile</h1>
    </section>
    <div className="profile-identity"><Avatar user={user} /><h2>{user.name}</h2><p>{user.role === 'student' ? 'MIU Student' : 'Accepted Applicant'}</p></div>
    <ErrorNote message={error} />
    <dl className="profile-stats">
      <div><dt>Reservations</dt><dd>{tickets?.length ?? '—'}</dd></div>
      <div><dt>Upcoming</dt><dd>{upcoming ?? '—'}</dd></div>
      <div><dt>Completed</dt><dd>{completed ?? '—'}</dd></div>
    </dl>
    <nav className="account-actions" aria-label="Profile shortcuts">
      {customerLinks.map(link => <AccountLink key={link.href} {...link} />)}
    </nav>
  </div>;
}
