import { useEffect, useState } from 'react';
import { Star, Users } from 'lucide-react';
import { api, date } from './api.js';
import { DashboardHeading, ErrorNote, LoadingScreen, MobileOverflowMenu, Section, useData } from './components.jsx';
import './admissions.css';
import { FacultySelect } from './CustomerDetails.jsx';
import { formatMiuId, miuIdExample, miuIdFromLogin, normalizeMiuId } from './miu-id.js';
import { membershipRoleLabels } from './role-labels.js';

export { membershipRoleLabels };
const roleLabels = membershipRoleLabels;
const ordinaryRoles = ['junior', 'senior', 'senior_star'];
// The ★ is earned on renewal and kept by the server for a senior, so it is never picked by hand.
const pickableRoles = oversight => Object.entries(roleLabels)
  .filter(([key]) => key !== 'senior_star' && (oversight || ordinaryRoles.includes(key)));

export function MembershipRoleBadge({ role, starCount }) {
  const stars = Math.max(1, starCount ?? 1);
  return <span className="pill">{role === 'senior_star' ? <>
    Senior Usher <span className="admissions-senior-stars" role="img" aria-label={stars + ' senior stars'}>
      {Array.from({ length: Math.min(stars, 5) }, (_, index) => <Star key={index} size={13} fill="currentColor" aria-hidden="true" />)}
      {stars > 5 && <span>+{stars - 5}</span>}
    </span>
  </> : roleLabels[role] ?? role}</span>;
}

const admissionsPrimary = new Set(['home', 'schedule', 'operations']);

// Keeps the open admissions page in ?view= so refresh, links and Back work.
export function useAdmissionsView(pages) {
  const read = () => {
    const view = new URLSearchParams(window.location.search).get('view');
    return { view: pages.some(([id]) => id === view) ? view : 'home' };
  };
  const [selection, setSelection] = useState(read);
  useEffect(() => {
    const onPop = () => setSelection(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
  const navigate = (view, options) => {
    const url = new URL(window.location.href);
    if (view === 'home') url.searchParams.delete('view'); else url.searchParams.set('view', view);
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
    setSelection({ ...options, view });
    window.scrollTo({ top: 0 });
  };
  return [selection, navigate];
}

export function AdmissionsNavigation({ pages, view, select, extraLink = null, team = false, inMenu = [], menuLinks = [] }) {
  // The team workspace has at most four pages, so they stay in the bottom bar unless listed in inMenu.
  const primary = team ? new Set(pages.map(([id]) => id).filter(id => !inMenu.includes(id))) : admissionsPrimary;
  const overflowItems = [
    ...pages
      .filter(([id]) => !primary.has(id))
      .map(([id, Icon, label]) => ({ id, icon: Icon, label, active: id === view, onSelect: () => select(id) })),
    ...(extraLink ? [{ id: 'extra', icon: extraLink.icon, label: extraLink.label, href: extraLink.href, active: false }] : []),
    ...menuLinks,
  ];
  return <nav className={team ? 'admissions-sidebar admissions-team-navigation' : 'admissions-sidebar'} aria-label="Admissions workspace">
    {pages.map(([id, Icon, label, shortLabel]) => <button
      className={primary.has(id) ? 'admissions-nav-item' : 'admissions-nav-item nav-mobile-overflow'}
      type="button"
      key={id}
      aria-current={id === view ? 'page' : undefined}
      onClick={() => select(id)}
    >
      <Icon size={18} aria-hidden="true" />
      <span className="admissions-nav-full">{label}</span>
      <span className="admissions-nav-short">{shortLabel || label}</span>
    </button>)}
    {extraLink && (
      <a className="admissions-nav-item nav-mobile-overflow" href={extraLink.href}>
        <extraLink.icon size={18} aria-hidden="true" />
        <span className="admissions-nav-full">{extraLink.label}</span>
        <span className="admissions-nav-short">{extraLink.shortLabel || extraLink.label}</span>
      </a>
    )}
    <MobileOverflowMenu items={overflowItems} />
  </nav>;
}

export function MembershipEditor({ data, members, oversight, submit, busy }) {
  const scopes = data.managedScopes ?? data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
  const [selected, setSelected] = useState('');
  const currentSeasons = new Set(data.seasons.filter(season => season.start <= data.day && season.end >= data.day).map(season => season.id));
  const activeScope = scopes.find(scope => scope.teamId + ':' + scope.seasonId === selected) ??
    scopes.find(scope => currentSeasons.has(scope.seasonId)) ?? scopes[0];
  const scopeQuery = activeScope ? new URLSearchParams(activeScope).toString() : '';
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useData(historyOpen && scopeQuery ? '/admissions/membership-history?' + scopeQuery : null);
  const visible = activeScope ? members.filter(member => member.teamId === activeScope.teamId && member.seasonId === activeScope.seasonId) : [];
  return <Section title="Team members">
    {activeScope ? <label>Team and season<select value={activeScope.teamId + ':' + activeScope.seasonId} onChange={event => setSelected(event.target.value)}>
      {scopes.map(scope => <option key={scope.teamId + ':' + scope.seasonId} value={scope.teamId + ':' + scope.seasonId}>
        {data.teams.find(team => team.id === scope.teamId)?.name} / {data.seasons.find(season => season.id === scope.seasonId)?.name}
      </option>)}
    </select></label> : <p className="panel muted">Create a team to start adding members.</p>}
    {visible.length > 0 && <div className="admissions-member-grid">
      {visible.map(member => <details className="panel admissions-member-details" key={member.id + ':' + member.revision}>
        <summary>
          <span className="admissions-member-summary">
            <strong>{member.name}</strong>
            <span className="muted">{member.email}</span>
          </span>
          <span className="admissions-pills">
            <MembershipRoleBadge role={member.role} starCount={member.starCount} />
            <span className={member.active ? 'pill live-pill' : 'pill'}>{member.active ? 'Active' : 'Removed'}</span>
          </span>
        </summary>
        <form className="stack" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          submit('/admissions/memberships', 'PUT', { ...member, ...Object.fromEntries(values), active: values.get('active') === 'true' });
        }}>
          <div className="admissions-fields">
            <label>Role<select name="role" defaultValue={member.role === 'senior_star' ? 'senior' : member.role}>
              {pickableRoles(oversight).map(([key, value]) =>
                <option key={key} value={key}>{value}</option>)}
            </select></label>
            <label>Status<select name="active" defaultValue={String(member.active)}>
              <option value="true">Active</option><option value="false">Removed</option>
            </select></label>
            <label>Name<input name="name" defaultValue={member.name} maxLength={120} required /></label>
            <label>Student ID<input name="studentId" defaultValue={formatMiuId(member.studentId)} placeholder={miuIdExample} inputMode="decimal" onBlur={event => { event.currentTarget.value = normalizeMiuId(event.currentTarget.value); }} maxLength={30} required /></label>
            <label>Study year<input name="studyYear" type="number" min="1" max="7" defaultValue={member.studyYear} /></label>
            <label>Faculty<FacultySelect staff defaultValue={member.faculty ?? ''} /></label>
            <label>Major<input name="major" defaultValue={member.major} maxLength={120} /></label>
            <label>Phone<input name="phone" type="tel" defaultValue={member.phone} maxLength={32} /></label>
          </div>
          <div className="admissions-actions">
            <button className="button primary" disabled={busy}>Save membership</button>
          </div>
        </form>
      </details>)}
    </div>}
    {activeScope && <form className="panel stack" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const input = Object.fromEntries(new FormData(form));
      if (await submit('/admissions/memberships', 'PUT', { ...input, ...activeScope, active: true, revision: 0 })) form.reset();
    }}>
      <h3>Add member</h3>
      <div className="admissions-fields">
        <label>Name<input name="name" placeholder="e.g. Sara Ahmed" maxLength={120} required /></label>
        <label>MIU email<input name="email" type="email" placeholder="name2406700@miuegypt.edu.eg" maxLength={190} required onBlur={event => {
          const id = event.currentTarget.form.elements.studentId;
          const fromLogin = miuIdFromLogin({ email: event.currentTarget.value });
          if (fromLogin && !id.value) id.value = fromLogin.miuId;
        }} /></label>
        <label>Student ID<input name="studentId" placeholder={miuIdExample} inputMode="decimal" onBlur={event => { event.currentTarget.value = normalizeMiuId(event.currentTarget.value); }} maxLength={30} required /></label>
        <label>Study year<input name="studyYear" type="number" min="1" max="7" /></label>
        <label>Faculty<FacultySelect staff defaultValue="" /></label>
        <label>Major<input name="major" placeholder="e.g. Software Engineering" maxLength={120} /></label>
        <label>Phone<input name="phone" type="tel" placeholder="01xxxxxxxxx" maxLength={32} /></label>
        <label>Role<select name="role">
          {pickableRoles(oversight).map(([key, value]) =>
            <option key={key} value={key}>{value}</option>)}
        </select></label>
      </div>
      <div className="admissions-actions">
        <button className="button primary" disabled={busy}>Add member</button>
      </div>
    </form>}
    {activeScope && <details className="panel stack" onToggle={event => setHistoryOpen(event.currentTarget.open)}>
      <summary>Membership history</summary>
      <ErrorNote message={history.error} />
      {history.data?.length === 0 && <p>No changes recorded.</p>}
      {history.data?.map(entry => <p key={entry.id}>{date(entry.day)} · {entry.action === 'membership.imported' ?
        'Excel import · ' + entry.after.changed + ' changes' : [
          entry.after.name,
          entry.before && ((entry.before.active ? roleLabels[entry.before.role] : 'Removed') + ' →'),
          entry.after.active ? roleLabels[entry.after.role] : 'Removed',
        ].filter(Boolean).join(' ')}</p>)}
    </details>}
  </Section>;
}

export function AdmissionsWorkspace({ title, subtitle = '', icon = Users, nav = null, compact = false, children }) {
  const { data, error, reload } = useData('/admissions', 10000);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(path, method, input, { onError } = {}) {
    setBusy(true);
    setProblem('');
    try {
      const result = await api(path, method, input);
      reload();
      return result;
    } catch (error) {
      if (onError) onError(error);
      else setProblem(error.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const renderedNav = typeof nav === 'function' ? (data ? nav(data) : null) : nav;
  const resolvedTitle = typeof title === 'function' ? (data ? title(data) : 'Admissions') : title;
  const resolvedSubtitle = typeof subtitle === 'function' ? (data ? subtitle(data) : '') : subtitle;
  const resolvedIcon = typeof icon === 'function' ? (data ? icon(data) : Users) : icon;
  return <div className={renderedNav ? 'admissions-shell' : 'workspace admissions-workspace service-detail-page'}>
    {renderedNav}
    <div className="admissions-main service-detail-page">
      <DashboardHeading title={resolvedTitle} subtitle={resolvedSubtitle} icon={resolvedIcon} compact={compact} />
      <ErrorNote message={problem} />
      {error && <div className="stack admissions-connection">
        <ErrorNote message={error} />
        <div className="admissions-actions"><button type="button" className="button secondary" onClick={reload}>Retry connection</button></div>
      </div>}
      {!data && !error && <LoadingScreen label="Loading your page…" />}
      {data && children({ data, submit, busy: busy || Boolean(error), reload })}
    </div>
  </div>;
}
