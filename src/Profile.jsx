import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Building2, ChevronDown, ChevronRight, ClipboardCheck, Headphones, LayoutGrid, ListOrdered, LogOut, MapPin, ScanLine, Ticket, UserRound, UsersRound, X } from 'lucide-react';
import { CampusPhoto, ErrorNote, useData } from './components.jsx';
import { roleLabels } from './role-labels.js';
import { api } from './api.js';
import CustomerDetailsFields from './CustomerDetails.jsx';

const customerLinks = [
  { href: '/tickets', label: 'My tickets', Icon: Ticket },
  { href: '/services', label: 'Browse services', Icon: LayoutGrid },
  { href: '/help', label: 'Smart Queue help', Icon: Headphones },
];

const adminMenuGroups = [
  {
    id: 'admin',
    label: 'Administration',
    Icon: LayoutGrid,
    items: [
      { href: '/staff/overview', label: 'Admin Dashboard', Icon: LayoutGrid },
      { href: '/staff/accounts', label: 'Accounts & roles', Icon: UserRound },
    ],
  },
  {
    id: 'customer',
    label: 'Customer Views',
    Icon: UserRound,
    items: [
      { href: '/staff/student', label: 'Student', Icon: UserRound },
      { href: '/staff/applicant', label: 'Applicant', Icon: Ticket },
    ],
  },
  {
    id: 'admissions',
    label: 'Admissions Office',
    Icon: Building2,
    items: [
      { href: '/admissions', label: 'Office overview', Icon: Building2 },
      { href: '/admissions?view=schedule', label: 'Tasks & schedule', Icon: ClipboardCheck },
      { href: '/admissions?view=members', label: 'Usher team & members', Icon: UsersRound },
      { href: '/admissions?view=activity', label: 'Member activity', Icon: UsersRound },
    ],
  },
  {
    id: 'operations',
    label: 'Live Operations',
    Icon: ListOrdered,
    items: [
      { href: '/staff/arrivals', label: 'Arrivals · Check-in', Icon: ScanLine },
      { href: '/staff/handoff?room=007', label: 'Room 007 handoffs', Icon: Building2 },
      { href: '/staff/handoff?room=oob', label: 'Room OOB handoffs', Icon: Building2 },
      { href: '/staff/queues?service=registrar', label: 'Registrar queue', Icon: ListOrdered },
      { href: '/staff/queues?service=advising', label: 'Academic Advising queue', Icon: ListOrdered },
      { href: '/staff/queues?service=finance', label: 'Tuition Payment queue', Icon: ListOrdered },
    ],
  },
];

function currentHref() {
  return window.location.pathname + window.location.search;
}

function Avatar({ user }) {
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return <span className="account-avatar" aria-hidden="true">{initials || <UserRound size={16} />}</span>;
}

function AccountLink({ href, label, Icon }) {
  return <a href={href}><span><Icon size={16} /></span>{label}<ChevronRight size={17} className="account-chevron" /></a>;
}

export function AccountMenu({ user, logout, enablePush }) {
  const [open, setOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState(() => {
    const here = currentHref();
    return adminMenuGroups.find(group => group.items.some(item => item.href === here))?.id ?? 'admin';
  });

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
            {user.role === 'admin' ? adminMenuGroups.map(({ id, label, Icon, items }) => {
              const expanded = openGroup === id;
              const here = currentHref();
              return (
                <div className={'account-menu-group' + (expanded ? ' is-open' : '')} key={id}>
                  <button
                    type="button"
                    className="mobile-menu-row account-menu-group-trigger"
                    aria-expanded={expanded}
                    onClick={() => setOpenGroup(current => (current === id ? '' : id))}
                  >
                    <span className="mobile-menu-icon"><Icon size={18} aria-hidden="true" /></span>
                    <span>{label}</span>
                    <ChevronDown size={16} className="account-group-chevron" aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className="account-menu-sub">
                      {items.map(({ href, label: itemLabel, Icon: ItemIcon }) => (
                        <a
                          className={'account-menu-subrow' + (here === href ? ' is-active' : '')}
                          href={href}
                          key={href}
                          onClick={() => setOpen(false)}
                        >
                          <ItemIcon size={15} aria-hidden="true" />
                          <span>{itemLabel}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            }) : ['applicant', 'student'].includes(user.role) && <>
              <a className="mobile-menu-row" href="/profile" onClick={() => setOpen(false)}>
                <span className="mobile-menu-icon"><UserRound size={18} /></span><span>My Profile</span>
              </a>
              {customerLinks.map(({ href, label, Icon }) => (
                <a key={href} className="mobile-menu-row" href={href} onClick={() => setOpen(false)}>
                  <span className="mobile-menu-icon"><Icon size={18} /></span><span>{label}</span>
                </a>
              ))}
            </>}
            <div className="account-menu-divider" />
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

function MyDetails({ needsId }) {
  const { data, error, reload } = useData('/profile/details');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const profile = draft ?? data;
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const { firstName, secondName, studentId, faculty, major } = profile;
      await api('/profile/details', 'POST', { firstName, secondName, studentId, faculty, major });
      setDraft(null);
      reload();
    } catch (failure) { setNotice(failure.message); } finally { setBusy(false); }
  }
  return <form className="profile-details stack" onSubmit={save} aria-label="My details">
    <div className="profile-details-head">
      <h3>My details</h3>
      <small className="muted">Used to fill in your bookings.</small>
    </div>
    <ErrorNote message={error || notice} />
    {profile ? <CustomerDetailsFields profile={profile} needsId={needsId} onChange={setDraft} /> : !error && <p className="muted">Loading…</p>}
    {profile && <button className="button primary" disabled={busy || !draft}>{busy ? 'Saving…' : 'Save details'}</button>}
  </form>;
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
    <div className="profile-identity"><Avatar user={user} /><h2>{user.name}</h2><p>{[roleLabels[user.role] || (user.role === 'student' ? 'MIU Student' : 'Accepted Applicant'), user.miuId && 'MIU ID ' + user.miuId].filter(Boolean).join(' · ')}</p></div>
    <ErrorNote message={error} />
    <dl className="profile-stats">
      <div><dt>Reservations</dt><dd>{tickets?.length ?? '—'}</dd></div>
      <div><dt>Upcoming</dt><dd>{upcoming ?? '—'}</dd></div>
      <div><dt>Completed</dt><dd>{completed ?? '—'}</dd></div>
    </dl>
    <MyDetails needsId />
    <nav className="account-actions" aria-label="Profile shortcuts">
      {customerLinks.map(link => <AccountLink key={link.href} {...link} />)}
    </nav>
  </div>;
}
