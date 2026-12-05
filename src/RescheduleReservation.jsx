import { useState } from 'react';
import { date, windowLabel } from './api.js';

export default function RescheduleReservation({ submit }) {
  const [ticket, setTicket] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  return <details className="panel stack">
    <summary>Change reservation time</summary>
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      const code = new FormData(event.currentTarget).get('code');
      setTicket(null);
      setSaved(null);
      setBusy(true);
      try { setTicket(await submit('/operations/reschedule/lookup', 'POST', { code })); }
      finally { setBusy(false); }
    }}>
      <label>Ticket number or code<input name="code" maxLength={100} required /></label>
      <button type="submit" className="button secondary" disabled={busy}>Find reservation</button>
    </form>
    {ticket && <form className="stack" key={ticket.id} onSubmit={async event => {
      event.preventDefault();
      const [day, start] = new FormData(event.currentTarget).get('slot').split('|');
      setBusy(true);
      try {
        const result = await submit('/operations/reschedule/' + ticket.id, 'PUT',
          { day, start, originalDay: ticket.day, originalStart: ticket.start });
        if (result) { setSaved(result); setTicket(null); }
      } finally { setBusy(false); }
    }}>
      <p><strong>{ticket.label} · {ticket.name}</strong> · {ticket.room} · {date(ticket.day)} · {ticket.start}</p>
      {ticket.days.length ? <>
        <label>New arrival window<select name="slot" required defaultValue="">
          <option value="">Select an available time</option>
          {ticket.days.map(day => <optgroup label={date(day.day)} key={day.day}>
            {day.slots.map(slot => <option key={slot.start} value={day.day + '|' + slot.start}>{windowLabel(slot.start, slot.end)}</option>)}
          </optgroup>)}
        </select></label>
        <button type="submit" className="button primary" disabled={busy}>Save new time</button>
      </> : <p>No other arrival windows are available.</p>}
    </form>}
    {saved && <p role="status">{saved.label} moved to {date(saved.day)} at {saved.start}.</p>}
  </details>;
}
