import { useState } from 'react';
import { CalendarX2, ChevronRight, Download, UserCheck, UserX, Users } from 'lucide-react';
import { date, downloadExcel } from './api.js';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { formatMiuId } from './miu-id.js';

const filters = [['all', 'Everyone'], ['working', 'Worked'], ['idle', 'Did not work']];

const tasksLabel = tasks => tasks.map(task => task.name + ' · ' + task.days + (task.days === 1 ? ' day' : ' days')).join(', ');

// A member's summary by task: days given, came and missed, and the work done on each task.
function MemberHistory({ member }) {
  if (!member.byTask.length) return <p className="muted">Nothing recorded in this date range.</p>;
  return <table className="activity-history">
    <thead><tr><th>Task</th><th>Days given</th><th>Came</th><th>Missed</th><th>Check-ins</th><th>Walk-ins</th><th>Files ready</th></tr></thead>
    <tbody>{member.byTask.map(row => <tr key={row.task}>
      <td><strong>{row.task}</strong></td>
      <td>{row.assigned || '—'}</td>
      <td>{row.came ? <span className="pill live-pill">{row.came} {row.came === 1 ? 'day' : 'days'}</span> : '—'}</td>
      <td>{row.missed ? <span className="pill is-warn">{row.missed} {row.missed === 1 ? 'day' : 'days'}</span> : '—'}</td>
      <td className="is-key">{row.checkIns || '—'}</td>
      <td>{row.walkIns || '—'}</td>
      <td>{row.filesReady || '—'}</td>
    </tr>)}</tbody>
  </table>;
}

// One row per member: did they work, how many visitors they checked in, and their days on each task.
// Opening a row shows the member's day-by-day history.
function MemberTable({ members }) {
  const [open, setOpen] = useState(null);
  return <div className="panel activity-table-wrap">
    <table className="activity-table">
      <thead><tr>
        <th>Member</th><th>Worked?</th><th>Days here</th><th>Missed</th>
        <th className="is-key">Check-ins</th><th>Walk-ins</th><th>Files ready</th><th>Tasks (days came)</th><th>Last here</th>
      </tr></thead>
      {members.map(member => {
        const expanded = open === member.id;
        return <tbody key={member.id} className={member.worked ? undefined : 'is-idle'}>
          <tr className="activity-row" onClick={() => setOpen(expanded ? null : member.id)}>
            <td>
              <button type="button" className="activity-name" aria-expanded={expanded} onClick={event => { event.stopPropagation(); setOpen(expanded ? null : member.id); }}>
                <ChevronRight size={15} aria-hidden="true" /> <strong>{member.name}</strong>
              </button>
              <small className="muted">{[member.team, formatMiuId(member.studentId)].filter(Boolean).join(' · ')}</small>
            </td>
            <td>{member.worked ? <span className="pill live-pill">Worked</span> : <span className="pill is-warn">Did not work</span>}</td>
            <td>{member.present} of {member.assigned}</td>
            <td>{member.missed || '—'}</td>
            <td className="is-key">{member.checkIns}</td>
            <td>{member.walkIns || '—'}</td>
            <td>{member.filesReady || '—'}</td>
            <td className="activity-tasks">{member.tasks.length ? tasksLabel(member.tasks) : '—'}</td>
            <td>{member.lastPresent ? date(member.lastPresent) : '—'}</td>
          </tr>
          {expanded && <tr className="activity-history-row"><td colSpan={9}>
            <strong>{member.name} — summary by task</strong>
            <MemberHistory member={member} />
          </td></tr>}
        </tbody>;
      })}
    </table>
  </div>;
}

// Admissions Office and Admin: who actually works, who does not, and what they did.
export default function AdmissionsActivity() {
  const [range, setRange] = useState({ from: '', to: '', teamId: '' });
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [exportError, setExportError] = useState('');
  const params = new URLSearchParams(Object.entries(range).filter(([, value]) => value)).toString();
  const { data, error } = useData('/admissions/activity' + (params ? '?' + params : ''), 30000);
  const change = field => event => setRange(current => ({ ...current, [field]: event.target.value }));
  const search = query.trim().toLowerCase();
  const members = (data?.members ?? []).filter(member =>
    (filter === 'all' || (filter === 'idle' ? !member.worked : member.worked)) &&
    (!search || [member.name, member.email, member.studentId, formatMiuId(member.studentId)].some(value => (value ?? '').toLowerCase().includes(search))));

  async function exportReport() {
    setExportError('');
    try { await downloadExcel('/admissions/activity.xlsx' + (params ? '?' + params : '')); }
    catch (error) { setExportError(error.message); }
  }

  return <>
    {data && <dl className="leader-kpi-grid" aria-label="Member activity summary">
      {[[Users, data.totals.members, 'Members', 'is-blush'], [UserCheck, data.totals.working, 'Working', 'is-ok'],
        [UserX, data.totals.notWorking, 'Not working', ''], [CalendarX2, data.totals.missed, 'Missed days', '']].map(([Icon, value, label, tone]) =>
        <div className={'panel leader-kpi-card ' + tone} key={label}>
          <span className="leader-kpi-icon" aria-hidden="true"><Icon size={20} /></span>
          <div><dd>{value}</dd><dt>{label}</dt></div>
        </div>)}
    </dl>}
    <div className="panel admissions-toolbar">
      <div className="admissions-toolbar-left">
        <label>From<input type="date" value={range.from || data?.from || ''} onChange={change('from')} /></label>
        <label>To<input type="date" value={range.to || data?.to || ''} onChange={change('to')} /></label>
        {(data?.teams.length ?? 0) > 1 && <label>Team<select value={range.teamId} onChange={change('teamId')}>
          <option value="">All teams</option>
          {data.teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select></label>}
      </div>
      {data?.members.length > 0 && <div className="admissions-actions">
        <button type="button" className="button primary" onClick={exportReport}><Download size={16} /> Export Excel</button>
      </div>}
    </div>
    <ErrorNote message={error || exportError} />
    {!data && !error && <LoadingScreen compact label="Loading member activity" />}
    {data && <Section title="Members">
      <div className="panel stack">
        <div className="ticket-tabs admissions-tabs" aria-label="Show members">
          {filters.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        <label>Search by name, email or student ID<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter members…" /></label>
        <p className="muted">Days here counts days a member tapped “I'm here” or a leader marked them, out of their task days. Check-ins counts visitors they checked in. Open a member to see their summary by task.</p>
      </div>
      {members.length ? <MemberTable members={members} />
        : <p className="panel muted">{data.members.length ? 'No members match this filter.' : 'No members in this date range.'}</p>}
    </Section>}
  </>;
}
