import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, Clock3, Download, Headphones, MapPin, QrCode, Ticket } from 'lucide-react';
import { api, date, reservationRequestId, windowLabel } from './api.js';
import { CampusPhoto, ErrorNote, ErrorScreen, Hours, LoadingScreen, Section, serviceIcons, serviceNames, useData } from './components.jsx';

export function customerServicesPath(workspaceRole) {
  return workspaceRole ? '/admin/customer-services/' + workspaceRole : '/services';
}

function customerTicketsPath(workspaceRole) {
  return workspaceRole ? '/admin/customer-tickets/' + workspaceRole : '/tickets';
}

export function customerServicesLink(workspaceRole) {
  return workspaceRole ? '/staff/' + workspaceRole + '?view=services' : '/services';
}

export function customerTicketsLink(workspaceRole, id) {
  if (!workspaceRole) return id ? '/tickets/' + id : '/tickets';
  return '/staff/' + workspaceRole + '?view=tickets' + (id ? '&ticket=' + encodeURIComponent(id) : '');
}

function serviceLink(id, workspaceRole) {
  return workspaceRole ? '/staff/' + workspaceRole + '?service=' + encodeURIComponent(id) : '/services/' + id;
}

export function Services({ workspaceRole }) {
  const { data, error, reload } = useData(customerServicesPath(workspaceRole));
  return <div className="workspace service-detail-page">
    <header className="panel service-hub-head">
      <CampusPhoto caption={false} />
      <div className="service-hub-body">
        <div className="service-hub-title">
          <span className="icon-box"><QrCode size={22} /></span>
          <div>
            <h1>{workspaceRole ? (workspaceRole === 'student' ? 'Student services' : 'Applicant services') : 'Select Service'}</h1>
            <p className="intro">Choose an eligible MIU service to view its live queue and reserve an arrival window.</p>
          </div>
        </div>
        <div className="hero-meta service-hub-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </header>
    <Section title="Available services"><ErrorNote message={error} />
      {error && <button className="text-button" onClick={reload}>Retry loading services</button>}
      {!data && !error && <LoadingScreen label="Loading your page…" />}
      {workspaceRole && data?.length === 0 && <p>No services available for this role.</p>}
      <div className="service-list">{data?.map(service => {
        const Icon = serviceIcons[service.id] ?? Ticket;
        return <a className="account-card" key={service.id} data-service={service.id} href={serviceLink(service.id, workspaceRole)}>
          <span className="icon-box"><Icon /></span><span><strong>{service.name}</strong><small>{service.description}</small></span><ChevronRight size={18} />
        </a>;
      })}</div>
    </Section>
  </div>;
}

function TimeSlotPicker({ slots, value, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected = slots.find(slot => slot.start === value) || null;

  useEffect(() => {
    if (!open) return;
    function handleOutside(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    }
    function handleKey(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const morning = slots.filter(slot => Number(slot.start.slice(0, 2)) < 12);
  const afternoon = slots.filter(slot => Number(slot.start.slice(0, 2)) >= 12);

  function renderGroup(title, items) {
    if (!items.length) return null;
    return (
      <div className="time-picker-group">
        <span className="time-picker-group-label">{title}</span>
        <div className="time-picker-options">
          {items.map(slot => {
            const active = slot.start === value;
            return (
              <button
                key={slot.start}
                type="button"
                role="option"
                aria-selected={active}
                className="time-picker-option"
                onClick={() => {
                  onChange(slot.start);
                  setOpen(false);
                }}
              >
                <span className="time-picker-time">
                  {active && <Check size={14} />}
                  {windowLabel(slot.start, slot.end)}
                </span>
                <span className="time-picker-spots">{slot.remaining} left</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="booking-field time-picker" ref={rootRef}>
      <span className="booking-field-label">Available times</span>
      <button
        type="button"
        className="time-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled || !slots.length}
        onClick={() => setOpen(v => !v)}
      >
        <span className="time-picker-value">
          <Clock3 size={16} />
          {selected ? (
            <>
              <strong>{windowLabel(selected.start, selected.end)}</strong>
              <span className="time-picker-spots">{selected.remaining} left</span>
            </>
          ) : (
            <span className="muted">{slots.length ? 'Choose an arrival time' : 'No available times for this day'}</span>
          )}
        </span>
        <ChevronDown size={17} className="time-picker-chevron" />
      </button>
      {open && slots.length > 0 && (
        <div className="time-picker-menu" role="listbox" aria-label="Available arrival times">
          {renderGroup('Morning', morning)}
          {renderGroup('Afternoon', afternoon)}
        </div>
      )}
    </div>
  );
}

const cairoClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function currentCairoClock() {
  const parts = Object.fromEntries(cairoClock.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return {
    day: [parts.year, parts.month, parts.day].join('-'),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const slotMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function Booking({ service, showBooking, workspaceRole }) {
  const physical = !['online', 'unavailable'].includes(service.mode);
  const { data, error, reload } = useData(physical ? customerServicesPath(workspaceRole) + '/' + service.id : null, 10000);
  const [nowClock, setNowClock] = useState(currentCairoClock);
  const [education, setEducation] = useState('');
  const [selection, setSelection] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingReservation, setPendingReservation] = useState(null);
  const [chosenDay, setChosenDay] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setNowClock(currentCairoClock()), 15000);
    return () => clearInterval(timer);
  }, []);

  const openSlotsForDay = item => (item?.slots || []).filter(slot => {
    if (slot.remaining <= 0) return false;
    if (item.day === nowClock.day && slotMinutes(slot.start) < nowClock.minute) return false;
    return true;
  });

  const openDays = data?.bookingDays.filter(item => openSlotsForDay(item).length > 0) || [];
  const visibleDays = openDays.length ? openDays : (data?.bookingDays || []);
  const bookingDay = visibleDays.find(item => item.day === chosenDay) || visibleDays[0];
  const bookingState = bookingDay?.bookingState;
  const blockedForDay = bookingState?.status === 'active_exists';
  const slots = openSlotsForDay(bookingDay);
  const selectedSlot = selection?.day === bookingDay?.day && slots.some(slot => slot.start === selection?.start);
  const ServiceIcon = serviceIcons[service.id] ?? Ticket;
  async function book(event) {
    event.preventDefault();
    if (!selection || busy) return;
    const fields = new FormData(event.currentTarget);
    const reservation = pendingReservation || { ...selection, education, faculty: fields.get('faculty'), major: fields.get('major') };
    setPendingReservation(reservation);
    setBusy(true);
    setNotice('');
    try {
      const ticket = await api(customerServicesPath(workspaceRole) + '/' + service.id + '/reservations', 'POST', reservation);
      window.location.assign(customerTicketsLink(workspaceRole, ticket.id));
    } catch (error) {
      if (error.status >= 400 && error.status < 500) setPendingReservation(null);
      setNotice(error.message);
      reload();
    } finally { setBusy(false); }
  }

  return <div className="workspace service-detail-page">
    <a className="text-button back" href={customerServicesLink(workspaceRole)}><ArrowLeft size={17} /> Services</a>
    <header className="panel service-hub-head">
      <CampusPhoto caption={false} />
      <div className="service-hub-body">
        <div className="service-hub-title">
          <span className="icon-box">{ServiceIcon && <ServiceIcon size={22} />}</span>
          <div>
            <h1>{service.name}</h1>
            <p className="intro">{service.description}</p>
          </div>
        </div>
        {data && (
          <div className="hero-meta service-hub-meta">
            <span className="hero-meta-item"><span className="live-dot" aria-hidden="true" /> {error ? 'Updates paused' : 'Live queue'}</span>
            <span className="hero-meta-item"><Clock3 size={14} /> {windowLabel(data.settings.start, data.settings.end)} · Egypt</span>
          </div>
        )}
      </div>
    </header>
    <ErrorNote message={error} />
    {(service.instructions || service.onlineUrl || !physical) && <Section title={service.mode === 'unavailable' ? 'Temporarily unavailable' : 'Service instructions'}>
      <div className="panel stack">
        {service.instructions && <p>{service.instructions}</p>}
        {service.onlineUrl && service.mode !== 'unavailable' && <a className="button" href={service.onlineUrl}>Open official service</a>}
      </div>
    </Section>}
    {physical && (data ? (
      <div className="service-hub-grid">
        <section className="stack">
          <article className="panel queue-compact-card">
            <div className="queue-compact-top">
              <div>
                <span className="queue-compact-eyebrow">Now serving</span>
                {data.nowServing ? (
                  <strong>{data.nowServing}</strong>
                ) : (
                  <span className="queue-compact-idle">Queue not started yet</span>
                )}
              </div>
              <dl className="queue-compact-stats">
                <div><dt>Ahead</dt><dd>{data.peopleAhead}</dd></div>
                <div><dt>Est. wait</dt><dd>{data.estimatedMinutes} min</dd></div>
                <div><dt>{service.id === 'advising' ? 'Advisors' : 'Staff'}</dt><dd>{data.staffWorking ?? 0}</dd></div>
              </dl>
            </div>
            <p className="queue-compact-note"><Clock3 size={14} /> Wait time is a live estimate and updates as the queue moves.</p>
          </article>
        </section>

        <form className="panel stack booking-compact-card" onSubmit={book} aria-label={showBooking ? 'Reserve arrival window' : 'Book arrival window'}>
          <div className="booking-card-head">
            <h2>Reserve arrival window</h2>
            <span className="muted">{slots.length ? `${slots.length} windows open` : 'Full for selected day'}</span>
          </div>
          <div className="booking-field">
            <span className="booking-field-label">Arrival day</span>
            <div className="day-chip-row" role="group" aria-label="Arrival day">
              {visibleDays.map(({ day }) => {
                const activeDay = day === bookingDay.day;
                const parsed = new Date(day + 'T00:00:00Z');
                const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(parsed);
                const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(parsed);
                const label = day === data.day ? 'Today' : day === data.bookingDays[1]?.day ? 'Tomorrow' : weekday;
                return (
                  <button
                    key={day}
                    type="button"
                    className="day-chip"
                    aria-pressed={activeDay}
                    disabled={Boolean(pendingReservation)}
                    onClick={() => {
                      setChosenDay(day);
                      setSelection(null);
                      setNotice('');
                    }}
                  >
                    <strong>{label}</strong>
                    <small>{shortDate}</small>
                  </button>
                );
              })}
            </div>
          </div>
          {data.rooms && <div className="booking-field">
            <label htmlFor="education-select" className="booking-field-label">Educational system</label>
            <select id="education-select" className={'booking-select' + (!education ? ' is-placeholder' : '')}
              required disabled={Boolean(pendingReservation)} value={education} onChange={event => setEducation(event.target.value)}>
              <option value="">Select your educational system</option>
              {Object.keys(data.rooms).map(value => <option key={value}>{value}</option>)}
            </select>
          </div>}
          {service.routed && <div className="admissions-fields">
            <label>Faculty<input name="faculty" maxLength={100} /></label>
            <label>Major<input name="major" maxLength={100} /></label>
          </div>}
          {data.rooms && education && !service.routed && (
            <p className="pill"><MapPin size={15} /> Assigned room: {data.rooms[education]}</p>
          )}
          {bookingState?.status === 'rebook_missed' && (
            <p className="pill" role="status">
              Rebooking issues a new QR and marks {bookingState.label} ({windowLabel(bookingState.start, bookingState.end)}) as Replaced.
            </p>
          )}
          {blockedForDay && (
            <div className="booking-blocked-box" role="status">
              <p>{bookingState.reason}</p>
              <a className="button secondary" href={customerTicketsLink(workspaceRole, bookingState.ticketId)}><Ticket size={16} /> View ticket {bookingState.label}</a>
            </div>
          )}
          <TimeSlotPicker
            slots={slots}
            value={selectedSlot ? selection.start : ''}
            disabled={blockedForDay || Boolean(pendingReservation)}
            onChange={start => {
              setSelection({ start, day: bookingDay.day, requestId: reservationRequestId() });
              setNotice('');
            }}
          />
          <ErrorNote message={notice} />
          {workspaceRole && <p className="muted">This reservation will be made in your name using your Admin account.</p>}
          {pendingReservation ? (
            <button className="button primary booking-submit-btn" disabled={busy}>{busy ? 'Confirming…' : 'Retry confirmation'}</button>
          ) : (
            <button className="button primary booking-submit-btn" disabled={blockedForDay || !selectedSlot || Boolean(data.rooms && !education)}>
              {bookingState?.status === 'rebook_missed' ? 'Confirm new reservation' : 'Confirm reservation'}
            </button>
          )}
        </form>
      </div>
    ) : !error && <LoadingScreen label="Loading your page…" />)}
  </div>;
}

const statuses = { booked: 'Confirmed', checked_in: 'Checked in', called: 'Now serving', skipped: 'Waiting to return', completed: 'Completed', replaced: 'Replaced' };
const checkInClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
export function Tickets({ focused, workspaceRole }) {
  const { data, error } = useData(customerTicketsPath(workspaceRole), 10000);
  const [past, setPast] = useState(false);
  const active = focused ? data?.find(ticket => ticket.id === focused) : null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const isPastTicket = ticket => ticket.status === 'completed' || ticket.status === 'replaced' || ticket.day < today;
  const upcomingCount = data ? data.filter(ticket => !isPastTicket(ticket)).length : 0;
  const pastCount = data ? data.filter(ticket => isPastTicket(ticket)).length : 0;
  const visibleTickets = data?.filter(ticket => isPastTicket(ticket) === past);

  return <div className="workspace service-detail-page">
    {focused && <a className="text-button back" href={customerTicketsLink(workspaceRole)}><ArrowLeft size={17} /> My tickets</a>}
    <header className="panel service-hub-head">
      <CampusPhoto caption={false} />
      <div className="service-hub-body">
        <div className="service-hub-title">
          <span className="icon-box"><Ticket size={22} /></span>
          <div>
            <h1>{focused ? (active ? `${active.label} · ${(active.serviceName || serviceNames[active.service] || active.service)}` : 'Digital ticket') : 'My tickets'}</h1>
            <p className="intro">{focused ? 'Show your QR code to staff when you arrive on campus.' : 'Open a reservation to view its QR pass and live queue status.'}</p>
          </div>
        </div>
        {data && (
          <div className="hero-meta service-hub-meta">
            {focused && active ? <>
              <span className="hero-meta-item"><Clock3 size={14} /> {date(active.day)} · {windowLabel(active.start, active.end)}</span>
              <span className="hero-meta-item"><MapPin size={14} /> {active.room}</span>
            </> : <>
              <span className="hero-meta-item"><Ticket size={14} /> {upcomingCount} upcoming</span>
              <span className="hero-meta-item"><Clock3 size={14} /> {pastCount} past</span>
            </>}
          </div>
        )}
      </div>
    </header>
    <ErrorNote message={error} />
    {data && focused && !active && (
      <ErrorScreen
        compact
        variant="not_found"
        title="Ticket unavailable"
        message="This ticket could not be found or is no longer available."
        secondaryLabel="View my tickets"
        secondaryHref={customerTicketsLink(workspaceRole)}
      />
    )}
    {data?.length === 0 && !focused && <div className="panel empty"><Ticket size={28} /><h2>No reservations yet</h2><p className="muted">Reserve an arrival window to receive your digital MIU QR ticket.</p><a className="button primary" href={customerServicesLink(workspaceRole)}>Browse services</a></div>}
    {!focused && data?.length > 0 && <>
      <div className="ticket-tabs" aria-label="Ticket filter">
        <button type="button" aria-pressed={!past} onClick={() => setPast(false)}>Upcoming ({upcomingCount})</button>
        <button type="button" aria-pressed={past} onClick={() => setPast(true)}>Past ({pastCount})</button>
      </div>
      {visibleTickets.length === 0 && <div className="panel empty"><p className="muted">No {past ? 'past' : 'upcoming'} tickets.</p></div>}
      <div className="account-grid ticket-list">
        {visibleTickets.map(ticket => (
          <a className={`account-card ticket-summary-card is-${ticket.status}`} key={ticket.id} href={customerTicketsLink(workspaceRole, ticket.id)}>
            <div className="ticket-card-top">
              <strong className="ticket-card-code">{ticket.label}</strong>
              <span className="pill">{statuses[ticket.status]}</span>
            </div>
            <div className="ticket-card-body">
              <strong>{(ticket.serviceName || serviceNames[ticket.service] || ticket.service)}</strong>
              <span className="ticket-card-meta"><MapPin size={14} /> {ticket.room}</span>
              <span className="ticket-card-meta"><Clock3 size={14} /> {date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</span>
            </div>
            <span className="card-action">{ticket.status === 'replaced' || ticket.status === 'completed' ? 'View details' : 'Open QR pass'} <ChevronRight size={15} /></span>
          </a>
        ))}
      </div>
    </>}
    {active && (
      <div className="ticket-focus-grid">
        <div className="ticket panel">
          {active.status !== 'replaced' && <span className="ticket-check"><Check size={28} /></span>}
          <span className="pill">{statuses[active.status]}</span>
          <h2>{(active.serviceName || serviceNames[active.service] || active.service)}</h2>
          <strong className="ticket-number">{active.label}</strong>
          {active.status === 'replaced' ? (
            <p className="error" role="status">This ticket was replaced by a newer reservation and can no longer be used for check-in.</p>
          ) : (
            <div className="qr"><img src={'/api/tickets/' + active.id + '/qr'} alt={'Arrival verification QR for ticket ' + active.label} /></div>
          )}
          <Hours>{date(active.day)} · {windowLabel(active.start, active.end)}</Hours>
          <p className="hours"><MapPin size={17} />{active.room}</p>
          {active.checkedInAt && <p className="muted">Checked in at {checkInClock.format(new Date(active.checkedInAt))}{active.admittedLate ? ' (late arrival)' : ''}</p>}
          {active.status !== 'replaced' && (
            <a className="button primary" href={'/api/tickets/' + active.id + '/qr'} download={active.label + '-QR.png'}><Download size={17} /> Download QR</a>
          )}
        </div>
        {active.status !== 'replaced' && (
          <div className="stack">
            <article className="panel queue-compact-card">
              <div className="queue-compact-top">
                <div>
                  <span className="queue-compact-eyebrow">Now serving</span>
                  {active.nowServing ? <strong>{active.nowServing}</strong> : <span className="queue-compact-idle">Queue not started yet</span>}
                </div>
                <dl className="queue-compact-stats">
                  <div><dt>Ahead</dt><dd>{active.peopleAhead}</dd></div>
                  <div><dt>Est. wait</dt><dd>{active.estimatedMinutes} min</dd></div>
                  <div><dt>{active.service === 'advising' ? 'Advisors' : 'Staff'}</dt><dd>{active.staffWorking ?? 0}</dd></div>
                </dl>
              </div>
              <p className="queue-compact-note"><Clock3 size={14} /> Wait time is a live estimate and updates as the queue moves.</p>
            </article>
          </div>
        )}
      </div>
    )}
    {!data && !error && <LoadingScreen label="Loading your page…" />}
  </div>;
}

export function CustomerHome({ campusImage, workspaceRole }) {
  const { data: tickets, error: ticketError } = useData(customerTicketsPath(workspaceRole), 10000);
  const { data: services, error: serviceError } = useData(customerServicesPath(workspaceRole));
  const reservationList = useRef(null);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const active = (tickets || []).filter(ticket => ticket.status !== 'completed' && ticket.status !== 'replaced' && ticket.day >= today)
    .sort((a, b) => Number(b.status === 'called') - Number(a.status === 'called') ||
      (a.day + a.start).localeCompare(b.day + b.start));
  return <div className="workspace customer-home">
    {(!services || !tickets) && !ticketError && !serviceError && <LoadingScreen label="Loading your page…" />}
    <section className="customer-banner">
      <CampusPhoto url={campusImage} caption={false} />
      <div className="customer-banner-copy">
        <span className="hero-badge">MIU Smart Queue</span>
        <h1>Book your visit. <em>Track your turn.</em></h1>
        <p>Reserve an arrival window and keep your queue ticket ready.</p>
        <div className="hero-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </section>
    {workspaceRole && <p className="muted">{workspaceRole === 'student' ? 'Student' : 'Applicant'} services</p>}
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
          <div className="reservation-slide-main">
            <div className="reservation-slide-head">
              <strong>{ticket.label}</strong>
              <span className="pill">{statuses[ticket.status]}</span>
              <span className="reservation-slide-service">{(ticket.serviceName || serviceNames[ticket.service] || ticket.service)} · {ticket.room}</span>
            </div>
            <p className="reservation-slide-meta">
              <span>{date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</span>
              {ticket.status !== 'called' && <span>Est. wait {ticket.estimatedMinutes} min</span>}
            </p>
          </div>
          <a className="button secondary" href={customerTicketsLink(workspaceRole, ticket.id)}>View ticket <ChevronRight size={15} /></a>
        </article>)}
      </div>
    </section>}
    <Section title="Quick Services">
      <div className="quick-services">{services?.map(service => {
        const Icon = serviceIcons[service.id] ?? Ticket;
        return <a className="panel" data-service={service.id} href={serviceLink(service.id, workspaceRole)} key={service.id}><span className="icon-box"><Icon /></span>{service.name}</a>;
      })}</div>
    </Section>
    <a className="help-card" href="/help">
      <Headphones /><span><strong>Need Help?</strong><small>Booking and ticket help</small></span><ChevronRight />
    </a>
  </div>;
}
