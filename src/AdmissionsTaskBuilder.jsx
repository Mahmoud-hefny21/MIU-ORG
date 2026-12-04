import { useState } from 'react';
import { ErrorNote, Section, useData } from './components.jsx';
import './admissions.css';

export const capabilityNames = { outside: 'Outside', room_007: 'Room 007', room_oob: 'Room OOB' };

export default function TaskBuilder({ scope, day, members, tasks, schedule, expected, submit, busy, setup, canPublish }) {
  const [edit, setEdit] = useState(null);
  const [saved, setSaved] = useState(null);
  const [search, setSearch] = useState('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [bulkTask, setBulkTask] = useState('');
  const [selectMembers, setSelectMembers] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [previousDay, setPreviousDay] = useState('');
  const [copyError, setCopyError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [status, setStatus] = useState('');
  const past = useData(previousDay ? '/admissions/scheduling?day=' + previousDay : null);
  const latest = (saved?.revision ?? 0) > (schedule?.revision ?? 0) ? saved : schedule;
  const revision = latest?.revision ?? 0;
  const stale = edit !== null && edit.revision !== revision;
  const memberNames = new Map(members.map(member => [member.id, member.name]));
  const taskIds = new Set(tasks.map(task => task.id));
  const draft = edit?.assignments ?? latest?.draft ?? [];
  const assignments = draft.filter(item => memberNames.has(item.memberId) && taskIds.has(item.taskId));
  const assigned = new Map(assignments.map(item => [item.memberId, item.taskId]));
  const expectedIds = new Set(expected);
  const unassigned = members.filter(member => !assigned.has(member.id));
  const expectedUnassigned = unassigned.filter(member => expectedIds.has(member.id)).length;
  const visible = members
    .filter(member => (!unassignedOnly || !assigned.has(member.id)) && member.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((first, second) => Number(expectedIds.has(second.id)) - Number(expectedIds.has(first.id)) || first.name.localeCompare(second.name));
  const bulkMembers = visible.filter(member => !assigned.has(member.id));
  const bulkTargets = selectMembers ? bulkMembers.filter(member => selectedIds.has(member.id)) : bulkMembers;
  const published = new Map((latest?.published ?? []).map(item => [item.memberId, item.taskId]));
  const matchesPublished = latest?.published && published.size === assigned.size &&
    assignments.every(item => published.get(item.memberId) === item.taskId);
  const scheduleStatus = edit ? 'Unsaved changes' : matchesPublished ? 'Published' :
    latest?.published ? 'Draft differs from published tasks' : latest ? 'Draft only' : 'Not published';

  function updateDraft(next) {
    setEdit({ revision: edit?.revision ?? revision, assignments: next });
    setSaveError('');
    setStatus('');
  }

  function assign(memberId, taskId) {
    if (busy || stale || !memberNames.has(memberId) || (taskId && !taskIds.has(taskId)) || (assigned.get(memberId) ?? '') === taskId) return;
    const next = assignments.filter(item => item.memberId !== memberId);
    if (taskId) next.push({ memberId, taskId });
    updateDraft(next);
  }

  function dropTarget(taskId) {
    return {
      onDragOver: event => {
        if (!busy && !stale) event.preventDefault();
      },
      onDrop: event => {
        event.preventDefault();
        assign(event.dataTransfer.getData('text/plain'), taskId);
      },
    };
  }

  function copy() {
    const source = past.data?.schedules.find(item => item.teamId === scope.teamId && item.seasonId === scope.seasonId);
    if (!source?.published) { setCopyError('No published distribution was found for that date.'); return; }
    updateDraft(source.published.filter(item => memberNames.has(item.memberId) && taskIds.has(item.taskId)));
    setCopyError('');
  }

  async function copyWhatsApp() {
    try {
      const distribution = tasks.map(task => [task, assignments.filter(item => item.taskId === task.id)
        .map(item => memberNames.get(item.memberId)).join(', ')]);
      await navigator.clipboard.writeText([day, ...distribution.filter(([, names]) => names)
        .map(([task, names]) => task.name + ': ' + names)].join('\n'));
      setCopyError('');
    } catch { setCopyError('Could not copy the distribution.'); }
  }

  async function save(publish) {
    setStatus('');
    setSaveError('');
    const result = await submit('/admissions/schedules', 'POST', { ...scope, day, assignments, publish, revision },
      { onError: error => setSaveError(error.message) });
    if (!result) return;
    setSaved(result);
    setEdit(null);
    setStatus(publish ? 'Tasks published.' : 'Draft saved.');
  }

  return <Section title="Daily tasks">
    {stale && <div className="panel stack">
      <ErrorNote message="Another person changed this schedule. Load the latest version before editing." />
      <button className="button secondary" type="button" onClick={() => {
        setEdit(null);
        setSaveError('');
        setStatus('Latest schedule loaded.');
      }}>Load latest</button>
    </div>}
    <div className="panel admissions-assignment-panel">
      <div className="admissions-assignment-controls">
        {setup}
        <details className="dashboard-date-control">
          <summary>{search || unassignedOnly ? 'Filters active' : 'Filter members'}</summary>
          <div className="admissions-assignment-toolbar">
            <label>Search members<input type="search" placeholder="Member name" value={search} onChange={event => setSearch(event.target.value)} /></label>
            <label className="admissions-checkbox"><input type="checkbox" checked={unassignedOnly}
              onChange={event => setUnassignedOnly(event.target.checked)} /> Unassigned only</label>
          </div>
          {bulkMembers.length > 0 && tasks.length > 0 && <div className="admissions-bulk-actions">
            <label>Task for unassigned members<select value={bulkTask} onChange={event => setBulkTask(event.target.value)}>
              <option value="">Choose a task</option>
              {tasks.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
            </select></label>
            <button className="button secondary" type="button" disabled={busy || stale || !bulkTargets.length || !taskIds.has(bulkTask)} onClick={() => {
              updateDraft([...assignments, ...bulkTargets.map(member => ({ memberId: member.id, taskId: bulkTask }))]);
              setBulkTask('');
              setSelectedIds(new Set());
            }}>Assign {bulkTargets.length} {selectMembers ? 'selected' : 'shown'}</button>
            <label className="admissions-checkbox"><input type="checkbox" checked={selectMembers} onChange={event => {
              setSelectMembers(event.target.checked);
              setSelectedIds(new Set());
            }} /> Select specific members</label>
          </div>}
        </details>
      </div>
      <div className="admissions-card-head">
        <p className="muted" aria-live="polite">{assigned.size} assigned of {members.length}
          {expectedUnassigned > 0 && ` · ${expectedUnassigned} expected but unassigned`}</p>
        <span className="pill">{scheduleStatus}</span>
      </div>
      {draft.length > assignments.length && <p className="muted">Saving will remove assignments for unavailable members or tasks.</p>}
      {tasks.length === 0 && <p className="muted">Add a task in Task definitions below to start assigning members.</p>}
      {visible.length === 0 && <p className="muted">{members.length ? 'No members match this filter.' : 'Add team members to start assigning tasks.'}</p>}
      {visible.length > 0 && <ul className="admissions-assignment-list">
        {visible.map(member => <li key={member.id} className="admissions-assignment-row">
          <div>
            <strong>{member.name}</strong>
            {expectedIds.has(member.id) && <small className="muted">Expected</small>}
            {selectMembers && !assigned.has(member.id) && <label className="admissions-checkbox">
              <input type="checkbox" aria-label={'Select ' + member.name} checked={selectedIds.has(member.id)} disabled={busy || stale}
                onChange={event => {
                  const checked = event.target.checked;
                  setSelectedIds(current => {
                    const next = new Set(current);
                    if (checked) next.add(member.id);
                    else next.delete(member.id);
                    return next;
                  });
                }} /> Select
            </label>}
          </div>
          <select aria-label={'Task for ' + member.name} value={assigned.get(member.id) ?? ''}
            disabled={busy || stale || tasks.length === 0} onChange={event => assign(member.id, event.target.value)}>
            <option value="">Unassigned</option>
            {tasks.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
          </select>
        </li>)}
      </ul>}
    </div>
    <div className={'panel admissions-save-tasks' + (edit || status || saveError ? ' is-sticky' : '')}>
      {saveError ? <ErrorNote message={saveError} /> :
        <span className="muted" role="status">{status || (!canPublish ? 'Publish on the work date' : edit ? 'Unsaved changes' : '')}</span>}
      <div className="admissions-actions">
        <button className="button secondary" type="button" disabled={busy || stale} onClick={() => save(false)}>Save draft</button>
        <button className="button primary" type="button" disabled={busy || stale || !canPublish} onClick={() => save(true)}>Publish tasks</button>
      </div>
    </div>
    {tasks.length > 0 && <details className="panel stack">
      <summary>Task board</summary>
      <p className="muted">On desktop, drag members between tasks.</p>
      <div className="admissions-cards">
        {[{ id: '', name: 'Unassigned' }, ...tasks].map(task => {
          const group = task.id
            ? assignments.filter(item => item.taskId === task.id).map(item => ({ id: item.memberId, name: memberNames.get(item.memberId) }))
            : unassigned;
          return <article key={task.id} className="panel admissions-task-card" aria-label={task.name} {...dropTarget(task.id)}>
            <div className="admissions-card-head"><h3>{task.name}</h3><span className="pill">{group.length}</span></div>
            {group.map(member => <div key={member.id} className="admissions-task-member" draggable={!busy && !stale}
              onDragStart={event => event.dataTransfer.setData('text/plain', member.id)}>{member.name}</div>)}
          </article>;
        })}
      </div>
    </details>}
    <details className="panel stack">
      <summary>Copy assignments</summary>
      <label>Copy from date<input type="date" value={previousDay} onChange={event => { setCopyError(''); setPreviousDay(event.target.value); }} /></label>
      <div className="admissions-actions">
        <button className="button secondary" type="button" disabled={!previousDay || !past.data || busy || stale} onClick={copy}>Copy previous tasks</button>
        <button className="button secondary" type="button" disabled={!assignments.length} onClick={copyWhatsApp}>Copy for WhatsApp</button>
      </div>
      <ErrorNote message={copyError || past.error} />
    </details>
  </Section>;
}
