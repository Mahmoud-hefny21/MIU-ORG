import { useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Clock3, Download, MapPin, Radio, ScanLine, Users } from 'lucide-react';
import { downloadExcel } from './api.js';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';

function Counts({ items }) {
  return <dl className="admissions-dashboard-counts">
    {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function PersonalDay({ personal, action, day }) {
  const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(day + 'T00:00:00Z'));
  const taskCount = personal?.tasks?.length ?? 0;
  return <>
    <dl className="leader-kpi-grid" aria-label="My daily summary">
      <div className="panel leader-kpi-card is-blush">
        <span className="leader-kpi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
        <div><dd>{taskCount}</dd><dt>Assigned Tasks</dt></div>
      </div>
      <div className={personal?.recorded ? 'panel leader-kpi-card is-ok' : 'panel leader-kpi-card'}>
        <span className="leader-kpi-icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
        <div><dd>{personal?.recorded ? 'Yes' : 'No'}</dd><dt>Attendance Recorded</dt></div>
      </div>
      <div className="panel leader-kpi-card">
        <span className="leader-kpi-icon" aria-hidden="true"><Clock3 size={20} /></span>
        <div><dd>{personal?.expected ? 'On Shift' : 'Off'}</dd><dt>Schedule Status</dt></div>
      </div>
    </dl>
    <section className="panel leader-tasks-card" aria-label="My work today">
      <div className="leader-tasks-head">
        <h2><ClipboardList size={20} aria-hidden="true" /> My Work Today</h2>
        <span className="leader-date-pill"><CalendarDays size={15} aria-hidden="true" /> {shortDate}</span>
      </div>
      {taskCount > 0 ? (
        <div className="leader-task-list">
          {personal.tasks.map(task => (
            <div className="leader-task-row" key={task.id}>
              <span className="leader-task-main">
                <span className="leader-task-icon" aria-hidden="true"><ClipboardList size={16} /></span>
                <strong>{task.name}</strong>
              </span>
              <span className="leader-task-meta"><MapPin size={14} aria-hidden="true" /> {task.team}</span>
              <span className="leader-status is-active">Assigned</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">{personal?.expected ? 'You are scheduled today. Your task will appear once published by your Team Leader.' : 'No task assigned for this date.'}</p>
      )}
      {action && <div className="admissions-actions">{action}</div>}
    </section>
  </>;
}

function TeamActivity({ team, onAssign }) {
  return <article className="panel stack">
    <div className="admissions-card-head"><h3>{team.team}</h3><span className="pill">{team.season}</span></div>
    <Counts items={[[ 'Expected', team.expected ], [ 'Assigned', team.assigned ], [ 'Attendance', team.recorded ]]} />
    {onAssign && <div className="admissions-actions">
      <button className="button secondary" type="button" onClick={onAssign} aria-label={'Assign tasks for ' + team.team + ', ' + team.season}>Assign tasks</button>
    </div>}
    {(team.pendingCorrections > 0 || team.openFiles > 0) && <p className="muted">
      {team.pendingCorrections} pending corrections · {team.openFiles} open file requests
    </p>}
    <details className="admissions-dashboard-details">
      <summary>Team details</summary>
      <dl className="admissions-dashboard-breakdown">
        <dt>Pending corrections</dt><dd>{team.pendingCorrections}</dd>
        <dt>Open file requests</dt><dd>{team.openFiles}</dd>
        <dt>Membership changes</dt><dd>{team.membershipChanges}</dd>
      </dl>
      {team.batches.length > 0 && <p><strong>Batches:</strong> {team.batches.join(', ')}</p>}
      {team.leaders.length > 0 && <p><strong>Leaders:</strong> {team.leaders.join(', ')}</p>}
      {team.tasks.length > 0 && <p><strong>Tasks:</strong> {team.tasks.map(task => task.name + ' (' + task.count + ')').join(', ')}</p>}
      {team.events.length > 0 && <p><strong>Events:</strong> {team.events.join(', ')}</p>}
    </details>
  </article>;
}

function RoomActivity({ room }) {
  return <article className="panel stack">
    <div className="admissions-card-head">
      <h3>{room.room}</h3>
      {room.staff !== null && <span className="muted">{room.staff} on duty</span>}
    </div>
    <Counts items={[[ 'Waiting', room.waiting ], [ 'Serving', room.serving ], [ 'Completed', room.completed ]]} />
    <p className="muted">{room.ready} prepared{room.averageWait !== null && ' · ' + room.averageWait + ' min average wait'}
      {room.fileRequests > 0 && ' · ' + room.deliveredFiles + ' of ' + room.fileRequests + ' files delivered'}</p>
  </article>;
}

function LeaderOverview({ overview, data, day, changeDate, onNavigate }) {
  const teams = data.teams ?? [];
  const publishedTasks = teams.flatMap(team =>
    (team.tasks ?? []).map(task => ({
      key: `${team.teamId}:${team.seasonId}:${task.name}`,
      name: task.name,
      team: team.team,
      season: team.season,
      scope: `${team.teamId}:${team.seasonId}`,
      count: task.count,
    })),
  );
  const totalTasks = publishedTasks.length;
  const activeMembers = (overview.memberships ?? []).filter(m => m.active).length;
  const totalExpected = teams.reduce((sum, team) => sum + (team.expected || 0), 0);
  const totalCheckedIn = teams.reduce((sum, team) => sum + (team.recorded || 0), 0);
  const totalAbsent = Math.max(0, totalExpected - totalCheckedIn);
  const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(data.day + 'T00:00:00Z'));

  return <>
    <dl className="leader-kpi-grid" aria-label="Team summary">
      <div className="panel leader-kpi-card is-blush">
        <span className="leader-kpi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
        <div><dd>{totalTasks}</dd><dt>Today’s Tasks</dt></div>
      </div>
      <div className="panel leader-kpi-card">
        <span className="leader-kpi-icon" aria-hidden="true"><Users size={20} /></span>
        <div><dd>{activeMembers}</dd><dt>Team Members</dt></div>
      </div>
      <div className="panel leader-kpi-card is-ok">
        <span className="leader-kpi-icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
        <div><dd>{totalCheckedIn}</dd><dt>Checked In</dt></div>
      </div>
      <div className="panel leader-kpi-card">
        <span className="leader-kpi-icon" aria-hidden="true"><Clock3 size={20} /></span>
        <div><dd>{totalAbsent}</dd><dt>Absent</dt></div>
      </div>
    </dl>

    <section className="panel leader-tasks-card" aria-label="Today’s Tasks">
      <div className="leader-tasks-head">
        <h2><ClipboardList size={20} aria-hidden="true" /> Today’s Tasks</h2>
        <div className="leader-tasks-controls">
          <label className="leader-date-pill" aria-label="Select date">
            <CalendarDays size={15} aria-hidden="true" />
            <span>{shortDate}</span>
            <input type="date" value={day || data.day} onChange={event => changeDate(event.target.value)} />
          </label>
          {day && <button type="button" className="text-button" onClick={() => changeDate('')}>Today</button>}
        </div>
      </div>

      {publishedTasks.length > 0 ? (
        <div className="leader-task-list">
          {publishedTasks.map(task => (
            <button
              key={task.key}
              type="button"
              className="leader-task-row"
              onClick={() => onNavigate('schedule', { day: data.day, scope: task.scope })}
            >
              <span className="leader-task-main">
                <span className="leader-task-icon" aria-hidden="true"><ClipboardList size={16} /></span>
                <strong>{task.name}</strong>
              </span>
              <span className="leader-task-meta"><MapPin size={14} aria-hidden="true" /> {task.team}</span>
              <span className="leader-task-meta"><Users size={14} aria-hidden="true" /> {task.count} {task.count === 1 ? 'Usher' : 'Ushers'}</span>
              <span className={task.count > 0 ? 'leader-status is-active' : 'leader-status is-pending'}>
                {task.count > 0 ? 'In Progress' : 'Pending'}
              </span>
              <ChevronRight size={16} className="leader-task-arrow" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div className="leader-tasks-empty">
          <p className="muted">No tasks published for {shortDate} yet.</p>
          <button type="button" className="button primary" onClick={() => onNavigate('schedule', { day: data.day })}>
            <ClipboardList size={16} aria-hidden="true" /> Assign today’s tasks
          </button>
        </div>
      )}
    </section>
  </>;
}

export default function AdmissionsDashboard({ overview, onNavigate, isOffice = false, reportsOnly = false }) {
  const [day, setDay] = useState('');
  const [exportError, setExportError] = useState('');
  const endpoint = day ? '?day=' + day : '';
  const { data, error } = useData('/admissions/dashboard' + endpoint, 10000);
  const canManage = isOffice || overview.managedScopes?.length > 0;
  const canOperate = isOffice || overview.operations;
  const activeRooms = data?.rooms.filter(room => room.waiting || room.serving || room.completed || room.ready || room.staff || room.fileRequests) ?? [];
  const quietRooms = data?.rooms.filter(room => !activeRooms.includes(room)) ?? [];
  const changeDate = value => { setDay(value); setExportError(''); };

  async function exportReport() {
    setExportError('');
    try { await downloadExcel('/admissions/dashboard.xlsx' + endpoint); }
    catch (error) { setExportError(error.message); }
  }

  if (reportsOnly) return <>
    <ErrorNote message={error || exportError} />
    {!data && !error && <LoadingScreen compact label="Loading report" />}
      <div className="panel stack">
        <label>Report date<input type="date" value={day || data?.day || ''} onChange={event => changeDate(event.target.value)} /></label>
        {day && <button type="button" className="text-button" onClick={() => changeDate('')}>Today</button>}
        {data && (data.teams.length > 0 || data.rooms.length > 0) &&
          <button type="button" className="button secondary" onClick={exportReport}><Download size={16} /> Export Excel</button>}
      </div>
      {data && data.rooms.length > 0 && <details className="panel stack">
        <summary>Room activity</summary>
        {activeRooms.length > 0 ? <div className="admissions-cards">{activeRooms.map(room => <RoomActivity key={room.room} room={room} />)}</div>
          : <p className="panel muted">No room activity for this date.</p>}
        {quietRooms.length > 0 && <details className="panel stack">
          <summary>Rooms with no activity ({quietRooms.length})</summary>
          <div className="admissions-cards">{quietRooms.map(room => <RoomActivity key={room.room} room={room} />)}</div>
        </details>}
      </details>}
  </>;

  const officeTeamsCount = overview.teams?.length ?? 0;
  const officeMembersCount = (overview.memberships ?? []).filter(m => m.active).length;
  const officeCheckedIn = (data?.teams ?? []).reduce((sum, t) => sum + (t.recorded || 0), 0);

  return <>
    {canManage && isOffice && <>
      <dl className="leader-kpi-grid" aria-label="Admissions Office summary">
        <div className="panel leader-kpi-card is-blush">
          <span className="leader-kpi-icon" aria-hidden="true"><Users size={20} /></span>
          <div><dd>{officeTeamsCount}</dd><dt>Teams</dt></div>
        </div>
        <div className="panel leader-kpi-card">
          <span className="leader-kpi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
          <div><dd>{officeMembersCount}</dd><dt>Active Members</dt></div>
        </div>
        <div className="panel leader-kpi-card is-ok">
          <span className="leader-kpi-icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
          <div><dd>{officeCheckedIn}</dd><dt>Checked In Today</dt></div>
        </div>
        <div className="panel leader-kpi-card">
          <span className="leader-kpi-icon" aria-hidden="true"><Radio size={20} /></span>
          <div><dd>{activeRooms.length}</dd><dt>Active Rooms</dt></div>
        </div>
      </dl>
      <div className="panel admissions-toolbar dashboard-priorities">
        <div className="admissions-actions">
          {overview.teams.length > 0 && overview.seasons.length > 0
            ? <button type="button" className="button primary" onClick={() => onNavigate('schedule', { day })}><ClipboardList size={16} /> Assign tasks</button>
            : <button type="button" className="button primary" onClick={() => onNavigate('members')}>Set up teams</button>}
          <button type="button" className="button secondary" onClick={() => onNavigate('operations', { tool: 'queues' })}>Open operations</button>
          {data && (data.teams.length > 0 || data.rooms.length > 0) &&
            <button type="button" className="button secondary" onClick={exportReport}><Download size={16} /> Export Excel</button>}
        </div>
        <div className="admissions-toolbar-left">
          <label className="dashboard-day">Report date
            <input type="date" value={day || data?.day || ''} onChange={event => changeDate(event.target.value)} />
          </label>
          {day && <button type="button" className="text-button" onClick={() => changeDate('')}>Today</button>}
        </div>
      </div>
    </>}
    <ErrorNote message={error || exportError} />
    {!data && !error && <LoadingScreen compact label="Loading overview" />}
    {data && (canManage && !isOffice ? (
      <LeaderOverview
        overview={overview}
        data={data}
        day={day}
        changeDate={changeDate}
        onNavigate={onNavigate}
      />
    ) : canManage ? <>
      <Section title="Team activity">
        {data.teams.length ? <div className="admissions-cards">
          {data.teams.map(team => <TeamActivity key={team.teamId + ':' + team.seasonId} team={team}
            onAssign={isOffice || overview.managedScopes?.some(scope => scope.teamId === team.teamId && scope.seasonId === team.seasonId)
              ? () => onNavigate('schedule', { day: data.day, scope: team.teamId + ':' + team.seasonId })
              : undefined} />)}
        </div> : <div className="panel stack">
          <p className="muted">{isOffice && !overview.teams.length ? 'Create a team to start planning work.' : 'No team activity for this date.'}</p>
        </div>}
      </Section>
    </> : <PersonalDay personal={data.personal} day={data.day} action={canOperate && !day &&
      <button type="button" className="button primary" onClick={() => onNavigate('operations', { tool: overview.primaryOperation })}>
        <ScanLine size={16} /> {overview.primaryOperation === 'check-in' ? 'Check in a visitor' :
          overview.primaryOperation === 'walk-in' ? 'Register walk-in' : 'Open room handoffs'}
      </button>} />)}
    {!canManage && <details className="panel stack">
      <summary>View another date</summary>
      <label>Work date<input type="date" value={day} onChange={event => changeDate(event.target.value)} /></label>
      {day && <button type="button" className="text-button" onClick={() => changeDate('')}>Back to today</button>}
    </details>}
  </>;
}
