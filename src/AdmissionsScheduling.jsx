import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { membershipRoleLabels } from './admissions-components.jsx';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { date, downloadExcel } from './api.js';
import TaskBuilder, { capabilityNames } from './AdmissionsTaskBuilder.jsx';

// Legacy room capabilities duplicate room_007 / room_oob and must not be offered as separate tools.
const legacyRoomCapabilities = new Set(['room:Room 007', 'room:Room OOB']);

function matches(item, scope) {
  return item.teamId === scope.teamId && item.seasonId === scope.seasonId;
}

function shortDate(value) {
  return value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) : '';
}

function capabilityLabel(key) {
  return capabilityNames[key] ?? key.replace(/^(capability|room):/, '');
}

function BatchForm({ scope, batch, members, submit, busy, onCreated, onReload }) {
  const [exceptions, setExceptions] = useState(batch?.exceptions ?? []);
  const [selected, setSelected] = useState(() => new Set(batch?.members ?? []));
  const [baseRevision, setBaseRevision] = useState(batch?.revision ?? 0);
  const stale = Boolean(batch) && batch.revision > baseRevision;
  async function send(form, asNew) {
    const values = new FormData(form);
    const input = {
      ...scope, name: values.get('name'), start: values.get('start'), end: values.get('end'),
      workStart: values.get('workStart'), workEnd: values.get('workEnd'), weekdays: values.getAll('weekday').map(Number),
      members: [...selected], exceptions, revision: asNew ? 0 : baseRevision, ...(asNew ? {} : { id: batch?.id }),
    };
    const result = await submit('/admissions/batches', 'POST', input);
    if (!result) return;
    if (asNew || !batch) onCreated(result);
    else setBaseRevision(result.revision ?? baseRevision + 1);
  }
  return <form className="panel stack" onSubmit={event => {
    event.preventDefault();
    send(event.currentTarget, false);
  }}>
    {stale && <div className="stack">
      <ErrorNote message="Someone else changed this batch. Load the latest version before saving." />
      <button className="button secondary" type="button" onClick={onReload}>Load latest</button>
    </div>}
    <label>Batch name<input name="name" defaultValue={batch?.name} maxLength={100} required /></label>
    <div className="admissions-fields">
      <label>Start date<input name="start" type="date" defaultValue={batch?.start} required /></label>
      <label>End date<input name="end" type="date" defaultValue={batch?.end} required /></label>
      <label>Start time<input name="workStart" type="time" defaultValue={batch?.workStart ?? '08:30'} required /></label>
      <label>End time<input name="workEnd" type="time" defaultValue={batch?.workEnd ?? '16:00'} required /></label>
    </div>
    <fieldset><legend>Working days</legend><div className="admissions-weekday-grid">
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, index) => <label className="admissions-weekday-chip" key={label}>
        <input type="checkbox" name="weekday" value={index} defaultChecked={batch?.weekdays.includes(index) ?? index < 5} /> {label}
      </label>)}
    </div></fieldset>
    <fieldset><legend>Expected members ({selected.size} of {members.length})</legend>
      {members.length === 0 ? <p className="muted">Add team members first.</p> : <>
        <div className="admissions-actions">
          <button className="text-button" type="button" onClick={() => setSelected(new Set(members.map(member => member.id)))}>Select all</button>
          <button className="text-button" type="button" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
        <div className="admissions-actions">
          {members.map(member => <label className="admissions-checkbox" key={member.id}>
            <input type="checkbox" checked={selected.has(member.id)} onChange={event => {
              const checked = event.target.checked;
              setSelected(current => {
                const next = new Set(current);
                if (checked) next.add(member.id); else next.delete(member.id);
                return next;
              });
            }} /> {member.name}
          </label>)}
        </div>
      </>}
    </fieldset>
    {exceptions.map(({ day, memberId, include }, index) => <div className="admissions-fields admissions-exception-row" key={index}>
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
      <button className="button secondary" type="button" onClick={() => setExceptions(items => items.filter((_, cursor) => cursor !== index))}>Remove</button>
    </div>)}
    <div className="admissions-actions">
      <button className="button secondary" type="button" onClick={() => setExceptions(items => [...items, { day: '', memberId: null, include: false }])}>+ One-day exception</button>
      <button className="button primary" disabled={busy || stale}>{batch ? 'Save changes' : 'Create batch'}</button>
      {batch && <button type="button" className="button secondary" disabled={busy} onClick={event => {
        const form = event.currentTarget.form;
        if (form.reportValidity()) send(form, true);
      }}>Save as new batch</button>}
    </div>
  </form>;
}

function Attendance({ own, data, submit, busy }) {
  const [memberId, setMemberId] = useState(own[0]?.id ?? '');
  const records = data.attendance.filter(row => row.sources.some(source => source.memberId === memberId));
  const taskNames = new Map(data.tasks.map(task => [task.id, task.name]));
  const eventNames = new Map(data.events.map(event => [event.id, event.name]));
  const requests = data.corrections.filter(request => request.memberId === memberId);
  return <Section title="My attendance">
    <div className="panel stack">
      {own.length > 1 && <label>Season<select value={memberId} onChange={event => setMemberId(event.target.value)}>
        {own.map(member => <option key={member.id} value={member.id}>{member.seasonName} · {member.role}</option>)}
      </select></label>}
      <p><strong>{records.length}</strong> attendance days</p>
      {records.length > 0 && <ul className="stack admissions-plain-list">
        {records.map(record => <li className="admissions-published-item" key={record.day}>
          <strong>{shortDate(record.day)}</strong>
          <span className="pill">{[...new Set(record.sources
            .map(source => source.eventId ? [eventNames.get(source.eventId), source.eventTask].filter(Boolean).join(' / ') : taskNames.get(source.taskId))
            .filter(Boolean))].join(', ') || 'Attendance'}</span>
        </li>)}
      </ul>}
      {requests.map(request => <p className="muted" key={request.id}>Correction for {shortDate(request.day)}: {request.status}</p>)}
      <details>
        <summary>Something wrong? Request a correction</summary>
        <form className="stack" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const input = Object.fromEntries(new FormData(form));
          if (await submit('/admissions/corrections/request', 'POST', { ...input, memberId, present: input.present === 'true' })) form.reset();
        }}>
          <div className="admissions-fields">
            <label>Date<input name="day" type="date" required /></label>
            <label>Change<select name="present"><option value="true">Add missing day</option><option value="false">Remove wrong day</option></select></label>
          </div>
          <label>Reason<input name="reason" maxLength={100} required /></label>
          <label>Details (optional)<textarea name="supporting" maxLength={500} /></label>
          <button className="button" disabled={busy}>Send request</button>
        </form>
      </details>
    </div>
  </Section>;
}

const scopeKeyOf = item => item.teamId + ':' + item.seasonId;

export default function AdmissionsScheduling({ data, submit, busy, oversight = false, initialDay = '', initialScope = '', memberAction = null }) {
  const [scopeKey, setScopeKey] = useState(initialScope);
  const [day, setDay] = useState(initialDay);
  const [tab, setTab] = useState('tasks');
  const [batchId, setBatchId] = useState('');
  const [createdBatch, setCreatedBatch] = useState(null);
  const [batchFormVersion, setBatchFormVersion] = useState(0);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [reportKey, setReportKey] = useState('');
  const scheduling = useData('/admissions/scheduling' + (day ? '?day=' + day : ''), 10000);
  const { data: work } = scheduling;
  const scopes = data.managedScopes ?? data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
  const workDate = day || work?.day;
  const currentSeasons = new Set(data.seasons.filter(season => season.start <= workDate && season.end >= workDate).map(season => season.id));
  const scope = scopes.find(item => scopeKeyOf(item) === scopeKey) ?? scopes.find(item => currentSeasons.has(item.seasonId)) ?? scopes[0];
  const reportScopes = data.reportScopes ?? scopes;
  const reportScope = reportScopes.find(item => scopeKeyOf(item) === reportKey) ?? scope;
  const save = async (path, method, input, options) => {
    const result = await submit(path, method, input, options);
    if (result || path === '/admissions/schedules') scheduling.reload();
    return result;
  };
  if (!work && scheduling.error) return <div className="stack"><ErrorNote message={scheduling.error} />
    <div className="admissions-actions"><button type="button" className="button secondary" onClick={scheduling.reload}>Retry</button></div>
  </div>;
  if (!work) return <LoadingScreen compact />;

  const scopeName = item => [data.teams.find(team => team.id === item.teamId)?.name, data.seasons.find(season => season.id === item.seasonId)?.name]
    .filter(Boolean).join(' / ');
  const memberNames = new Map([...data.memberships, ...(data.directory ?? [])].map(member => [member.id, member.name]));
  const taskNames = new Map(work.tasks.map(task => [task.id, task.name]));
  const connection = scheduling.error && <div className="stack admissions-connection"><ErrorNote message={scheduling.error} />
    <div className="admissions-actions"><button type="button" className="button secondary" onClick={scheduling.reload}>Retry</button></div>
  </div>;
  const dateControl = <label>Work date<div className="admissions-date-wrap">
    <input type="date" value={day || work.day} disabled={busy} onChange={event => setDay(event.target.value)} />
    {day && day !== work.today && <button className="text-button" type="button" onClick={() => setDay('')}>Today</button>}
  </div></label>;
  const attendance = work.own.length > 0 && <Attendance own={work.own} data={work} submit={save} busy={busy} />;

  // Member view: what am I doing, who is with me, and my attendance.
  if (!scope) {
    if (oversight) return <p className="panel muted">Create a team under Teams &amp; membership to start assigning tasks.</p>;
    const ownIds = new Set(work.own.map(member => member.id));
    const published = work.schedules.filter(item => item.published);
    const mine = published.flatMap(item => item.published).filter(item => ownIds.has(item.memberId));
    const expectedToday = work.expected.some(item => item.memberIds.some(id => ownIds.has(id)));
    return <>
      {connection}
      <Section title="My task">
        <div className="panel stack">
          <div className="admissions-fields">{dateControl}</div>
          {mine.length > 0
            ? mine.map(item => <p key={item.memberId + item.taskId}>Your task on {shortDate(work.day)}: <span className="pill">{taskNames.get(item.taskId) ?? 'Task'}</span></p>)
            : <p className="muted">{expectedToday ? 'You are expected to work on this date. Your task appears once your Team Leader publishes it.' : 'No task for this date.'}</p>}
          {memberAction && !day && <div className="admissions-actions">{memberAction}</div>}
        </div>
      </Section>
      {published.length > 0 && <Section title="Team distribution">
        {published.map(item => <div className="panel stack" key={item.id}>
          {published.length > 1 && <h3>{scopeName(item)}</h3>}
          <div className="admissions-cards">
            {[...new Set(item.published.map(entry => entry.taskId))].map(taskId => {
              const people = item.published.filter(entry => entry.taskId === taskId);
              return <article className="panel admissions-task-card" key={taskId}>
                <div className="admissions-card-head"><h3>{taskNames.get(taskId) ?? 'Task'}</h3><span className="pill">{people.length}</span></div>
                {people.map(entry => <div className={'admissions-task-member' + (ownIds.has(entry.memberId) ? ' is-picked' : '')} key={entry.memberId}>
                  {memberNames.get(entry.memberId) ?? 'Former member'}{ownIds.has(entry.memberId) && ' (you)'}
                </div>)}
              </article>;
            })}
          </div>
        </div>)}
      </Section>}
      {attendance}
    </>;
  }

  // Leader / Admissions Office view.
  const tasks = work.tasks.filter(item => matches(item, scope));
  const capabilities = work.capabilities.filter(capability => !legacyRoomCapabilities.has(capability));
  const members = data.memberships.filter(item => item.active && matches(item, scope));
  const schedule = work.schedules.find(item => matches(item, scope));
  const expected = work.expected.find(item => matches(item, scope))?.memberIds ?? [];
  const batches = work.batches.filter(item => matches(item, scope));
  const batch = batches.find(item => item.id === batchId) ?? (batchId && createdBatch?.id === batchId ? createdBatch : undefined);
  const pending = work.corrections.filter(item => matches(item, scope) && item.status === 'pending');
  const activeCoverage = (work.coverage ?? []).filter(item => matches(item, scope) && item.active);
  const tabs = [['tasks', 'Daily tasks'], ['batches', 'Batches'], ['types', 'Task types'], ['attendance', pending.length ? `Attendance (${pending.length})` : 'Attendance']];

  return <>
    {connection}
    <div className="panel admissions-filter-bar">
      {dateControl}
      {scopes.length > 1 && <label>Team<select value={scopeKeyOf(scope)} disabled={busy} onChange={event => { setScopeKey(event.target.value); setBatchId(''); }}>
        {scopes.map(item => <option key={scopeKeyOf(item)} value={scopeKeyOf(item)}>{scopeName(item)}</option>)}
      </select></label>}
    </div>
    <div className="ticket-tabs admissions-tabs" aria-label="Schedule sections">
      {tabs.map(([key, label]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </div>

    {tab === 'tasks' && <TaskBuilder key={[scope.teamId, scope.seasonId, work.day].join(':')} scope={scope} canPublish={work.day <= work.today}
      day={work.day} members={members} tasks={tasks} schedule={schedule} expected={expected} submit={save} busy={busy} />}

    {tab === 'batches' && <div className="stack">
      <div className="panel admissions-board-card">
        <div className="admissions-board-head">
          <div>
            <span className="admissions-board-eyebrow">Shift schedule</span>
            <strong className="admissions-board-count">Batches</strong>
          </div>
          <span className="pill admissions-board-status">{batches.length} {batches.length === 1 ? 'batch' : 'batches'}</span>
        </div>
        <div className="admissions-board-body">
          <p className="muted">Who is expected to work over a date range (usually two weeks). Does not count as attendance.</p>
          <label>Select batch<select value={batchId} onChange={event => setBatchId(event.target.value)}>
            <option value="">+ New batch</option>
            {batches.map(item => <option key={item.id} value={item.id}>{item.name} · {shortDate(item.start)} to {shortDate(item.end)}</option>)}
          </select></label>
        </div>
      </div>
      <BatchForm key={(batchId || 'new:' + scopeKeyOf(scope)) + ':' + batchFormVersion}
        scope={scope} batch={batch} members={members} submit={save} busy={busy}
        onCreated={result => { setCreatedBatch(result); setBatchId(result.id ?? ''); setBatchFormVersion(version => version + 1); }}
        onReload={() => setBatchFormVersion(version => version + 1)} />
    </div>}

    {tab === 'types' && <div className="panel admissions-board-card">
      <div className="admissions-board-head">
        <div>
          <span className="admissions-board-eyebrow">Team roles</span>
          <strong className="admissions-board-count">Task types</strong>
        </div>
        <span className="pill admissions-board-status">{tasks.length} {tasks.length === 1 ? 'type' : 'types'}</span>
      </div>
      <div className="admissions-board-body">
        {tasks.length > 0 ? <ul className="stack admissions-plain-list">
          {tasks.map(task => <li className="admissions-published-item" key={task.id}>
            <strong>{task.name}</strong><span className="pill">{task.capability ? capabilityLabel(task.capability) : 'No tool'}</span>
          </li>)}
        </ul> : <p className="muted admissions-empty-inline">No task types yet. Examples: Outside, Runner K, Tent, 007, OOB.</p>}
        <form className="admissions-fields" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          if (await save('/admissions/tasks', 'POST', { ...scope, ...Object.fromEntries(new FormData(form)) })) form.reset();
        }}>
          <label>New task<input name="name" placeholder="e.g. Outside" required maxLength={100} /></label>
          <label>Unlocks tool<select name="capability"><option value="">None</option>
            {capabilities.map(key => <option key={key} value={key}>{capabilityLabel(key)}</option>)}
          </select></label>
          <div className="admissions-actions"><button className="button primary" disabled={busy}>Add task</button></div>
        </form>
      </div>
    </div>}

    {tab === 'attendance' && <>
      {pending.length > 0 && <Section title={`Correction requests (${pending.length})`}>
        {pending.map(item => <div className="panel stack" key={item.id}>
          <strong>{memberNames.get(item.memberId) ?? 'Former member'} · {shortDate(item.day)} · {item.present ? 'Add day' : 'Remove day'}</strong>
          <span>{item.reason}</span>
          {item.supporting && <p className="muted">{item.supporting}</p>}
          <div className="admissions-actions">{['approved', 'rejected'].map(status => <button type="button" className={status === 'approved' ? 'button primary' : 'button secondary'} disabled={busy} key={status}
            onClick={() => save('/admissions/corrections/review', 'POST', { id: item.id, status })}>{status === 'approved' ? 'Approve' : 'Reject'}</button>)}</div>
        </div>)}
      </Section>}
      {!oversight && <div className="panel admissions-actions">
        <button type="button" className="button primary" disabled={busy} onClick={() => save('/admissions/attendance/self', 'POST', scope)}>
          <CalendarDays size={16} aria-hidden="true" /> Mark my attendance today
        </button>
      </div>}
      {attendance}
      {reportScope && <Section title="Export to Excel">
        <form className="panel stack" onSubmit={async event => {
          event.preventDefault();
          setExportError('');
          setExporting(true);
          const query = new URLSearchParams({ ...reportScope, ...Object.fromEntries(new FormData(event.currentTarget)) });
          try { await downloadExcel('/admissions/attendance.xlsx?' + query); }
          catch (error) { setExportError(error.message); }
          finally { setExporting(false); }
        }}>
          <div className="admissions-fields">
            {reportScopes.length > 1 && <label>Team<select value={scopeKeyOf(reportScope)} onChange={event => setReportKey(event.target.value)}>
              {reportScopes.map(item => <option key={scopeKeyOf(item)} value={scopeKeyOf(item)}>{scopeName(item)}</option>)}
            </select></label>}
            <label>From<input name="from" type="date" /></label>
            <label>To<input name="to" type="date" /></label>
          </div>
          <details>
            <summary>More filters</summary>
            <div className="admissions-fields">
              <label>Batch<select name="batch"><option value="">All</option>{work.batches.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Member<select name="member"><option value="">All</option>{data.memberships.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Role<select name="role"><option value="">All</option>{Object.entries(membershipRoleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}</select></label>
              <label>Task<select name="task"><option value="">All</option>{work.tasks.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
              <label>Event<select name="event"><option value="">All</option>{work.events.filter(item => matches(item, reportScope)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            </div>
          </details>
          <ErrorNote message={exportError} />
          <div className="admissions-actions"><button className="button primary" disabled={exporting}>{exporting ? 'Preparing…' : 'Download Excel'}</button></div>
        </form>
      </Section>}
      {members.length > 0 && <Section title="Temporary tool access (today only)">
        <form className="panel stack" onSubmit={event => {
          event.preventDefault();
          const input = Object.fromEntries(new FormData(event.currentTarget));
          save('/admissions/coverage', 'POST', { ...scope, ...input, active: input.active === 'true' });
        }}>
          <p className="muted">For break cover: lets someone use a tool today without changing tasks or attendance.</p>
          {activeCoverage.map(item => <div className="admissions-published-item" key={item.memberId + item.capability}>
            <strong>{memberNames.get(item.memberId) ?? 'Former member'}</strong><span className="pill">{capabilityLabel(item.capability)}</span>
          </div>)}
          <div className="admissions-fields">
            <label>Member<select name="memberId">{members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <label>Tool<select name="capability">{capabilities.map(key => <option key={key} value={key}>{capabilityLabel(key)}</option>)}</select></label>
            <label>Access<select name="active"><option value="true">Give</option><option value="false">Remove</option></select></label>
          </div>
          <div className="admissions-actions"><button className="button secondary" disabled={busy}>Save</button></div>
        </form>
      </Section>}
    </>}
  </>;
}
