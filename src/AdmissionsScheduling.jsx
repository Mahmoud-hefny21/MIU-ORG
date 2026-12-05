import { useState } from 'react';
import { CalendarDays, CheckCircle2, ClipboardList, Layers, Users } from 'lucide-react';
import { membershipRoleLabels } from './admissions-components.jsx';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { date, downloadExcel } from './api.js';
import TaskBuilder, { capabilityNames } from './AdmissionsTaskBuilder.jsx';

function matches(item, scope) {
  return item.teamId === scope.teamId && item.seasonId === scope.seasonId;
}

function BatchForm({ scope, batch, members, submit, busy }) {
  const [exceptions, setExceptions] = useState(batch?.exceptions ?? []);
  return <form className="panel stack" onSubmit={event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    submit('/admissions/batches', 'POST', {
      ...scope, id: batch?.id, revision: batch?.revision ?? 0, name: values.get('name'), start: values.get('start'),
      end: values.get('end'), workStart: values.get('workStart'), workEnd: values.get('workEnd'),
      weekdays: values.getAll('weekday').map(Number), members: values.getAll('member'), exceptions,
    });
  }}>
    <label>Batch name<input name="name" defaultValue={batch?.name} maxLength={100} required /></label>
    <div className="admissions-fields">
      <label>Start date<input name="start" type="date" defaultValue={batch?.start} required /></label>
      <label>End date<input name="end" type="date" defaultValue={batch?.end} required /></label>
      <label>Start time<input name="workStart" type="time" defaultValue={batch?.workStart ?? '08:30'} required /></label>
      <label>End time<input name="workEnd" type="time" defaultValue={batch?.workEnd ?? '16:00'} required /></label>
    </div>
    <fieldset><legend>Working days</legend><div className="admissions-actions">
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, index) => <label key={label}>
        <input type="checkbox" name="weekday" value={index} defaultChecked={batch?.weekdays.includes(index) ?? index < 5} /> {label}
      </label>)}
    </div></fieldset>
    <label>Expected members<select name="member" multiple size={Math.min(8, Math.max(2, members.length))} defaultValue={batch?.members}>
      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select></label>
    {exceptions.map(({ day, memberId, include }, index) => <div className="admissions-fields" key={index}>
      <label>Exception date<input type="date" value={day} required onChange={event => {
        const value = event.target.value;
        setExceptions(items => items.map((item, cursor) => cursor === index ? { ...item, day: value } : item));
      }} /></label>
      <label>Member<select value={memberId ?? ''} onChange={event => {
        const value = event.target.value || null;
        setExceptions(items => items.map((item, cursor) => cursor === index ? { ...item, memberId: value, include: value ? item.include : false } : item));
      }}>
        <option value="">Everyone</option>
        {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select></label>
      <label>Change<select disabled={!memberId} value={String(include)} onChange={event => {
        const value = event.target.value === 'true';
        setExceptions(items => items.map((item, cursor) => cursor === index ? { ...item, include: value } : item));
      }}>
        <option value="false">Exclude / day off</option><option value="true">Add for this day</option>
      </select></label>
      <button className="button" type="button" onClick={() => setExceptions(items => items.filter((_, cursor) => cursor !== index))}>Remove exception</button>
    </div>)}
    <button className="button" type="button" onClick={() => setExceptions(items => [...items, { day: '', memberId: null, include: false }])}>Add one-day exception</button>
    <button className="button primary" disabled={busy}>Save batch</button>
    {batch && <button type="button" className="button" disabled={busy} onClick={event => {
      const values = new FormData(event.currentTarget.form);
      submit('/admissions/batches', 'POST', { ...scope, name: values.get('name'), start: values.get('start'), end: values.get('end'),
        workStart: values.get('workStart'), workEnd: values.get('workEnd'), weekdays: values.getAll('weekday').map(Number),
        members: values.getAll('member'), exceptions, revision: 0 });
    }}>Save as new batch</button>}
  </form>;
}

function Attendance({ own, data, submit, busy }) {
  const [memberId, setMemberId] = useState(own[0]?.id ?? '');
  const records = data.attendance.filter(row => row.sources.some(source => source.memberId === memberId));
  const taskNames = new Map(data.tasks.map(task => [task.id, task.name]));
  const eventNames = new Map(data.events.map(event => [event.id, event.name]));
  return <Section title="My attendance">
    <div className="panel stack">
      <label>Membership<select value={memberId} onChange={event => setMemberId(event.target.value)}>
        {own.map(member => <option key={member.id} value={member.id}>{member.seasonName} · {member.role}</option>)}
      </select></label>
      <p>{records.length} attendance days</p>
      {records.map(record => <div key={record.day}>{record.day} · {[...new Set(record.sources
        .map(source => source.eventId ? [eventNames.get(source.eventId), source.eventTask].filter(Boolean).join(' / ') : taskNames.get(source.taskId))
        .filter(Boolean))].join(', ') || 'Attendance recorded'}</div>)}
      {data.corrections.filter(request => request.memberId === memberId).map(request => <p key={request.id}>{request.day} · Correction {request.status}</p>)}
    </div>
    <form className="panel stack" onSubmit={event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      submit('/admissions/corrections/request', 'POST', { ...data, memberId, present: data.present === 'true' });
    }}>
      <h3>Request a correction</h3>
      <label>Date<input name="day" type="date" required /></label>
      <label>Change<select name="present"><option value="true">Add missing attendance</option><option value="false">Remove incorrect attendance</option></select></label>
      <label>Reason<input name="reason" maxLength={100} required /></label>
      <label>Supporting information<textarea name="supporting" maxLength={500} /></label>
      <button className="button" disabled={busy}>Submit request</button>
    </form>
  </Section>;
}

export default function AdmissionsScheduling({ data, submit, busy, oversight = false, initialDay = '', initialScope = '' }) {
  const [scopeKey, setScopeKey] = useState(initialScope);
  const [day, setDay] = useState(initialDay);
  const [batchId, setBatchId] = useState('');
  const [exportError, setExportError] = useState('');
  const [reportKey, setReportKey] = useState('');
  const scheduling = useData('/admissions/scheduling' + (day ? '?day=' + day : ''), 10000);
  const { data: work } = scheduling;
  const scopes = data.managedScopes ?? data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
  const workDate = day || work?.day;
  const currentSeasons = new Set(data.seasons.filter(season => season.start <= workDate && season.end >= workDate).map(season => season.id));
  const scope = scopes.find(item => item.teamId + ':' + item.seasonId === scopeKey) ??
    scopes.find(item => currentSeasons.has(item.seasonId)) ?? scopes[0];
  const reportScopes = data.reportScopes ?? scopes;
  const reportScope = reportScopes.find(item => item.teamId + ':' + item.seasonId === reportKey) ?? scope;
  const save = async (path, method, input, options) => {
    const result = await submit(path, method, input, options);
    if (result || path === '/admissions/schedules') scheduling.reload();
    return result;
  };
  if (!work && scheduling.error) return <div className="stack"><ErrorNote message={scheduling.error} />
    <div className="admissions-actions"><button type="button" className="button secondary" onClick={scheduling.reload}>Retry schedule</button></div>
  </div>;
  if (!work) return <LoadingScreen compact />;
  const tasks = scope ? work.tasks.filter(item => matches(item, scope)) : [];
  const capabilities = work.capabilities.filter(capability => !['room:Room 007', 'room:Room OOB'].includes(capability));
  const members = scope ? data.memberships.filter(item => item.active && matches(item, scope)) : [];
  const memberNames = new Map([...data.memberships, ...(data.directory ?? [])].map(member => [member.id, member.name]));
  const taskNames = new Map(work.tasks.map(task => [task.id, task.name]));
  const schedule = scope && work.schedules.find(item => matches(item, scope));
  const expected = scope && work.expected.find(item => matches(item, scope))?.memberIds;
  const batches = scope ? work.batches.filter(item => matches(item, scope)) : [];
  const batch = batches.find(item => item.id === batchId);
  const setup = <div className="admissions-fields">
    <details className="dashboard-date-control">
      <summary>Work date · {date(work.day)}</summary>
      <label>Change work date<input type="date" value={day || work.day} disabled={busy} onChange={event => setDay(event.target.value)} /></label>
      {day && <button className="text-button" type="button" onClick={() => setDay('')}>Back to today</button>}
    </details>
    {scope && scopes.length > 1 && <label>Team and season<select value={scope.teamId + ':' + scope.seasonId} disabled={busy} onChange={event => {
      setScopeKey(event.target.value); setBatchId('');
    }}>
      {scopes.map(item => <option key={item.teamId + ':' + item.seasonId} value={item.teamId + ':' + item.seasonId}>
        {data.teams.find(team => team.id === item.teamId)?.name} / {data.seasons.find(season => season.id === item.seasonId)?.name}
      </option>)}
    </select></label>}
  </div>;
  const published = work.schedules.filter(item => item.published);
  const publishedTasks = published.map(item => <div className="panel admissions-published-list" key={item.id}>
    {item.published.length === 0 && <p className="muted">No assignments.</p>}
    {item.published.map(assignment => <div className="admissions-published-item" key={assignment.memberId}>
      <strong>{memberNames.get(assignment.memberId) ?? 'Former member'}</strong>
      <span className="pill">{taskNames.get(assignment.taskId)}</span>
    </div>)}
  </div>);
  const attendance = work.own.length > 0 && <Attendance own={work.own} data={work} submit={save} busy={busy} />;
  return <>
    {scheduling.error && <div className="stack admissions-connection"><ErrorNote message={scheduling.error} />
      <div className="admissions-actions"><button type="button" className="button secondary" onClick={scheduling.reload}>Retry schedule</button></div>
    </div>}
    {scope ? <>
      <dl className="leader-kpi-grid" aria-label="Schedule summary">
        <div className="panel leader-kpi-card is-blush">
          <span className="leader-kpi-icon" aria-hidden="true"><Users size={20} /></span>
          <div><dd>{members.length}</dd><dt>Active Members</dt></div>
        </div>
        <div className="panel leader-kpi-card is-ok">
          <span className="leader-kpi-icon" aria-hidden="true"><CheckCircle2 size={20} /></span>
          <div><dd>{(schedule?.draft ?? []).length}</dd><dt>Assigned Today</dt></div>
        </div>
        <div className="panel leader-kpi-card">
          <span className="leader-kpi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
          <div><dd>{tasks.length}</dd><dt>Task Types</dt></div>
        </div>
        <div className="panel leader-kpi-card">
          <span className="leader-kpi-icon" aria-hidden="true"><Layers size={20} /></span>
          <div><dd>{batches.length}</dd><dt>Shift Batches</dt></div>
        </div>
      </dl>
      <TaskBuilder key={[scope.teamId, scope.seasonId, work.day].join(':')} scope={scope} setup={setup} canPublish={work.day <= work.today}
        day={work.day} members={members} tasks={tasks} schedule={schedule} expected={expected ?? []} submit={save} busy={busy} />
      {published.length > 0 && <details className="panel stack">
        <summary>Published tasks ({published.reduce((sum, s) => sum + s.published.length, 0)})</summary>
        {publishedTasks}
      </details>}
      <div className="admissions-grid-2">
        <details className="panel stack">
          <summary>Shift batches ({batches.length})</summary>
          <label>Batch<select value={batchId} onChange={event => setBatchId(event.target.value)}>
            <option value="">New batch</option>
            {batches.map(item => <option key={item.id} value={item.id}>{item.name} · {item.start} to {item.end}</option>)}
          </select></label>
          <BatchForm key={(batch?.id ?? scope.teamId + scope.seasonId) + ':' + (batch?.revision ?? 0)}
            scope={scope} batch={batch} members={members} submit={save} busy={busy} />
        </details>
        <details className="panel stack">
          <summary>Task definitions ({tasks.length})</summary>
          <form className="panel stack" onSubmit={event => {
            event.preventDefault();
            save('/admissions/tasks', 'POST', { ...scope, ...Object.fromEntries(new FormData(event.currentTarget)) });
          }}>
            <label>Task name<input name="name" placeholder="e.g. Outside Gate Check-In" required maxLength={100} /></label>
            <label>Operational tool<select name="capability"><option value="">None</option>
              {capabilities.map(key => <option key={key} value={key}>{capabilityNames[key] ?? key.slice(5)}</option>)}
            </select></label>
            <button className="button primary" disabled={busy}>Add task</button>
          </form>
        </details>
      </div>
      {attendance && <details className="panel stack"><summary>My attendance</summary>{attendance}</details>}
      <details className="panel stack">
        <summary>Attendance, coverage &amp; export</summary>
        {!oversight && <div className="admissions-actions">
          <button className="button primary" disabled={busy} onClick={() => save('/admissions/attendance/self', 'POST', scope)}>
            <CalendarDays size={16} aria-hidden="true" /> Mark my attendance today
          </button>
        </div>}
        {work.corrections.filter(item => matches(item, scope) && item.status === 'pending').map(item => <div className="panel stack" key={item.id}>
          <strong>{memberNames.get(item.memberId)} · {item.day}</strong><span>{item.reason}</span>
          {item.supporting && <p className="muted">{item.supporting}</p>}
          <div className="admissions-actions">{['approved', 'rejected'].map(status => <button className={status === 'approved' ? 'button primary' : 'button secondary'} disabled={busy} key={status}
            onClick={() => save('/admissions/corrections/review', 'POST', { id: item.id, status })}>{status === 'approved' ? 'Approve' : 'Reject'}</button>)}</div>
        </div>)}
        <div className="admissions-grid-2">
          {members.length > 0 && <form className="panel stack" onSubmit={event => {
            event.preventDefault();
            const input = Object.fromEntries(new FormData(event.currentTarget));
            save('/admissions/coverage', 'POST', { ...scope, ...input, active: input.active === 'true' });
          }}>
            <h3>Temporary coverage today</h3>
            <label>Member<select name="memberId">{members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <label>Tool<select name="capability">{capabilities.map(key => <option key={key} value={key}>{capabilityNames[key] ?? key.slice(5)}</option>)}</select></label>
            <label>Access<select name="active"><option value="true">Grant</option><option value="false">Revoke coverage</option></select></label>
            <button className="button primary" disabled={busy}>Save coverage</button>
          </form>}
          {reportScope && <form className="panel stack" onSubmit={async event => {
            event.preventDefault();
            setExportError('');
            const query = new URLSearchParams({ ...reportScope, ...Object.fromEntries(new FormData(event.currentTarget)) });
            try { await downloadExcel('/admissions/attendance.xlsx?' + query); }
            catch (error) { setExportError(error.message); }
          }}>
            <h3>Export attendance</h3>
            <label>Roster for report<select value={reportScope.teamId + ':' + reportScope.seasonId} onChange={event => setReportKey(event.target.value)}>
              {reportScopes.map(item => <option key={item.teamId + ':' + item.seasonId} value={item.teamId + ':' + item.seasonId}>
                {data.teams.find(team => team.id === item.teamId)?.name} / {data.seasons.find(season => season.id === item.seasonId)?.name}
              </option>)}
            </select></label>
            <div className="admissions-fields">
              <label>From<input name="from" type="date" /></label>
              <label>To<input name="to" type="date" /></label>
              <label>Batch<select name="batch"><option value="">All</option>{work.batches.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Member<select name="member"><option value="">All</option>{data.memberships.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Role<select name="role"><option value="">All</option>{Object.entries(membershipRoleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></label>
              <label>Task<select name="task"><option value="">All</option>{work.tasks.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Event<select name="event"><option value="">All</option>{work.events.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            </div>
            <ErrorNote message={exportError} />
            <div className="admissions-actions"><button className="button primary">Download Excel</button></div>
          </form>}
        </div>
      </details>
    </> : oversight ? <p className="panel muted">Create a team under Teams &amp; membership to start assigning tasks.</p> : <>
      <Section title="Published tasks">
        <div className="panel">{setup}</div>
        {work.expected.some(item => item.memberIds.length) && <p>You are expected to work on this date.</p>}
        {published.length ? publishedTasks : <p className="panel muted">No tasks have been published for this date.</p>}
      </Section>
      {attendance}
    </>}
  </>;
}
