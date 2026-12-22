import { useState } from 'react';
import { ErrorNote, LoadingScreen, Section, useData } from './components.jsx';
import { date } from './api.js';

function EventForm({ event, scope, members, submit, busy, onCreated }) {
  const [participants, setParticipants] = useState(event?.participants ?? []);
  const chosen = new Map(participants.map(item => [item.memberId, item.task]));
  function update(memberId, task) {
    setParticipants(previous => [...previous.filter(item => item.memberId !== memberId), ...(task === null ? [] : [{ memberId, task }])]);
  }
  return <form className="stack" onSubmit={async click => {
    click.preventDefault();
    const fields = Object.fromEntries(new FormData(click.currentTarget));
    const saved = await submit('/admissions/events', { ...scope, ...fields, id: event?.id, revision: event?.revision ?? 0,
      published: fields.published === 'on', participants });
    if (saved?.id && !event) onCreated(saved.id);
  }}>
    <label>Event name<input name="name" maxLength={100} defaultValue={event?.name} required /></label>
    <label>Location<input name="location" maxLength={140} defaultValue={event?.location} required /></label>
    <div className="admissions-fields">
      <label>Start date<input name="start" type="date" defaultValue={event?.start} required /></label>
      <label>End date<input name="end" type="date" defaultValue={event?.end} required /></label>
    </div>
    <fieldset><legend>Participants and tasks</legend>
      {members.map(member => <div className="admissions-fields" key={member.id}>
        <label className="admissions-checkbox"><input type="checkbox" checked={chosen.has(member.id)}
          onChange={change => update(member.id, change.target.checked ? '' : null)} /> {member.name}</label>
        {chosen.has(member.id) && <label>Task for {member.name}<input value={chosen.get(member.id)} maxLength={100}
          onChange={change => update(member.id, change.target.value)} /></label>}
      </div>)}
    </fieldset>
    <label className="admissions-checkbox"><input type="checkbox" name="published" defaultChecked={event?.published} /> Publish event and notify participants</label>
    <div className="admissions-actions">
      <button className="button primary" disabled={busy}>Save event</button>
    </div>
  </form>;
}

function EventAttendance({ event, members, submit, busy }) {
  const [day, setDay] = useState(event.start);
  const existing = event.attendanceDays.find(record => record.day === day);
  return <form className="panel stack" onSubmit={click => {
    click.preventDefault();
    submit('/admissions/events/attendance', { id: event.id, revision: event.revision, day,
      members: new FormData(click.currentTarget).getAll('member') });
  }}>
    <h3>Record event attendance</h3>
    <label>Work date<input type="date" value={day} min={event.start} max={event.end} onChange={change => setDay(change.target.value)} required /></label>
    <fieldset key={day + ':' + event.revision}><legend>Present participants</legend>
      {event.participants.map(participant => <label className="admissions-checkbox" key={participant.memberId}>
        <input type="checkbox" name="member" value={participant.memberId} defaultChecked={existing?.members.includes(participant.memberId)} />
        {' '}{members.find(member => member.id === participant.memberId)?.name ?? 'Former member'}
      </label>)}
    </fieldset>
    <div className="admissions-actions">
      <button className="button primary" disabled={busy}>Record attendance</button>
    </div>
  </form>;
}

export default function AdmissionsCommunications({ data, submit, busy, oversight = false }) {
  const { data: communication, error, reload } = useData('/admissions/communications', 10000);
  const [scopeKey, setScopeKey] = useState('');
  const [eventId, setEventId] = useState('');
  const scopes = data.managedScopes ?? data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
  const scope = scopes.find(item => item.teamId + ':' + item.seasonId === scopeKey) ?? scopes[0];
  const members = scope ? data.memberships.filter(member => member.teamId === scope.teamId && member.seasonId === scope.seasonId && member.active) : [];
  const events = scope ? communication?.events.filter(item => item.teamId === scope.teamId && item.seasonId === scope.seasonId) ?? [] : [];
  const chosen = events.find(event => event.id === eventId);
  const save = async (path, input) => {
    const saved = await submit(path, 'POST', input);
    if (saved) reload();
    return saved;
  };
  if (error) return <ErrorNote message={error} />;
  if (!communication) return <LoadingScreen compact />;
  return <>
    {communication.notices.length > 0 && <Section title="Updates">
      {communication.notices.some(item => !item.read) && <div className="admissions-actions">
        <button className="button secondary" disabled={busy}
          onClick={() => save('/admissions/notices/read', {})}>Mark all read</button>
      </div>}
      <div className="admissions-cards">
        {communication.notices.map(notice => <article className={'panel stack' + (notice.read ? '' : ' admissions-notice-unread')} key={notice.id}>
          <div className="admissions-card-head">
            <h3>{notice.title}</h3>
            {!notice.read && <span className="pill">New</span>}
          </div>
          <p>{notice.message}</p>
          <small className="muted">{date(notice.day)}</small>
        </article>)}
      </div>
    </Section>}
    {scopes.length > 1 && <div className="panel admissions-toolbar">
      <div className="admissions-toolbar-left">
        <label>Team and season<select value={scope.teamId + ':' + scope.seasonId} onChange={event => {
          setScopeKey(event.target.value); setEventId('');
        }}>
          {scopes.map(item => <option key={item.teamId + ':' + item.seasonId} value={item.teamId + ':' + item.seasonId}>
            {data.teams.find(team => team.id === item.teamId)?.name} / {data.seasons.find(season => season.id === item.seasonId)?.name}
          </option>)}
        </select></label>
      </div>
    </div>}
    <Section title="Events">
      {communication.events.length === 0 && <p className="muted">No events to show.</p>}
      {communication.events.length > 0 && <div className="admissions-cards">
        {communication.events.map(event => <article className="panel admissions-card" key={event.id}>
          <div className="admissions-card-head">
            <h3>{event.name}</h3>
            <span className="pill">{event.start === event.end ? date(event.start) : date(event.start) + ' → ' + date(event.end)}</span>
          </div>
          <p className="muted">{event.location}</p>
          {!scope && event.participants.some(participant => participant.task) && <p>{event.participants.map(item => item.task).filter(Boolean).join(', ')}</p>}
          {event.managed && event.published && !events.some(item => item.id === event.id) && <EventAttendance event={event}
            members={event.participants.map(participant => ({ id: participant.memberId, name: participant.name }))}
            submit={save} busy={busy} />}
        </article>)}
      </div>}
      {scope && <div className="stack">
        {events.length > 0 && <div className="panel admissions-toolbar">
          <div className="admissions-toolbar-left">
            <label>Event<select value={eventId} onChange={event => setEventId(event.target.value)}>
              <option value="">New event</option>{events.map(event => <option key={event.id} value={event.id}>{event.name}</option>)}
            </select></label>
          </div>
        </div>}
        <details className="panel stack">
          <summary>{chosen ? 'Edit ' + chosen.name : 'New event'}</summary>
          <EventForm key={(chosen?.id || scope.teamId + scope.seasonId) + ':' + chosen?.revision}
            event={chosen} scope={scope} members={members} submit={save} busy={busy} onCreated={setEventId} />
        </details>
        {chosen?.published && <EventAttendance event={chosen} members={members} submit={save} busy={busy} />}
      </div>}
    </Section>
    {communication.canPost && <Section title="Announcements">
      <div className="admissions-grid-2">
        <details className="panel stack">
          <summary>New announcement {oversight ? 'to leaders & assistants' : 'to your team'}</summary>
        <form className="stack" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const { all, ...fields } = Object.fromEntries(new FormData(form));
          if (await save('/admissions/announcements', { ...fields, ...(!all && scope) })) form.reset();
        }}>
          {oversight && scope && <label className="admissions-checkbox"><input type="checkbox" name="all" defaultChecked /> Send to leaders in each team’s latest season</label>}
          <label>Title<input name="title" maxLength={100} required /></label>
          <label>Message<textarea name="message" maxLength={1500} required /></label>
          <div className="admissions-actions">
            <button className="button primary" disabled={busy}>Publish announcement</button>
          </div>
        </form>
        </details>
        <div className="stack">
          {communication.announcements.length === 0 && <div className="panel admissions-card"><p className="muted">No announcements published yet.</p></div>}
          {communication.announcements.map(item => <article className="panel admissions-card" key={item.id}>
            <div className="admissions-card-head">
              <h3>{item.title}</h3>
              <span className="pill">{date(item.day)}</span>
            </div>
            <p>{item.message}</p>
          </article>)}
        </div>
      </div>
    </Section>}
  </>;
}
