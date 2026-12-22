import { useRef, useState } from 'react';
import { ClipboardList, FileSpreadsheet, Hand, Plus, Settings, Shield, UserCheck } from 'lucide-react';
import { membershipRoleLabels } from './admissions-components.jsx';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { date, downloadExcel } from './api.js';
import TaskBuilder, { toolLabel } from './AdmissionsTaskBuilder.jsx';

function matches(item, scope) {
  return item.teamId === scope.teamId && item.seasonId === scope.seasonId;
}

function shortDate(value) {
  return value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) : '';
}

// One chip per tool, so a leader gives each task exactly the usher tools it needs.
function ToolChecks({ tools, chosen, onToggle, disabled }) {
  return <fieldset className="admissions-tool-checks" disabled={disabled}>
    <legend>Tools</legend>
    <div className="admissions-tool-chip-grid">
      {tools.map(tool => <label key={tool} className="admissions-weekday-chip admissions-tool-chip">
        <input type="checkbox" name="tools" value={tool}
          {...(onToggle ? { checked: chosen.includes(tool), onChange: () => onToggle(tool) } : { defaultChecked: chosen.includes(tool) })} />
        {toolLabel(tool)}
      </label>)}
    </div>
  </fieldset>;
}

function TaskCreation({ scope, presets, tools, save, busy }) {
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  async function add(input) {
    setAdding(true);
    setError('');
    try {
      return await save('/admissions/tasks', 'POST', { ...scope, ...input }, {
        onError: failure => setError(failure.message),
      });
    } finally { setAdding(false); }
  }
  return <div className="stack admissions-task-create">
    {presets.length > 0 && <div className="admissions-preset-bar">
      <span className="admissions-preset-label">Quick add</span>
      <div className="admissions-actions">
        {presets.map(preset => <button key={preset.name} type="button" className="button secondary admissions-preset-btn"
          disabled={busy || adding} onClick={() => add(preset)}>
          <Plus size={14} aria-hidden="true" /> {preset.name}
        </button>)}
      </div>
    </div>}
    <form className="stack admissions-task-create-form" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = new FormData(form);
      if (await add({ name: values.get('name'), tools: values.getAll('tools') })) form.reset();
    }}>
      <div className="admissions-task-create-row">
        <label>Custom task name<input name="name" placeholder="e.g. Gate A, Runner K" required maxLength={100} /></label>
        <button className="button primary" disabled={busy || adding}>
          <Plus size={15} aria-hidden="true" /> Add task
        </button>
      </div>
      <ToolChecks tools={tools} chosen={['scan', 'walk_in']} />
    </form>
    <ErrorNote message={error} />
  </div>;
}

function BatchForm({ scope, batch, members, submit, busy, onCreated, onReload }) {
  const [start, setStart] = useState(batch?.start ?? '');
  const [endOverride, setEndOverride] = useState(batch?.end ?? null);
  const [exceptions, setExceptions] = useState(batch?.exceptions ?? []);
  const [selected, setSelected] = useState(() => new Set(batch?.members ?? []));
  const [baseRevision, setBaseRevision] = useState(batch?.revision ?? 0);
  const stale = Boolean(batch) && batch.revision > baseRevision;
  const defaultEnd = new Date(start + 'T00:00:00Z');
  defaultEnd.setUTCDate(defaultEnd.getUTCDate() + 14);
  const end = endOverride ?? (Number.isFinite(defaultEnd.getTime()) ? defaultEnd.toISOString().split('T')[0] : '');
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
  return <form className="stack" onSubmit={event => {
    event.preventDefault();
    send(event.currentTarget, false);
  }}>
    {stale && <div className="stack">
      <ErrorNote message="Someone else changed this batch. Load the latest version before saving." />
      <button className="button secondary" type="button" onClick={onReload}>Load latest</button>
    </div>}
    <label>Batch name<input name="name" defaultValue={batch?.name} maxLength={100} required /></label>
    <div className="admissions-fields">
      <label>Start date<input name="start" type="date" value={start} onChange={event => setStart(event.target.value)} required /></label>
      <label>End date<input name="end" type="date" value={end} onChange={event => setEndOverride(event.target.value)} required /></label>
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
        <div className="admissions-member-checklist">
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
  return <details className="panel stack">
    <summary>My attendance ({records.length} {records.length === 1 ? 'day' : 'days'})</summary>
    <div className="stack">
      {own.length > 1 && <label>Season<select value={memberId} onChange={event => setMemberId(event.target.value)}>
        {own.map(member => <option key={member.id} value={member.id}>{member.seasonName} · {membershipRoleLabels[member.role] ?? member.role}</option>)}
      </select></label>}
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
  </details>;
}

const scopeKeyOf = item => item.teamId + ':' + item.seasonId;
const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
const timeOf = at => (at ? hourFormat.format(new Date(at)) : '');

// A member's work presence (not event attendance) for one day, if any.
function presenceFor(work, memberId, day) {
  for (const row of work.attendance) {
    if (row.day !== day) continue;
    const source = row.sources.find(item => item.memberId === memberId && !item.eventId);
    if (source) return source;
  }
  return null;
}

function PresencePill({ presence }) {
  if (!presence) return <span className="pill is-muted">Not here yet</span>;
  return <span className="pill live-pill">{presence.markedBy ? 'Marked present' : 'Here'}{presence.at && !presence.markedBy ? ' · ' + timeOf(presence.at) : ''}</span>;
}

// Today, for the signed-in member: task and "I'm here". The task's tools render right under it.
function MyDay({ data, work, save, busy, taskNames, memberNames }) {
  const runScopes = [...(data.managedScopes ?? []), ...(data.backupScopes ?? [])];
  const current = work.own.filter(member => member.active && data.seasons.some(season =>
    season.id === member.seasonId && season.start <= work.today && season.end >= work.today));
  const published = work.schedules.filter(item => item.published);
  const entries = current.map(member => ({
    member,
    taskId: published.find(item => matches(item, member))?.published.find(item => item.memberId === member.id)?.taskId ?? null,
    runs: runScopes.some(scope => matches(scope, member)),
    presence: presenceFor(work, member.id, work.today),
  }));
  const entry = entries.find(item => item.taskId) ?? entries.find(item => item.runs) ?? entries[0];
  if (!entry) return null;
  const { member, taskId, runs, presence } = entry;
  const backup = (data.backupScopes ?? []).some(scope => matches(scope, member));
  const teammates = taskId ? published.filter(item => matches(item, member)).flatMap(item => item.published)
    .filter(item => item.taskId === taskId && item.memberId !== member.id).map(item => memberNames.get(item.memberId)).filter(Boolean) : [];
  const expected = work.expected.some(item => item.memberIds.includes(member.id));
  const canTap = Boolean(taskId) || runs;
  const taskName = taskId ? taskNames.get(taskId) ?? 'Task' : runs ? 'Running the team today' : 'No task today';
  // Once here, the card shrinks to one line so the tools under it sit near the top.
  if (canTap && presence) return <article className="panel admissions-myday" aria-label="My day">
    <div className="admissions-myday-head">
      <strong>{taskName}</strong>
      <PresencePill presence={presence} />
    </div>
    {teammates.length > 0 && <p className="muted">With {teammates.slice(0, 2).join(', ')}{teammates.length > 2 && ' +' + (teammates.length - 2)}</p>}
  </article>;
  return <article className="panel admissions-myday" aria-label="My day">
    <div className="admissions-myday-head">
      <span className="admissions-myday-eyebrow">Today · {shortDate(work.today)}</span>
      {canTap && <PresencePill presence={presence} />}
    </div>
    <h2 className="admissions-myday-task">{taskName}</h2>
    {backup && <p className="pill">You are the team backup today</p>}
    {teammates.length > 0 && <p className="muted">With {teammates.join(', ')}</p>}
    {!canTap && <p className="muted">{expected ? 'You are expected today. Your task appears here when your leader publishes it.' : 'Your tools open when you have a task.'}</p>}
    {canTap && !presence && <div className="admissions-actions admissions-myday-actions">
      <button type="button" className="button primary admissions-here-button" disabled={busy}
        onClick={() => save('/admissions/attendance/here', 'POST', { teamId: member.teamId, seasonId: member.seasonId })}>
        <Hand size={18} aria-hidden="true" /> I'm here
      </button>
    </div>}
  </article>;
}

// Leader, assistant, backup or Office: who is here for the selected day, with "Mark present" for people who forgot.
function WhoIsHere({ work, members, schedule, save, busy, scope, memberNames, taskNames }) {
  const [filter, setFilter] = useState('missing');
  const [query, setQuery] = useState('');
  const day = work.day;
  const assigned = schedule?.published ?? [];
  const assignedIds = new Set(assigned.map(item => item.memberId));
  const rows = [...assigned.map(item => ({ memberId: item.memberId, taskId: item.taskId })),
    ...members.filter(member => !assignedIds.has(member.id) && presenceFor(work, member.id, day)).map(member => ({ memberId: member.id, taskId: null }))]
    .map(row => ({ ...row, presence: presenceFor(work, row.memberId, day) }))
    .sort((a, b) => Number(Boolean(a.presence)) - Number(Boolean(b.presence)) ||
      (memberNames.get(a.memberId) ?? '').localeCompare(memberNames.get(b.memberId) ?? ''));
  const here = rows.filter(row => row.presence).length;
  const missing = rows.length - here;
  const listed = rows.filter(row => Boolean(row.presence) === (filter === 'here'));
  // A long list is searched, not scrolled: the first 8 show, the rest by name.
  const search = query.trim().toLowerCase();
  const found = listed.filter(row => !search || (memberNames.get(row.memberId) ?? '').toLowerCase().includes(search));
  const visible = search ? found : found.slice(0, 8);
  const canMark = day <= work.today;
  const mark = (memberId, present) => save('/admissions/attendance/mark', 'POST', { ...scope, memberId, day, present });
  return <div className="panel admissions-board-card">
    <div className="admissions-board-head">
      <div>
        <span className="admissions-board-eyebrow">{shortDate(day)}</span>
        <strong className="admissions-board-count">{here} of {rows.length} here</strong>
      </div>
      {rows.length > 0 && (
        <div className="admissions-mini-filter is-on-dark" role="group" aria-label="Filter attendance">
          <button type="button" aria-pressed={filter === 'missing'} onClick={() => setFilter('missing')}>Not here ({missing})</button>
          <button type="button" aria-pressed={filter === 'here'} onClick={() => setFilter('here')}>Here ({here})</button>
        </div>
      )}
    </div>
    <div className="admissions-board-body">
      {listed.length > 8 && <input type="search" aria-label="Search by name" placeholder="Search by name…" value={query} onChange={event => setQuery(event.target.value)} />}
      {!schedule?.published && <p className="muted">Publish the day's roles first. Each person then taps “I'm here” on their role.</p>}
      {visible.length > 0 && filter === 'missing' && canMark ? <>
        <p className="muted">Tap a name to mark them present.</p>
        <div className="admissions-mark-grid">
          {visible.map(row => {
            const name = memberNames.get(row.memberId) ?? 'Former member';
            return <button type="button" key={row.memberId} disabled={busy} aria-label={'Mark ' + name + ' present'} onClick={() => mark(row.memberId, true)}>
              <strong>{name}</strong>
              <span className="muted">{taskNames.get(row.taskId) ?? 'Task'}</span>
            </button>;
          })}
        </div>
      </> : visible.length > 0 ? <ul className="stack admissions-plain-list">
        {visible.map(row => <li className="admissions-published-item admissions-here-row" key={row.memberId}>
          <div className="admissions-here-name">
            <strong>{memberNames.get(row.memberId) ?? 'Former member'}</strong>
            <span className="muted">{row.taskId ? taskNames.get(row.taskId) ?? 'Task' : 'No task'}</span>
          </div>
          <PresencePill presence={row.presence} />
          {canMark && <button type="button" className="text-button" disabled={busy} onClick={() => mark(row.memberId, false)}>Undo</button>}
        </li>)}
      </ul> : search ? <p className="muted">No matching names.</p> : rows.length > 0 && <p className="muted">{filter === 'here' ? 'No one is here yet.' : 'Everyone is here.'}</p>}
      {!search && found.length > visible.length && <p className="muted">{found.length - visible.length} more. Search by name to find them.</p>}
    </div>
  </div>;
}

function Backups({ work, scope, members, save, busy, memberNames }) {
  const list = (work.backups ?? []).filter(item => matches(item, scope));
  const ordinary = members.filter(member => !['leader', 'assistant'].includes(member.role));
  return <details className="panel stack">
    <summary>Day lead when you&rsquo;re away{list.length > 0 && ` (${list.length})`}</summary>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      if (await save('/admissions/backups', 'POST', { ...scope, ...Object.fromEntries(new FormData(form)) })) form.reset();
    }}>
      <p className="muted">A day lead runs the team on these dates: assigns and publishes daily tasks, marks attendance and handles file requests. They cannot change the members.</p>
      {list.map(item => <div className="admissions-published-item" key={item.id}>
        <strong>{memberNames.get(item.memberId) ?? 'Former member'}</strong>
        <span className="pill">{shortDate(item.start)}{item.end !== item.start && ' – ' + shortDate(item.end)}</span>
        <button type="button" className="text-button" disabled={busy} onClick={() => save('/admissions/backups', 'POST', { ...scope, id: item.id })}>End</button>
      </div>)}
      {ordinary.length ? <>
        <div className="admissions-fields">
          <label>Member<select name="memberId">{ordinary.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
          <label>From<input name="start" type="date" defaultValue={work.today} min={work.today} required /></label>
          <label>To<input name="end" type="date" defaultValue={work.today} min={work.today} required /></label>
        </div>
        <div className="admissions-actions"><button className="button primary" disabled={busy}>Name day lead</button></div>
      </> : <p className="muted">Add juniors or seniors to the team first.</p>}
    </form>
  </details>;
}

// Office (oversight) keeps the tabs. The team workspace picks the section from its own menu:
// 'today' is the checklist (tasks, who's here, your task), and 'setup' and 'attendance' are separate pages.
export default function AdmissionsScheduling({ data, submit, busy, oversight = false, initialDay = '', initialScope = '', section = 'today', tools: taskTools = null, onSection = null }) {
  const hereTab = useRef(null);
  const hereSection = useRef(null);
  const setupTab = useRef(null);
  const [scopeKey, setScopeKey] = useState(initialScope);
  const [day, setDay] = useState(initialDay);
  const [tab, setTab] = useState('tasks');
  const [editTasks, setEditTasks] = useState(false);
  const [pickDay, setPickDay] = useState(false);
  const [pickedBatchId, setBatchId] = useState(null);
  const [createdBatch, setCreatedBatch] = useState(null);
  const [batchFormVersion, setBatchFormVersion] = useState(0);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [reportKey, setReportKey] = useState('');
  const scheduling = useData('/admissions/scheduling' + (day ? '?day=' + day : ''), 10000);
  const { data: work } = scheduling;
  const scopes = data.managedScopes ? [...data.managedScopes, ...(data.backupScopes ?? [])]
    : data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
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
  const isToday = work.day === work.today;
  // A dropped connection is shown once, by the workspace above, not again here.
  const dateControl = <label>Work date<div className="admissions-date-wrap">
    <input type="date" value={day || work.day} disabled={busy} onChange={event => setDay(event.target.value)} />
    {day && day !== work.today && <button className="text-button" type="button" onClick={() => setDay('')}>Today</button>}
  </div></label>;
  const dayPicker = oversight || pickDay || !isToday ? dateControl : <div className="admissions-date-wrap">
    <strong>Today · {shortDate(work.day)}</strong>
    <button className="text-button" type="button" onClick={() => setPickDay(true)}>Change day</button>
  </div>;
  const attendance = work.own.length > 0 && <Attendance own={work.own} data={work} submit={save} busy={busy} />;
  const myDayCard = !oversight && isToday && <MyDay data={data} work={work} save={save} busy={busy} taskNames={taskNames} memberNames={memberNames} />;
  const myDay = myDayCard && <>{myDayCard}{taskTools}</>;

  // Member view: today's task with "I'm here" and the tool button, the team, and my attendance.
  if (!scope) {
    if (oversight) return <p className="panel muted">Create a team under Teams &amp; membership to start assigning tasks.</p>;
    const ownIds = new Set(work.own.map(member => member.id));
    const published = work.schedules.filter(item => item.published);
    const mine = published.flatMap(item => item.published).filter(item => ownIds.has(item.memberId));
    // Today is the task and its tools; the team list, other days and attendance live on the Attendance page (Menu).
    if (section === 'today') return isToday ? myDay : <Section title={'Your task on ' + shortDate(work.day)}>
        <div className="panel stack">
          {mine.length > 0 ? mine.map(item => <p key={item.memberId + item.taskId}><span className="pill">{taskNames.get(item.taskId) ?? 'Task'}</span></p>)
            : <p className="muted">No task for this date.</p>}
          <div className="admissions-actions"><button className="button secondary" type="button" onClick={() => setDay('')}>Back to today</button></div>
        </div>
      </Section>;
    return <>
      {published.length > 0 && <details className="panel stack">
        <summary>{isToday ? 'Team today' : 'Team on ' + shortDate(work.day)}</summary>
        {published.map(item => <div className="stack" key={item.id}>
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
      </details>}
      <div className="panel">{dateControl}</div>
      {attendance}
    </>;
  }

  // Leader, assistant, backup or Admissions Office view.
  const backupOnly = !oversight && !(data.managedScopes ?? []).some(item => matches(item, scope));
  const tasks = work.tasks.filter(item => matches(item, scope));
  const tools = work.tools ?? [];
  const members = data.memberships.filter(item => item.active && matches(item, scope));
  const schedule = work.schedules.find(item => matches(item, scope));
  const expected = work.expected.find(item => matches(item, scope))?.memberIds ?? [];
  const batches = work.batches.filter(item => matches(item, scope));
  const batchId = pickedBatchId ?? batches.find(item => item.start <= work.day && item.end >= work.day)?.id ?? '';
  const batch = batches.find(item => item.id === batchId) ?? (batchId && createdBatch?.id === batchId ? createdBatch : undefined);
  const pending = work.corrections.filter(item => matches(item, scope) && item.status === 'pending');
  const assignedCount = schedule?.published?.length ?? 0;
  // On the leader's Today, a published day with no pending changes folds to one line; Edit tasks opens the board.
  const pairs = list => (list ?? []).map(item => item.memberId + ':' + item.taskId).sort().join();
  const settled = !oversight && !editTasks && assignedCount > 0 && pairs(schedule.published) === pairs(schedule.draft ?? schedule.published);
  const hereCount = (schedule?.published ?? []).filter(item => presenceFor(work, item.memberId, work.day)).length;
  const hereLabel = assignedCount ? `Who's here (${hereCount}/${assignedCount})` : "Who's here";
  const tabs = backupOnly
    ? [['tasks', ClipboardList, 'Daily tasks'], ['here', UserCheck, hereLabel]]
    : [
        ['tasks', ClipboardList, 'Daily tasks'],
        ['here', UserCheck, hereLabel],
        ['setup', Settings, 'Setup'],
        ['attendance', FileSpreadsheet, pending.length ? `Attendance (${pending.length})` : 'Attendance'],
      ];
  const wanted = oversight ? tab : { today: 'tasks', setup: 'setup', attendance: 'attendance' }[section] ?? 'tasks';
  const activeTab = tabs.some(([key]) => key === wanted) ? wanted : 'tasks';
  const showHere = () => oversight ? (setTab('here'), hereTab.current?.focus()) : hereSection.current?.scrollIntoView({ behavior: 'smooth' });
  const showSetup = () => oversight ? (setTab('setup'), setupTab.current?.focus()) : onSection?.('setup');
  const orderedTasks = [...tasks].sort((a, b) => b.tools.length - a.tools.length || a.name.localeCompare(b.name));
  const assignedByTask = new Map();
  for (const item of (schedule?.draft ?? schedule?.published ?? [])) {
    assignedByTask.set(item.taskId, (assignedByTask.get(item.taskId) ?? 0) + 1);
  }
  const rolePresets = [
    { name: 'Outside Desk', tools: ['scan', 'walk_in', 'desk'] },
    { name: 'Outside', tools: ['scan', 'walk_in'] },
    { name: 'Room 007', tools: ['room_007'] },
    { name: 'Room OOB', tools: ['room_oob'] },
    { name: 'Runner', tools: ['scan', 'walk_in'] },
    { name: 'Tent', tools: ['scan', 'walk_in'] },
  ].filter(preset => !tasks.some(item => item.name.trim().toLowerCase() === preset.name.toLowerCase()));
  async function addUsualTasks() {
    for (const preset of rolePresets) {
      if (!await save('/admissions/tasks', 'POST', { ...scope, ...preset })) return;
    }
  }
  const taskCreation = <TaskCreation key={scopeKeyOf(scope)} scope={scope} presets={rolePresets}
    tools={tools} save={save} busy={busy} />;

  return <>
    {activeTab === 'tasks' && myDayCard}
    {activeTab === 'tasks' && <div className="panel admissions-schedule-bar">
      <div className="admissions-schedule-controls">
        {dayPicker}
        {scopes.length > 1 && <label>Team<select value={scopeKeyOf(scope)} disabled={busy} onChange={event => { setScopeKey(event.target.value); setBatchId(null); }}>
          {scopes.map(item => <option key={scopeKeyOf(item)} value={scopeKeyOf(item)}>{scopeName(item)}</option>)}
        </select></label>}
      </div>
    </div>}
    {oversight && <div className="ticket-tabs admissions-tabs" aria-label="Schedule sections">
      {tabs.map(([key, TabIcon, label]) => (
        <button type="button" key={key} ref={key === 'here' ? hereTab : key === 'setup' ? setupTab : undefined} aria-pressed={activeTab === key} onClick={() => setTab(key)}>
          <TabIcon size={15} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>}

    {!oversight && activeTab === 'tasks' && <h2 className="admissions-step">1 · Tasks</h2>}
    {settled && activeTab === 'tasks' && <div className="panel admissions-board-card">
      <div className="admissions-board-head">
        <div>
          <span className="admissions-board-eyebrow">Daily task assignment</span>
          <strong className="admissions-board-count">{assignedCount} {assignedCount === 1 ? 'person' : 'people'} on {new Set(schedule.published.map(item => item.taskId)).size} tasks</strong>
        </div>
        <span className="pill admissions-board-status">Published</span>
      </div>
      <div className="admissions-board-body">
        <div className="admissions-actions"><button type="button" className="button secondary" onClick={() => setEditTasks(true)}>Edit tasks</button></div>
      </div>
    </div>}
    <div hidden={activeTab !== 'tasks' || settled}>
      <TaskBuilder key={[scope.teamId, scope.seasonId, work.day].join(':')} scope={scope} canPublish={work.day <= work.today}
        day={work.day} members={members} tasks={tasks} schedule={schedule} expected={expected}
        lastPublished={work.lastPublished.find(item => matches(item, scope))} submit={save} busy={busy}
        onShowAttendance={showHere}
        setup={!backupOnly && !tasks.length && <div className="admissions-actions">
          <p className="muted">No tasks yet. Start with the usual ones: {rolePresets.map(preset => preset.name).join(', ')}.</p>
          <button type="button" className="button primary" disabled={busy} onClick={addUsualTasks}><Plus size={15} aria-hidden="true" /> Add usual tasks</button>
          <button type="button" className="button secondary" disabled={busy} onClick={showSetup}>Choose tasks myself</button>
        </div>} />
    </div>

    {(activeTab === 'here' || !oversight && activeTab === 'tasks') && <div ref={hereSection}>
      {!oversight && <h2 className="admissions-step">2 · Who's here</h2>}
      <WhoIsHere work={work} members={members} schedule={schedule} save={save} busy={busy} scope={scope}
        memberNames={memberNames} taskNames={taskNames} />
    </div>}
    {activeTab === 'tasks' && myDayCard && taskTools && <>
      <h2 className="admissions-step">3 · Your tools</h2>
      {taskTools}
    </>}

    {activeTab === 'setup' && <div className="stack">
      <div className="panel admissions-board-card">
        <div className="admissions-board-head">
          <div>
            <span className="admissions-board-eyebrow">Daily tasks &amp; tool access</span>
            <strong className="admissions-board-count">Tasks &amp; tools</strong>
          </div>
          <span className="pill admissions-board-status">{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
        </div>
        <div className="admissions-board-body">
          {taskCreation}
          {orderedTasks.length > 0 ? <ul className="stack admissions-plain-list">
            {orderedTasks.map(task => {
              const count = assignedByTask.get(task.id) ?? 0;
              return <li className="admissions-published-item admissions-here-row" key={task.id}>
                <div className="admissions-here-name">
                  <strong>{task.name}</strong>
                  <span className="admissions-pills">
                    {task.tools.length
                      ? task.tools.map(tool => <span key={tool} className="admissions-tool-badge"><Shield size={11} aria-hidden="true" /> {toolLabel(tool)}</span>)
                      : <span className="muted">No tools (attendance only)</span>}
                    {count > 0 && <span className="muted">· {count} assigned</span>}
                  </span>
                </div>
                <details className="admissions-task-tool">
                  <summary>Change tools</summary>
                  <ToolChecks tools={[...new Set([...tools, ...task.tools])]} chosen={task.tools} disabled={busy}
                    onToggle={tool => save('/admissions/tasks/update', 'POST', { ...scope, id: task.id,
                      tools: task.tools.includes(tool) ? task.tools.filter(item => item !== tool) : [...task.tools, tool] })} />
                </details>
              </li>;
            })}
          </ul> : null}
          <details>
            <summary>What do tools do?</summary>
            <dl className="admissions-tool-guide">
              <div><dt>Scan arrivals</dt><dd>Checks in visitors who booked, by QR or ticket number.</dd></div>
              <div><dt>Walk-ins</dt><dd>Registers visitors who arrive without a booking.</dd></div>
              <div><dt>Desk control</dt><dd>Edits visit details, moves visitors between rooms and sees every room. Includes scanning.</dd></div>
              <div><dt>A room (Room 007, Room OOB…)</dt><dd>Sees that room&rsquo;s visitors and prepares their files.</dd></div>
              <div><dt>Everyone on a task</dt><dd>Taps &ldquo;I&rsquo;m here&rdquo; and can move a visitor&rsquo;s booking to another day.</dd></div>
              <div><dt>Team Leader, Assistant Leader, day lead</dt><dd>Assign and publish tasks, mark attendance and handle file requests. Team Leaders and Assistants can manage team members.</dd></div>
            </dl>
          </details>
        </div>
      </div>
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
          <details>
            <summary>{batch ? 'Edit this batch' : 'Create a batch'}</summary>
            <BatchForm key={(batchId || 'new:' + scopeKeyOf(scope)) + ':' + batchFormVersion}
              scope={scope} batch={batch} members={members} submit={save} busy={busy}
              onCreated={result => { setCreatedBatch(result); setBatchId(result.id ?? ''); setBatchFormVersion(version => version + 1); }}
              onReload={() => setBatchFormVersion(version => version + 1)} />
          </details>
        </div>
      </div>
      <Backups work={work} scope={scope} members={members} save={save} busy={busy} memberNames={memberNames} />
    </div>}

    {activeTab === 'attendance' && <>
      {pending.length > 0 && <Section title={`Correction requests (${pending.length})`}>
        {pending.map(item => <div className="panel stack" key={item.id}>
          <strong>{memberNames.get(item.memberId) ?? 'Former member'} · {shortDate(item.day)} · {item.present ? 'Add day' : 'Remove day'}</strong>
          <span>{item.reason}</span>
          {item.supporting && <p className="muted">{item.supporting}</p>}
          <div className="admissions-actions">{['approved', 'rejected'].map(status => <button type="button" className={status === 'approved' ? 'button primary' : 'button secondary'} disabled={busy} key={status}
            onClick={() => save('/admissions/corrections/review', 'POST', { id: item.id, status })}>{status === 'approved' ? 'Approve' : 'Reject'}</button>)}</div>
        </div>)}
      </Section>}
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
    </>}
  </>;
}
