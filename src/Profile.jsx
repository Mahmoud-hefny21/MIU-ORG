import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Building2, ChevronDown, ChevronRight, ClipboardCheck, Headphones, LayoutGrid, ListOrdered, LogOut, MapPin, ScanLine, Ticket, UserRound, UsersRound, X } from 'lucide-react';
import { CampusPhoto, ErrorNote, useData } from './components.jsx';
import { roleLabels } from './role-labels.js';

const customerLinks = [
  { href: '/tickets', label: 'My tickets', Icon: Ticket },
  { href: '/services', label: 'Browse services', Icon: LayoutGrid },
  { href: '/help', label: 'Smart Queue help', Icon: Headphones },
];

const adminDashboards = [
  { href: '/staff/overview', label: 'Admin Dashboard', Icon: LayoutGrid },
  { href: '/staff/student', label: 'Student', Icon: UserRound },
  { href: '/staff/applicant', label: 'Applicant', Icon: Ticket },
  { href: '/admissions', label: 'Admissions Office', Icon: Building2 },
  { href: '/admissions?view=schedule', label: 'Team Leader & Assistant · Tasks', Icon: ClipboardCheck },
  { href: '/admissions?view=members', label: 'Usher team · Members', Icon: UsersRound },
  { href: '/staff/arrivals', label: 'Outside Usher · Arrivals', Icon: ScanLine },
  { href: '/staff/handoff?room=007', label: 'Room 007 Usher', Icon: Building2 },
  { href: '/staff/handoff?room=oob', label: 'Room OOB Usher', Icon: Building2 },
  { href: '/staff/queues?service=registrar', label: 'Registrar queue', Icon: ListOrdered },
  { href: '/staff/queues?service=advising', label: 'Academic Advising queue', Icon: ListOrdered },
  { href: '/staff/queues?service=finance', label: 'Tuition Payment queue', Icon: ListOrdered },
  { href: '/staff/accounts', label: 'Accounts & roles', Icon: UserRound },
];

function Avatar({ user }) {
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return <span className="account-avatar" aria-hidden="true">{initials || <UserRound size={16} />}</span>;
}

function AccountLink({ href, label, Icon }) {
  return <a href={href}><span><Icon size={16} /></span>{label}<ChevronRight size={17} className="account-chevron" /></a>;
}

export function AccountMenu({ user, logout, enablePush }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = event => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return <>
    <button
      type="button"
      className="account-menu-trigger"
      aria-label="My account"
      aria-expanded={open}
      onClick={() => setOpen(value => !value)}
    >
      <Avatar user={user} />
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && createPortal(
      <>
        <div className="mobile-menu-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
        <div className="account-sheet" role="dialog" aria-modal="true" aria-label="Account menu">
          <div className="mobile-menu-header">
            <div className="account-sheet-user">
              <Avatar user={user} />
              <div>
                <strong>{user.name}</strong>
                <small>{roleLabels[user.role] || user.role}</small>
              </div>
            </div>
            <button type="button" className="mobile-menu-close" aria-label="Close account menu" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="mobile-menu-list">
            {user.role === 'admin' ? adminDashboards.map(({ href, label, Icon }) => (
              <a className="mobile-menu-row" href={href} key={href} onClick={() => setOpen(false)}>
                <span className="mobile-menu-icon"><Icon size={18} aria-hidden="true" /></span><span>{label}</span>
              </a>
            )) : ['applicant', 'student', 'outside', 'inside_007', 'inside_oob'].includes(user.role) && <>
              <a className="mobile-menu-row" href="/profile" onClick={() => setOpen(false)}>
                <span className="mobile-menu-icon"><UserRound size={18} /></span><span>My Profile</span>
              </a>
              {customerLinks.map(({ href, label, Icon }) => (
                <a key={href} className="mobile-menu-row" href={href} onClick={() => setOpen(false)}>
                  <span className="mobile-menu-icon"><Icon size={18} /></span><span>{label}</span>
                </a>
              ))}
            </>}
            {enablePush && <button type="button" className="mobile-menu-row" onClick={() => { setOpen(false); enablePush(); }}>
              <span className="mobile-menu-icon"><Bell size={18} /></span><span>Enable queue notifications</span>
            </button>}
            <button type="button" className="mobile-menu-row" onClick={() => { setOpen(false); logout(); }}>
              <span className="mobile-menu-icon"><LogOut size={18} /></span><span>Sign out</span>
            </button>
          </div>
        </div>
      </>,
      document.body,
    )}
  </>;
}

export function Profile({ user, campusImage }) {
  const { data: tickets, error } = useData('/tickets', 10000);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const upcoming = tickets?.filter(ticket => ticket.day >= today && !['completed', 'replaced', 'cancelled'].includes(ticket.status)).length;
  const completed = tickets?.filter(ticket => ticket.status === 'completed').length;

  return <div className="workspace profile-page panel">
    <section className="profile-cover">
      <CampusPhoto url={campusImage} caption={false} />
      <div className="profile-cover-copy">
        <span className="hero-badge">MIU Smart Queue</span>
        <h1>My Profile</h1>
        <div className="hero-meta">
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </section>
    <div className="profile-identity"><Avatar user={user} /><h2>{user.name}</h2><p>{roleLabels[user.role] || (user.role === 'student' ? 'MIU Student' : 'Accepted Applicant')}</p></div>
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
