import { useState } from 'react';
import { X } from 'lucide-react';
import { ErrorNote, Section, useData } from './components.jsx';
import { date } from './api.js';
import './admissions.css';

export const capabilityNames = { outside: 'Outside', room_007: 'Room 007', room_oob: 'Room OOB' };

// Daily distribution as task cards: tap a name then a task (mobile), or drag (desktop).
export default function TaskBuilder({ scope, day, members, tasks, schedule, expected, submit, busy, setup, canPublish }) {
  const [edit, setEdit] = useState(null);
  const [saved, setSaved] = useState(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState('');
  const [previousDay, setPreviousDay] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const past = useData(previousDay ? '/admissions/scheduling?day=' + previousDay : null);
  const latest = (saved?.revision ?? 0) > (schedule?.revision ?? 0) ? saved : schedule;
  const revision = latest?.revision ?? 0;
  const stale = edit !== null && edit.revision !== revision;
  const locked = busy || stale;
  const memberNames = new Map(members.map(member => [member.id, member.name]));
  const taskIds = new Set(tasks.map(task => task.id));
  const draft = edit?.assignments ?? latest?.draft ?? [];
  const assignments = draft.filter(item => memberNames.has(item.memberId) && taskIds.has(item.taskId));
  const assigned = new Map(assignments.map(item => [item.memberId, item.taskId]));
  const expectedIds = new Set(expected);
  const query = search.trim().toLowerCase();
  const available = members
    .filter(member => !assigned.has(member.id) && member.name.toLowerCase().includes(query))
    .sort((first, second) => Number(expectedIds.has(second.id)) - Number(expectedIds.has(first.id)) || first.name.localeCompare(second.name));
  const expectedUnassigned = members.filter(member => expectedIds.has(member.id) && !assigned.has(member.id)).length;
  const published = new Map((latest?.published ?? []).map(item => [item.memberId, item.taskId]));
  const isPublished = latest?.published && published.size === assigned.size &&
    assignments.every(item => published.get(item.memberId) === item.taskId);
  const state = edit ? 'Unsaved changes' : isPublished ? 'Published' : latest?.published ? 'Changed since publishing' : latest ? 'Draft' : 'Not published';

  function change(next, message = '') {
    setEdit({ revision: edit?.revision ?? revision, assignments: next });
    setError('');
    setStatus(message);
  }

  function assign(memberId, taskId) {
    setPicked('');
    if (locked || !memberNames.has(memberId) || (taskId && !taskIds.has(taskId)) || (assigned.get(memberId) ?? '') === taskId) return;
    const next = assignments.filter(item => item.memberId !== memberId);
    if (taskId) next.push({ memberId, taskId });
    change(next);
  }

  function dropZone(taskId) {
    return {
      onDragOver: event => { if (!locked) event.preventDefault(); },
      onDrop: event => { event.preventDefault(); assign(event.dataTransfer.getData('text/plain'), taskId); },
      onClick: () => { if (picked) assign(picked, taskId); },
    };
  }

  function chip(member, taskId) {
    const isPicked = picked === member.id;
    return <div key={member.id} className={'admissions-task-member' + (isPicked ? ' is-picked' : '')} draggable={!locked}
      onDragStart={event => event.dataTransfer.setData('text/plain', member.id)}>
      <button type="button" className="admissions-chip-name" disabled={locked} aria-pressed={isPicked}
        onClick={event => { event.stopPropagation(); setPicked(isPicked ? '' : member.id); }}>
        {member.name}{!taskId && expectedIds.has(member.id) && <small className="muted"> · Expected</small>}
      </button>
      {taskId && <button type="button" className="text-button" disabled={locked} aria-label={'Remove ' + member.name}
        onClick={event => { event.stopPropagation(); assign(member.id, ''); }}><X size={14} aria-hidden="true" /></button>}
    </div>;
  }

  function copyPrevious() {
    const source = past.data?.schedules.find(item => item.teamId === scope.teamId && item.seasonId === scope.seasonId);
    if (!source?.published) { setError('Nothing was published on that date.'); return; }
    change(source.published.filter(item => memberNames.has(item.memberId) && taskIds.has(item.taskId)), 'Copied. Review, then publish.');
  }

  async function copyWhatsApp() {
    const lines = tasks.map(task => [task.name, assignments.filter(item => item.taskId === task.id).map(item => memberNames.get(item.memberId))])
      .filter(([, names]) => names.length).map(([name, names]) => name + ': ' + names.join(', '));
    try {
      await navigator.clipboard.writeText([date(day), ...lines].join('\n'));
      setStatus('Copied for WhatsApp.');
    } catch { setError('Could not copy the distribution.'); }
  }

  async function save(publish) {
    setStatus('');
    setError('');
    const result = await submit('/admissions/schedules', 'POST', { ...scope, day, assignments, publish, revision },
      { onError: failure => setError(failure.message) });
    if (!result) return;
    setSaved(result);
    setEdit(null);
    setStatus(publish ? 'Published. Attendance and tools are updated.' : 'Draft saved.');
  }

  return <div className="stack">
    {stale && <div className="panel stack">
      <ErrorNote message="Someone else changed this schedule. Load the latest version before editing." />
      <div className="admissions-actions">
        <button className="button secondary" type="button" onClick={() => { setEdit(null); setError(''); setStatus('Latest schedule loaded.'); }}>Load latest</button>
      </div>
    </div>}

    <section className="panel admissions-board-card" aria-label="Daily tasks">
      <div className="admissions-board-head">
        <div>
          <span className="admissions-board-eyebrow">Daily distribution</span>
          <strong className="admissions-board-count" aria-live="polite">
            {assigned.size} of {members.length} assigned
          </strong>
          {expectedUnassigned > 0 && <small>{expectedUnassigned} expected not assigned</small>}
        </div>
        <span className="pill admissions-board-status">{state}</span>
      </div>

      <div className="admissions-board-body">
        {setup}
        {tasks.length === 0 ? (
          <p className="muted admissions-empty-inline">No task types yet. Add them in the <strong>Task types</strong> tab to start assigning.</p>
        ) : <>
          <p className={picked ? 'admissions-board-hint is-picking' : 'muted admissions-board-hint'}>
            {picked ? 'Now tap a task card to place ' + memberNames.get(picked) + '.' : 'Tap a name, then tap a task. On desktop you can also drag.'}
          </p>
          <div className="admissions-cards">
            <article className={'panel admissions-task-card is-available' + (picked ? ' is-target' : '')} aria-label="Available" {...dropZone('')}>
              <div className="admissions-card-head"><h3>Available</h3><span className="pill">{available.length}</span></div>
              <input type="search" aria-label="Search members" placeholder="Search name" value={search}
                onClick={event => event.stopPropagation()} onChange={event => setSearch(event.target.value)} />
              {available.map(member => chip(member, ''))}
              {available.length === 0 && <p className="muted">{members.length ? (query ? 'No match.' : 'Everyone is assigned.') : 'No team members yet.'}</p>}
            </article>
            {tasks.map(task => {
              const group = assignments.filter(item => item.taskId === task.id).map(item => ({ id: item.memberId, name: memberNames.get(item.memberId) }));
              return <article key={task.id} className={'panel admissions-task-card' + (picked ? ' is-target' : '')} aria-label={task.name} {...dropZone(task.id)}>
                <div className="admissions-card-head"><h3>{task.name}</h3><span className="pill">{group.length}</span></div>
                {group.map(member => chip(member, task.id))}
                {group.length === 0 && <p className="muted">Nobody yet</p>}
              </article>;
            })}
          </div>
        </>}
      </div>

      <div className={'admissions-board-footer' + (edit || status || error ? ' is-sticky' : '')}>
        {error ? <ErrorNote message={error} /> :
          (status || !canPublish) && <span className="muted admissions-board-note" role="status">{status || 'You can publish on the work date.'}</span>}
        <div className="admissions-board-actions">
          <button className="button secondary" type="button" disabled={locked} onClick={() => save(false)}>Save draft</button>
          <button className="button primary" type="button" disabled={locked || !canPublish} onClick={() => save(true)}>Publish</button>
        </div>
      </div>
    </section>

    <details className="panel stack">
      <summary>Copy or share schedule</summary>
      <div className="admissions-copy-inline">
        <label>Copy distribution from<input type="date" value={previousDay} onChange={event => { setError(''); setPreviousDay(event.target.value); }} /></label>
        <div className="admissions-actions">
          <button className="button secondary" type="button" disabled={!previousDay || !past.data || locked} onClick={copyPrevious}>Copy</button>
          <button className="button secondary" type="button" disabled={!assignments.length} onClick={copyWhatsApp}>Copy for WhatsApp</button>
        </div>
      </div>
      {past.error && <ErrorNote message={past.error} />}
    </details>
  </div>;
}
