import { useState } from 'react';
import { CheckCircle2, ClipboardList, Download, Radio, Users } from 'lucide-react';
import { downloadExcel } from './api.js';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';

function Counts({ items }) {
  return <dl className="admissions-dashboard-counts">
    {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function TeamActivity({ team, onAssign }) {
  return <article className="panel admissions-card">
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
  return <article className="panel admissions-card">
    <div className="admissions-card-head">
      <h3>{room.room}</h3>
      {room.staff !== null && <span className="muted">{room.staff} on duty</span>}
    </div>
    <Counts items={[[ 'Waiting', room.waiting ], [ 'Serving', room.serving ], [ 'Completed', room.completed ]]} />
    <p className="muted">{room.ready} prepared{room.averageWait !== null && ' · ' + room.averageWait + ' min average wait'}
      {room.fileRequests > 0 && ' · ' + room.deliveredFiles + ' of ' + room.fileRequests + ' files delivered'}</p>
  </article>;
}

// Admissions Office overview and reports. Team leaders and members work from the schedule page instead.
export default function AdmissionsDashboard({ overview, onNavigate, reportsOnly = false }) {
  const [day, setDay] = useState('');
  const [exportError, setExportError] = useState('');
  const endpoint = day ? '?day=' + day : '';
  const { data, error } = useData('/admissions/dashboard' + endpoint, 10000);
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
      <div className="panel admissions-toolbar">
        <div className="admissions-toolbar-left">
          <label>Report date<input type="date" value={day || data?.day || ''} onChange={event => changeDate(event.target.value)} /></label>
          {day && <button type="button" className="text-button" onClick={() => changeDate('')}>Today</button>}
        </div>
        {data && (data.teams.length > 0 || data.rooms.length > 0) &&
          <div className="admissions-actions">
            <button type="button" className="button primary" onClick={exportReport}><Download size={16} /> Export Excel</button>
          </div>}
      </div>
      {data && data.rooms.length > 0 && <details className="panel stack" open>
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
    <>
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
          <div><dd>{officeCheckedIn}</dd><dt>{day ? 'Attendance Recorded' : 'Attendance Today'}</dt></div>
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
    </>
    <ErrorNote message={error || exportError} />
    {!data && !error && <LoadingScreen compact label="Loading overview" />}
    {data && <Section title="Team activity">
      {data.teams.length ? <div className="admissions-cards">
        {data.teams.map(team => <TeamActivity key={team.teamId + ':' + team.seasonId} team={team}
          onAssign={() => onNavigate('schedule', { day: data.day, scope: team.teamId + ':' + team.seasonId })} />)}
      </div> : <p className="panel muted">{overview.teams.length ? 'No team activity for this date.' : 'Create a team to start planning work.'}</p>}
    </Section>}
  </>;
}
