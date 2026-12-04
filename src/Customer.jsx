import { useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock3, Download, Headphones, MapPin, QrCode, Ticket } from 'lucide-react';
import { api, date, reservationRequestId, windowLabel } from './api.js';
import { CampusPhoto, ErrorNote, Hours, Metrics, Section, serviceIcons, serviceNames, useData } from './components.jsx';

export function Services() {
  const { data, error, reload } = useData('/services');
  return <div className="workspace">
    <h1>Select Service</h1>
    <Section title="Available services"><ErrorNote message={error} />
      {error && <button className="text-button" onClick={reload}>Retry loading services</button>}
      {!data && !error && <p role="status">Loading services…</p>}
      <div className="service-list">{data?.map(service => {
        const Icon = serviceIcons[service.id];
        return <a className="account-card" key={service.id} href={'/services/' + service.id}>
          <span className="icon-box"><Icon /></span><span><strong>{service.name}</strong><small>{service.description}</small></span><ChevronRight size={18} />
        </a>;
      })}</div>
    </Section>
  </div>;
}

export function Booking({ service, showBooking }) {
  const { data, error, reload } = useData('/services/' + service.id, 10000);
  const [education, setEducation] = useState('');
  const [selection, setSelection] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingReservation, setPendingReservation] = useState(null);
  const [chosenDay, setChosenDay] = useState('');
  const bookingDay = data?.bookingDays.find(item => item.day === chosenDay) || data?.bookingDays[0];
  const bookingState = bookingDay?.bookingState;
  const blockedForDay = bookingState?.status === 'active_exists';
  const slots = bookingDay?.slots.filter(slot => slot.remaining > 0) || [];
  const selectedSlot = selection?.day === bookingDay?.day && slots.some(slot => slot.start === selection?.start);
  async function book(event) {
    event.preventDefault();
    if (!selection || busy) return;
    const reservation = pendingReservation || { ...selection, education };
    setPendingReservation(reservation);
    setBusy(true);
    setNotice('');
    try {
      const ticket = await api('/services/' + service.id + '/reservations', 'POST', reservation);
      window.location.assign('/tickets/' + ticket.id);
    } catch (error) {
      if (error.status >= 400 && error.status < 500) setPendingReservation(null);
      setNotice(error.message);
      reload();
    } finally { setBusy(false); }
  }

  return <div className="workspace">
    <a className="text-button back" href={showBooking ? '/services/' + service.id : '/services'}><ArrowLeft size={17} /> {showBooking ? 'Live queue' : 'Services'}</a>
    <h1>{showBooking ? 'Reserve Time' : 'Live Queue'}</h1><p className="intro">{service.name}</p><ErrorNote message={error} />
    {data ? <>
      {showBooking ? <form className="panel stack" onSubmit={book}>
        <h2>Choose your arrival window</h2>
        <label>Arrival day
          <select value={bookingDay.day} disabled={Boolean(pendingReservation)} onChange={event => {
            setChosenDay(event.target.value);
            setSelection(null);
            setNotice('');
          }}>
            {data.bookingDays.map(({ day }) => <option key={day} value={day}>{day === data.day ? 'Today' : 'Tomorrow'}, {date(day)}</option>)}
          </select>
        </label>
        <Hours>Egypt time</Hours>
        {data.rooms && <label>Educational system
          <select required disabled={Boolean(pendingReservation)} value={education} onChange={event => setEducation(event.target.value)}>
            <option value="">Select your educational system</option>
            {Object.keys(data.rooms).map(value => <option key={value}>{value}</option>)}
          </select>
        </label>}
        <p className="hours"><MapPin size={17} />{data.rooms ? data.rooms[education] || 'Select your educational system for your room' : service.location}</p>
        {bookingState?.status === 'rebook_missed' && (
          <p className="pill" role="status">
            Rebooking will issue a new QR and mark {bookingState.label} ({windowLabel(bookingState.start, bookingState.end)}) as Replaced.
          </p>
        )}
        {blockedForDay && (
          <p className="error" role="status">
            {bookingState.reason}{' '}
            <a href={'/tickets/' + bookingState.ticketId}>View ticket {bookingState.label}</a>
          </p>
        )}
        <label>Available times
          <select value={selectedSlot ? selection.start : ''} disabled={blockedForDay || !slots.length || Boolean(pendingReservation)} onChange={event => {
            setSelection({ start: event.target.value, day: bookingDay.day, requestId: reservationRequestId() });
            setNotice('');
          }}>
            <option value="" disabled>{slots.length ? 'Choose an arrival time' : 'No available times for this day'}</option>
            {slots.map(slot => <option key={slot.start} value={slot.start}>{windowLabel(slot.start, slot.end)} · {slot.remaining} available</option>)}
          </select>
        </label>
        <ErrorNote message={notice} />
        {pendingReservation ? (
          <button className="button primary" disabled={busy}>{busy ? 'Confirming…' : 'Retry confirmation'}</button>
        ) : (
          <button className="button primary" disabled={blockedForDay || !selectedSlot || Boolean(data.rooms && !education)}>
            {bookingState?.status === 'rebook_missed' ? 'Confirm new reservation' : 'Confirm reservation'}
          </button>
        )}
      </form> : <>
        <section className="queue-display panel">
          <header><h2>{service.name} Queue</h2><span className="pill">{error ? 'Updates unavailable' : 'Live'}</span></header>
          <div><strong>{data.nowServing || '—'}</strong><span>Now serving</span></div>
        </section>
        <Section title="Queue status"><Metrics status={data} /><p className="muted">Wait times are estimates and update as the queue moves.</p></Section>
        <a className="button primary" href={'/services/' + service.id + '/book'}>Choose an arrival window</a>
      </>}
    </> : !error && <p>Loading queue…</p>}
  </div>;
}

const statuses = { booked: 'Confirmed', checked_in: 'Checked in', called: 'Now serving', completed: 'Completed', replaced: 'Replaced' };
const checkInClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
export function Tickets({ focused }) {
  const { data, error } = useData('/tickets', 10000);
  const [past, setPast] = useState(false);
  const active = focused ? data?.find(ticket => ticket.id === focused) : null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const visibleTickets = data?.filter(ticket => (ticket.status === 'completed' || ticket.status === 'replaced' || ticket.day < today) === past);
  return <div className="workspace">
    {focused && <a className="text-button back" href="/tickets"><ArrowLeft size={17} /> My tickets</a>}
    <h1>{focused ? 'Digital ticket' : 'My tickets'}</h1>
    <p className="intro">{focused ? 'Show your QR code to staff when you arrive.' : 'Open a reservation to see its QR code and queue status.'}</p>
    <ErrorNote message={error} />
    {data && focused && !active && <p className="error" role="alert">Ticket unavailable. <a href="/tickets">View my tickets</a></p>}
    {data?.length === 0 && !focused && <div className="panel empty"><Ticket /><h2>No reservations yet</h2><a className="button primary" href="/services">Browse services</a></div>}
    {!focused && data?.length > 0 && <>
      <div className="ticket-tabs" aria-label="Ticket filter">
        <button aria-pressed={!past} onClick={() => setPast(false)}>Upcoming</button>
        <button aria-pressed={past} onClick={() => setPast(true)}>Past</button>
      </div>
      {visibleTickets.length === 0 && <p className="panel">No {past ? 'past' : 'upcoming'} tickets.</p>}
      <div className="account-grid ticket-list">
      {visibleTickets.map(ticket => <a className="account-card" key={ticket.id} href={'/tickets/' + ticket.id}>
        <span className="icon-box"><Ticket /></span>
        <strong>{ticket.label} · {serviceNames[ticket.service]}</strong>
        <span>{date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</span>
        <span className="pill">{statuses[ticket.status]}</span>
      </a>)}
      </div>
    </>}
    {active && <>
      <div className="ticket panel">
        {active.status !== 'replaced' && <span className="ticket-check"><Check size={28} /></span>}
        <span className="pill">{statuses[active.status]}</span>
        <h2>{serviceNames[active.service]}</h2><strong className="ticket-number">{active.label}</strong>
        {active.status === 'replaced' ? (
          <p className="error" role="status">This ticket was replaced by a newer reservation and can no longer be used for check-in.</p>
        ) : (
          <div className="qr"><img src={'/api/tickets/' + active.id + '/qr'} alt={'Arrival verification QR for ticket ' + active.label} /></div>
        )}
        <Hours>{date(active.day)} · {windowLabel(active.start, active.end)}</Hours>
        <p className="hours"><MapPin size={17} />{active.room}</p>
        {active.checkedInAt && <p className="muted">Checked in at {checkInClock.format(new Date(active.checkedInAt))}{active.admittedLate ? ' (late arrival)' : ''}</p>}
        {active.status !== 'replaced' && <>
          <a className="button primary" href={'/api/tickets/' + active.id + '/qr'} download={active.label + '-QR.png'}><Download size={17} /> Download QR</a>
          <details><summary><QrCode size={16} /> Manual verification code</summary><code>{active.token}</code></details>
        </>}
      </div>
      {active.status !== 'replaced' && <Section title="Queue status"><Metrics status={active} /><p className="muted"><Clock3 size={15} /> Wait times are estimates.</p></Section>}
    </>}
    {!data && !error && <p>Loading tickets…</p>}
  </div>;
}

export function CustomerHome({ campusImage }) {
  const { data: tickets, error: ticketError } = useData('/tickets', 10000);
  const { data: services, error: serviceError } = useData('/services');
  const reservationList = useRef(null);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const active = (tickets || []).filter(ticket => ticket.status !== 'completed' && ticket.status !== 'replaced' && ticket.day >= today)
    .sort((a, b) => Number(b.status === 'called') - Number(a.status === 'called') ||
      (a.day + a.start).localeCompare(b.day + b.start));
  return <div className="workspace customer-home">
    <section className="customer-banner">
      <CampusPhoto url={campusImage} caption={false} />
      <div className="customer-banner-copy">
        <h1>Book your visit. <em>Track your turn.</em></h1>
        <p>Reserve an arrival window and keep your queue ticket ready.</p>
        <a className="button primary" href="/services">Browse services <ChevronRight size={16} /></a>
      </div>
    </section>
    <ErrorNote message={ticketError || serviceError} />
    {active.length > 0 && <section className="next-service" aria-labelledby="next-service-title">
      <div className="next-heading">
        <h2 id="next-service-title">Your Next Service</h2>
        {active.length > 1 && <div className="reservation-controls">
          <button type="button" aria-label="Previous reservation" onClick={() => reservationList.current.scrollBy(-reservationList.current.clientWidth, 0)}><ArrowLeft size={16} /></button>
          <button type="button" aria-label="Next reservation" onClick={() => reservationList.current.scrollBy(reservationList.current.clientWidth, 0)}><ChevronRight size={16} /></button>
        </div>}
      </div>
      <div className="reservation-list" ref={reservationList}>
        {active.map(ticket => <article className="reservation-slide" key={ticket.id}>
          <div className="next-heading"><strong>{ticket.label}</strong><span className="pill">{statuses[ticket.status]}</span></div>
          <p>{serviceNames[ticket.service]} · {ticket.room}</p>
          <p>{date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</p>
          {ticket.status !== 'called' && <p>Estimated wait {ticket.estimatedMinutes} min</p>}
          <a className="button secondary" href={'/tickets/' + ticket.id}>View ticket</a>
        </article>)}
      </div>
    </section>}
    <Section title="Quick Services">
      <div className="quick-services">{services?.map(service => {
        const Icon = serviceIcons[service.id];
        return <a className="panel" href={'/services/' + service.id} key={service.id}><span className="icon-box"><Icon /></span>{service.name}</a>;
      })}</div>
    </Section>
    <a className="help-card" href="/help">
      <Headphones /><span><strong>Need Help?</strong><small>Booking and ticket help</small></span><ChevronRight />
    </a>
  </div>;
}
