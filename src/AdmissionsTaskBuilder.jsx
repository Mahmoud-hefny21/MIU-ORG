import { useState } from 'react';
import { Copy, RotateCcw, Share2, Shield, Sparkles, Users, X } from 'lucide-react';
import { ErrorNote, useData } from './components.jsx';
import { date } from './api.js';
import './admissions.css';

export const toolNames = { scan: 'Scan arrivals', walk_in: 'Walk-ins', desk: 'Desk control', room_007: 'Room 007', room_oob: 'Room OOB' };
export const toolLabel = tool => toolNames[tool] ?? tool.replace(/^room:/, '');

const shortRole = {
  leader: 'Leader',
  assistant: 'Assistant',
  senior_star: 'Senior ★',
  senior: 'Senior',
  junior: 'Junior',
};


// Daily distribution as a fast 2-panel control board: 1-click assign dropdown, tap-to-place, or drag-and-drop.
export default function TaskBuilder({ scope, day, members, tasks, schedule, expected, submit, busy, setup, canPublish, onShowAttendance }) {
  const [edit, setEdit] = useState(null);
  const [saved, setSaved] = useState(null);
  const [search, setSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all');
  const [picked, setPicked] = useState('');
  const [previousDay, setPreviousDay] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const past = useData(previousDay ? '/admissions/scheduling?day=' + previousDay : null);
  const latest = (saved?.revision ?? 0) > (schedule?.revision ?? 0) ? saved : schedule;
  const revision = latest?.revision ?? 0;
  const stale = edit !== null && edit.revision !== revision;
  const locked = busy || stale;

  const memberById = new Map(members.map(member => [member.id, member]));
  const memberNames = new Map(members.map(member => [member.id, member.name]));
  const taskIds = new Set(tasks.map(task => task.id));
  const draft = edit?.assignments ?? latest?.draft ?? [];
  const assignments = draft.filter(item => memberNames.has(item.memberId) && taskIds.has(item.taskId));
  const assigned = new Map(assignments.map(item => [item.memberId, item.taskId]));
  const expectedIds = new Set(expected);

  const unassignedMembers = members.filter(member => !assigned.has(member.id));
  const expectedUnassigned = unassignedMembers.filter(member => expectedIds.has(member.id)).length;

  const query = search.trim().toLowerCase();
  const available = unassignedMembers
    .filter(member => {
      if (rosterFilter === 'expected' && !expectedIds.has(member.id)) return false;
      if (!query) return true;
      const roleText = shortRole[member.role] ?? member.role ?? '';
      return member.name.toLowerCase().includes(query) || roleText.toLowerCase().includes(query);
    })
    .sort((first, second) => Number(expectedIds.has(second.id)) - Number(expectedIds.has(first.id)) || first.name.localeCompare(second.name));

  // Organize role cards: tool-enabled operational roles first, then general roles.
  const orderedTasks = [...tasks].sort((a, b) => (b.tools?.length ?? 0) - (a.tools?.length ?? 0) || a.name.localeCompare(b.name));

  const published = new Map((latest?.published ?? []).map(item => [item.memberId, item.taskId]));
  const isPublished = tasks.length > 0 && latest?.published && published.size === assigned.size &&
    assignments.every(item => published.get(item.memberId) === item.taskId);
  const state = tasks.length === 0 ? 'No tasks yet' : edit ? 'Unsaved changes' : isPublished ? 'Published' :
    latest?.published ? 'Changed since publishing' : latest ? 'Draft' : 'Not published';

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

  function memberChip(member, taskId) {
    const isPicked = picked === member.id;
    const roleTag = shortRole[member.role];
    return <div key={member.id} className={'admissions-task-member' + (isPicked ? ' is-picked' : '')} draggable={!locked}
      onDragStart={event => event.dataTransfer.setData('text/plain', member.id)}>
      <button type="button" className="admissions-chip-name" disabled={locked} aria-pressed={isPicked}
        onClick={event => { event.stopPropagation(); setPicked(isPicked ? '' : member.id); }}>
        <span className="admissions-chip-title">{member.name}</span>
        <span className="admissions-chip-meta">
          {roleTag && <span className="admissions-role-tag">{roleTag}</span>}
          {!taskId && expectedIds.has(member.id) && <span className="admissions-expected-tag">Expected</span>}
        </span>
      </button>
      {!taskId && orderedTasks.length > 0 && (
        <select
          className="admissions-quick-assign"
          aria-label={'Assign ' + member.name}
          value=""
          disabled={locked}
          onClick={event => event.stopPropagation()}
          onChange={event => { if (event.target.value) assign(member.id, event.target.value); }}
        >
          <option value="">Assign…</option>
          {orderedTasks.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
        </select>
      )}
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
    const lines = orderedTasks.map(task => [task.name, assignments.filter(item => item.taskId === task.id).map(item => memberNames.get(item.memberId))])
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
          <span className="admissions-board-eyebrow">Daily task assignment</span>
          <strong className="admissions-board-count" aria-live="polite">
            {assigned.size} of {members.length} assigned
          </strong>
          {expectedUnassigned > 0 && <small>{expectedUnassigned} expected not assigned yet</small>}
        </div>
        <div className="admissions-board-head-right">
          <span className="pill admissions-board-status">{state}</span>
          {assignments.length > 0 && (
            <button type="button" className="admissions-head-btn" onClick={copyWhatsApp}>
              <Share2 size={14} aria-hidden="true" /> WhatsApp
            </button>
          )}
          {assignments.length > 0 && !locked && (
            <button type="button" className="admissions-head-btn" onClick={() => change([], 'Cleared. Save or publish to apply.')}>
              <RotateCcw size={14} aria-hidden="true" /> Clear
            </button>
          )}
        </div>
      </div>

      <div className="admissions-board-body">
        {setup}
        {tasks.length === 0 ? (
          !setup && <p className="muted admissions-empty-inline">Ask a Team Leader or Assistant to add tasks for this team.</p>
        ) : <>
          {picked && (
            <p className="admissions-board-hint is-picking">
              <Sparkles size={14} aria-hidden="true" /> Tap any task card to place <strong>{memberNames.get(picked)}</strong>, or tap them again to cancel.
            </p>
          )}
          <div className="admissions-board-layout">
            <aside className={'panel admissions-task-card is-available admissions-roster-col' + (picked ? ' is-target' : '')} aria-label="Available" {...dropZone('')}>
              <div className="admissions-card-head">
                <h3><Users size={16} aria-hidden="true" /> Available</h3>
                <span className="pill">{unassignedMembers.length}</span>
              </div>
              <input type="search" aria-label="Search members" placeholder="Search name or role…" value={search}
                onClick={event => event.stopPropagation()} onChange={event => setSearch(event.target.value)} />
              {expected.length > 0 && (
                <div className="admissions-mini-filter" role="group" aria-label="Filter available members">
                  <button type="button" aria-pressed={rosterFilter === 'all'} onClick={event => { event.stopPropagation(); setRosterFilter('all'); }}>
                    All ({unassignedMembers.length})
                  </button>
                  <button type="button" aria-pressed={rosterFilter === 'expected'} onClick={event => { event.stopPropagation(); setRosterFilter('expected'); }}>
                    Expected ({expectedUnassigned})
                  </button>
                </div>
              )}
              <div className="admissions-roster-list">
                {available.map(member => memberChip(member, ''))}
                {available.length === 0 && (
                  <p className="muted admissions-empty-slot">
                    {members.length ? (query || rosterFilter === 'expected' ? 'No matching members.' : 'Everyone is assigned.') : 'No team members yet.'}
                  </p>
                )}
              </div>
            </aside>

            <div className="admissions-role-cards">
              {orderedTasks.map(task => {
                const group = assignments
                  .filter(item => item.taskId === task.id)
                  .map(item => memberById.get(item.memberId))
                  .filter(Boolean);
                const tools = task.tools ?? [];
                return <article key={task.id} className={'panel admissions-task-card' + (picked ? ' is-target' : '') + (tools.length ? ' has-tool' : '')}
                  aria-label={task.name} {...dropZone(task.id)}>
                  <div className="admissions-card-head">
                    <div className="admissions-role-head-copy">
                      <h3>{task.name}</h3>
                      {tools.map(tool => <span key={tool} className="admissions-tool-badge"><Shield size={11} aria-hidden="true" /> {toolLabel(tool)}</span>)}
                    </div>
                    <span className="pill">{group.length}</span>
                  </div>
                  <div className="admissions-role-members">
                    {group.map(member => memberChip(member, task.id))}
                    {group.length === 0 && <p className="muted admissions-empty-slot">Drop or assign members here</p>}
                  </div>
                </article>;
              })}
            </div>
          </div>
        </>}
      </div>

      {tasks.length > 0 && <div className={'admissions-board-footer' + (edit || status || error ? ' is-sticky' : '')}>
        {error ? <ErrorNote message={error} /> :
          (status || !canPublish) && <span className="muted admissions-board-note" role="status">{status || 'You can publish on the work date.'}</span>}
        <div className="admissions-board-actions">
          <button className="button secondary" type="button" disabled={locked} onClick={() => save(false)}>Save draft</button>
          <button className="button primary" type="button" disabled={locked || !canPublish} onClick={() => save(true)}>Publish</button>
        </div>
        {isPublished && !edit && assigned.size > 0 && <button type="button" className="text-button" onClick={onShowAttendance}>See who’s here</button>}
      </div>}
    </section>

    {tasks.length > 0 && <details className="panel stack">
      <summary>Copy from another day</summary>
      <div className="admissions-copy-inline">
        <label>Copy distribution from<input type="date" value={previousDay} onChange={event => { setError(''); setPreviousDay(event.target.value); }} /></label>
        <div className="admissions-actions">
          <button className="button secondary" type="button" disabled={!previousDay || !past.data || locked} onClick={copyPrevious}>
            <Copy size={15} aria-hidden="true" /> Copy schedule
          </button>
        </div>
      </div>
      {past.error && <ErrorNote message={past.error} />}
    </details>}
  </div>;
}
