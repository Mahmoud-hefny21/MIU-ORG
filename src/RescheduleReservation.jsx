import { useState } from 'react';
import { date } from './api.js';

export default function RescheduleReservation({ submit }) {
  const [ticket, setTicket] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  return <details className="panel stack">
    <summary>Change reservation day</summary>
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
      const day = new FormData(event.currentTarget).get('day');
      setBusy(true);
      try {
        const result = await submit('/operations/reschedule/' + ticket.id, 'PUT',
          { day, originalDay: ticket.day, originalStart: ticket.start });
        if (result) { setSaved(result); setTicket(null); }
      } finally { setBusy(false); }
    }}>
      <p><strong>{ticket.label} · {ticket.name}</strong> · {ticket.room} · {date(ticket.day)}</p>
      {ticket.days.length ? <>
        <label>New arrival day<select name="day" required defaultValue="">
          <option value="">Select an available day</option>
          {ticket.days.map(day => <option key={day} value={day}>{date(day)}</option>)}
        </select></label>
        <button type="submit" className="button primary" disabled={busy}>Save new day</button>
      </> : <p>No other days are available.</p>}
    </form>}
    {saved && <p role="status">{saved.label} moved to {date(saved.day)}.</p>}
  </details>;
}
