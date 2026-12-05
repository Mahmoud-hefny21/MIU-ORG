import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, Check, ChevronDown, ChevronRight, Clock3, Download, Headphones, MapPin, QrCode, RotateCcw, Ticket, X, XCircle } from 'lucide-react';
import { api, date, reservationRequestId, windowLabel } from './api.js';
import { showSavedToast } from './toast.js';
import { CampusPhoto, ErrorNote, ErrorScreen, Hours, LoadingScreen, Section, serviceIcons, serviceNames, useData } from './components.jsx';

const shortDateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function shortDate(day) {
  if (!day) return '';
  const parsed = new Date(day + 'T12:00:00Z');
  return Number.isNaN(parsed.getTime()) ? date(day) : shortDateFmt.format(parsed);
}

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

function ReservationConfirmation({ title, variant = 'cancel', rows = [], children, action, backLabel = 'Go back', onBack, onConfirm }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  const HeaderIcon = variant === 'change' ? CalendarDays : AlertTriangle;
  return <dialog
    ref={dialog}
    className="reservation-confirmation"
    aria-labelledby="reservation-confirmation-title"
    onCancel={event => { event.preventDefault(); onBack(); }}
    onClick={event => { if (event.target === dialog.current) onBack(); }}
  >
    <div className="reservation-confirm-head">
      <div className="reservation-confirm-title">
        <span className="reservation-confirm-icon" aria-hidden="true"><HeaderIcon size={18} /></span>
        <h2 id="reservation-confirmation-title">{title}</h2>
      </div>
      <button type="button" className="mobile-menu-close" aria-label="Close" onClick={onBack}><X size={17} /></button>
    </div>
    <div className="reservation-confirm-body">
      {rows.length > 0 && (
        <dl className="reservation-confirm-summary">
          {rows.map(({ label, value, highlight }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={highlight ? 'is-highlight' : undefined}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p>{children}</p>
      <div className="reservation-confirm-actions">
        <button type="button" className="button secondary" autoFocus onClick={onBack}>{backLabel}</button>
        <button type="button" className="button primary" onClick={onConfirm}>{action}</button>
      </div>
    </div>
  </dialog>;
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
  const [confirmChange, setConfirmChange] = useState(null);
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
    if (!pendingReservation && ['change_day', 'rebook_missed'].includes(bookingState?.status)) {
      setConfirmChange(reservation);
      return;
    }
    await saveReservation(reservation);
  }
  async function saveReservation(reservation) {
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
    {confirmChange && <ReservationConfirmation
      variant="change"
      title="Change reservation?"
      action="Confirm new time"
      backLabel="Keep current"
      rows={[
        { label: 'Service', value: service.name },
        { label: 'New date', value: date(confirmChange.day) },
        { label: 'New time', value: (() => {
          const matched = slots.find(s => s.start === confirmChange.start);
          return matched ? windowLabel(matched.start, matched.end) : confirmChange.start;
        })(), highlight: true },
      ]}
      onBack={() => setConfirmChange(null)}
      onConfirm={() => {
        setConfirmChange(null);
        saveReservation(confirmChange);
      }}
    >
      Your previous reservation will be replaced once this change is confirmed.
    </ReservationConfirmation>}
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
          {blockedForDay ? (
            <div className="booking-active-ticket" role="status">
              <div className="booking-active-ticket-top">
                <div>
                  <span className="booking-active-eyebrow">Your ticket</span>
                  <strong className="booking-active-code">{bookingState.label}</strong>
                </div>
                <span className="pill">{statuses[bookingState.ticketStatus] || 'Confirmed'}</span>
              </div>
              <div className="booking-active-ticket-body">
                {(bookingState.start || bookingState.room) && (
                  <div className="booking-active-meta">
                    {bookingState.start && bookingState.end && (
                      <span><Clock3 size={14} aria-hidden="true" /> {windowLabel(bookingState.start, bookingState.end)}</span>
                    )}
                    {bookingState.room && (
                      <span><MapPin size={14} aria-hidden="true" /> {bookingState.room}</span>
                    )}
                  </div>
                )}
                <p className="booking-active-note">
                  {bookingState.ticketStatus === 'completed'
                    ? 'This visit is already completed for today.'
                    : bookingState.ticketStatus === 'checked_in' || bookingState.ticketStatus === 'called'
                      ? 'You are checked in. Open your ticket to track your turn.'
                      : 'You already have a reservation for this day. Open your QR pass or pick another day above.'}
                </p>
                <a className="button primary booking-submit-btn" href={customerTicketsLink(workspaceRole, bookingState.ticketId)}>
                  <Ticket size={16} aria-hidden="true" /> Open ticket {bookingState.label} <ChevronRight size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
          ) : <>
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
            {bookingState?.status === 'change_day' && <p className="muted">
              Confirming this date replaces your previous {bookingState.previous.length === 1 ? 'reservation' : 'reservations'} for this service
              {' (' + bookingState.previous.map(item => item.label + ' · ' + date(item.day)).join(', ') + ').'}
            </p>}
            <TimeSlotPicker
              slots={slots}
              value={selectedSlot ? selection.start : ''}
              disabled={Boolean(pendingReservation)}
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
              <button className="button primary booking-submit-btn" disabled={!selectedSlot || Boolean(data.rooms && !education)}>
                {bookingState?.status === 'change_day' ? 'Confirm date change' :
                  bookingState?.status === 'rebook_missed' ? 'Confirm new reservation' : 'Confirm reservation'}
              </button>
            )}
          </>}
        </form>
      </div>
    ) : !error && <LoadingScreen label="Loading your page…" />)}
  </div>;
}

const statuses = { booked: 'Confirmed', checked_in: 'Checked in', called: 'Now serving', skipped: 'Waiting to return', completed: 'Completed', replaced: 'Replaced', cancelled: 'Cancelled' };
const inactive = ticket => ['replaced', 'cancelled'].includes(ticket.status);
const checkInClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
export function Tickets({ focused, workspaceRole }) {
  const { data, error, reload } = useData(customerTicketsPath(workspaceRole), 10000);
  const [past, setPast] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const active = focused ? data?.find(ticket => ticket.id === focused) : null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const isPastTicket = ticket => ticket.status === 'completed' || inactive(ticket) || ticket.day < today;
  const hasArrivalPass = ticket => ticket.status === 'booked' && ticket.day >= today;
  const ticketStatus = ticket => ticket.status === 'booked' && ticket.day < today ? 'Expired' : statuses[ticket.status];
  const closed = active && isPastTicket(active);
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
    <ErrorNote message={error || cancelError} />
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
              <span className="pill">{ticketStatus(ticket)}</span>
            </div>
            <div className="ticket-card-body">
              <strong>{(ticket.serviceName || serviceNames[ticket.service] || ticket.service)}</strong>
              <span className="ticket-card-meta"><MapPin size={14} /> {ticket.room}</span>
              <span className="ticket-card-meta"><Clock3 size={14} /> {date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</span>
            </div>
            <span className="card-action">{hasArrivalPass(ticket) ? 'Open QR pass' : 'View details'} <ChevronRight size={15} /></span>
          </a>
        ))}
      </div>
    </>}
    {active && (
      <div className={closed ? 'ticket-focus-grid is-single' : 'ticket-focus-grid'}>
        <div className={closed ? 'ticket panel is-inactive' : 'ticket panel'}>
          <div className={closed && active.status !== 'completed' ? 'ticket-pass-head is-inactive' : 'ticket-pass-head'}>
            <div className="ticket-pass-id">
              <span className="ticket-pass-service">{(active.serviceName || serviceNames[active.service] || active.service)}</span>
              <strong className={closed && active.status !== 'completed' ? 'ticket-pass-code is-inactive' : 'ticket-pass-code'}>{active.label}</strong>
            </div>
            <span className={closed ? 'pill is-muted' : 'pill ticket-pass-status'}>{ticketStatus(active)}</span>
          </div>

          <div className="ticket-pass-body">
            {!hasArrivalPass(active) ? (
              <>
                <p className="ticket-inactive-note">
                  {active.status === 'cancelled'
                    ? 'This reservation was cancelled and its QR pass is no longer active.'
                    : active.status === 'replaced' ? 'This ticket was replaced by a newer reservation.'
                    : active.status === 'completed' ? 'Your visit is complete.'
                    : active.day < today ? 'This reservation has ended.' : 'Your arrival is recorded. Keep your ticket number ready.'}
                </p>
                <dl className="reservation-confirm-summary ticket-inactive-details">
                  <div><dt>Date</dt><dd>{date(active.day)}</dd></div>
                  <div><dt>Time</dt><dd>{windowLabel(active.start, active.end)}</dd></div>
                  <div><dt>Location</dt><dd>{active.room}</dd></div>
                  {active.checkedInAt && <div><dt>Checked in</dt><dd>{checkInClock.format(new Date(active.checkedInAt))}{active.admittedLate ? ' (late arrival)' : ''}</dd></div>}
                </dl>
                {closed && <div className="ticket-actions">
                  <a className="button primary" href={serviceLink(active.service, workspaceRole)}>
                    <CalendarDays size={16} aria-hidden="true" /> Book a new time
                  </a>
                </div>}
              </>
            ) : (
              <>
                <div className="ticket-qr-stage">
                  <div className="qr"><img src={'/api/tickets/' + active.id + '/qr?v=' + encodeURIComponent(active.day + '-' + active.start)} alt={'Arrival verification QR for ticket ' + active.label} /></div>
                </div>
                <div className="ticket-pass-meta" aria-label="Reservation details">
                  <span className="is-date"><CalendarDays size={14} aria-hidden="true" /> {shortDate(active.day)}</span>
                  <span className="is-room" title={active.room}><MapPin size={14} aria-hidden="true" /> <span>{active.room}</span></span>
                  <span className="is-time"><Clock3 size={14} aria-hidden="true" /> {windowLabel(active.start, active.end)}{active.checkedInAt ? ` · Checked in ${checkInClock.format(new Date(active.checkedInAt))}` : ''}</span>
                </div>
                <div className={active.status === 'booked' && active.day >= today ? 'ticket-actions is-split' : 'ticket-actions'}>
                  <a className="button primary" href={'/api/tickets/' + active.id + '/qr'} download={active.label + '-QR.png'}><Download size={15} /> Download QR</a>
                  {active.status === 'booked' && active.day >= today && <button type="button" className="button secondary" disabled={cancelling}
                    onClick={() => setConfirmCancel(active)}>{cancelling ? 'Cancelling…' : 'Cancel'}</button>}
                </div>
              </>
            )}
          </div>
        </div>
        {!closed && (
          <div className="stack">
            <article className="panel ticket-live-card" aria-label="Live queue tracker">
              <div className="ticket-live-head">
                <div className="ticket-live-title">
                  <span className="live-dot" aria-hidden="true" />
                  <h3>Live Queue</h3>
                </div>
                <span className={(active.staffWorking ?? 0) > 0 ? 'pill live-pill' : 'pill'}>
                  {active.staffWorking ?? 0} {active.service === 'advising' ? 'advisors' : 'staff'}
                </span>
              </div>

              <div className="ticket-live-hero">
                <div className={active.status === 'called' ? 'ticket-live-box is-called' : 'ticket-live-box is-burgundy'}>
                  <span className="ticket-live-eyebrow">Now serving</span>
                  <strong className="ticket-live-big">
                    {active.status === 'called' ? active.label : (active.nowServing || '—')}
                  </strong>
                  <small>
                    {active.status === 'called'
                      ? 'Your turn now'
                      : active.nowServing
                        ? `You: ${active.label}`
                        : 'Not started'}
                  </small>
                </div>

                <div className="ticket-live-box is-soft">
                  <span className="ticket-live-eyebrow">Est. wait</span>
                  <strong className="ticket-live-big">
                    {active.status === 'called'
                      ? 'Now'
                      : active.day > today
                        ? 'Visit day'
                        : active.estimatedMinutes > 0
                          ? `${active.estimatedMinutes} min`
                          : active.peopleAhead === 0 && active.status === 'checked_in'
                            ? 'Up next'
                            : '0 min'}
                  </strong>
                  <small>
                    {active.status === 'called'
                      ? active.room
                      : active.day > today
                        ? date(active.day)
                        : active.peopleAhead === 0
                          ? 'No one ahead'
                          : `${active.peopleAhead} ahead`}
                  </small>
                </div>
              </div>

              <ol className="ticket-progress" aria-label="Visit progress">
                <li className="is-done">
                  <span className="ticket-progress-dot"><Check size={11} aria-hidden="true" /></span>
                  <span>Booked</span>
                </li>
                <li className={active.status === 'booked' ? 'is-current' : 'is-done'}>
                  <span className="ticket-progress-dot">
                    {active.status === 'booked' ? '2' : <Check size={11} aria-hidden="true" />}
                  </span>
                  <span>Check-in</span>
                </li>
                <li className={active.status === 'called' ? 'is-current' : active.status === 'completed' ? 'is-done' : ''}>
                  <span className="ticket-progress-dot">
                    {active.status === 'completed' ? <Check size={11} aria-hidden="true" /> : '3'}
                  </span>
                  <span>Your turn</span>
                </li>
              </ol>

              <p className={active.status === 'called' ? 'ticket-live-hint is-called' : 'ticket-live-hint'}>
                <Clock3 size={14} aria-hidden="true" />
                <span>
                  {active.status === 'called'
                    ? `Please head to ${active.room} now.`
                    : active.status === 'checked_in'
                      ? 'Wait estimate updates automatically as tickets are called.'
                      : active.day > today
                        ? 'Live queue activates on your visit day.'
                        : 'Scan your QR pass with the usher on arrival to join the queue.'}
                </span>
              </p>
            </article>
          </div>
        )}
      </div>
    )}
    {confirmCancel && <ReservationConfirmation
      variant="cancel"
      title="Cancel reservation?"
      action="Yes, cancel"
      backLabel="Keep reservation"
      rows={[
        { label: 'Ticket', value: confirmCancel.label, highlight: true },
        { label: 'Date', value: date(confirmCancel.day) },
        { label: 'Time', value: windowLabel(confirmCancel.start, confirmCancel.end) },
      ]}
      onBack={() => setConfirmCancel(null)}
      onConfirm={async () => {
        const target = confirmCancel;
        setConfirmCancel(null);
        setCancelling(true);
        setCancelError('');
        try {
          await api('/tickets/' + target.id + '/cancel', 'POST', { day: target.day, start: target.start });
          showSavedToast({
            title: `Ticket ${target.label} cancelled`,
            undoLabel: 'Undo',
            onUndo: async () => {
              try {
                await api('/tickets/' + target.id + '/restore', 'POST', {});
                setCancelError('');
                reload();
                showSavedToast({ title: `Ticket ${target.label} restored` });
              } catch (error) {
                setCancelError(error.message);
                showSavedToast({ title: error.message || 'Could not restore reservation', variant: 'error' });
              }
            },
          });
        }
        catch (error) { setCancelError(error.message); }
        finally { reload(); setCancelling(false); }
      }}
    >
      Your arrival window will be released and this ticket will no longer be valid.
    </ReservationConfirmation>}
    {!data && !error && <LoadingScreen label="Loading your page…" />}
  </div>;
}

export function CustomerHome({ campusImage, workspaceRole }) {
  const { data: tickets, error: ticketError } = useData(customerTicketsPath(workspaceRole), 10000);
  const { data: services, error: serviceError } = useData(customerServicesPath(workspaceRole));
  const reservationList = useRef(null);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const active = (tickets || []).filter(ticket => ticket.status !== 'completed' && !inactive(ticket) && ticket.day >= today)
    .sort((a, b) => Number(b.status === 'called') - Number(a.status === 'called') ||
      (a.day + a.start).localeCompare(b.day + b.start));
  return <div className="workspace customer-home">
    {(!services || !tickets) && !ticketError && !serviceError && <LoadingScreen label="Loading your page…" />}
    <section className="customer-banner">
      <CampusPhoto url={campusImage} caption={false} />
      <div className="customer-banner-copy">
        <span className="hero-badge">{workspaceRole ? `MIU Smart Queue · ${workspaceRole === 'student' ? 'Student' : 'Applicant'}` : 'MIU Smart Queue'}</span>
        <h1>Book your visit. <em>Track your turn.</em></h1>
        <p>Reserve an arrival window and keep your queue ticket ready.</p>
        <div className="hero-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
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
          <div className="reservation-slide-top">
            <div className="reservation-slide-head">
              <strong>{ticket.label}</strong>
              <span className="pill">{statuses[ticket.status]}</span>
            </div>
            <a className="button secondary" href={customerTicketsLink(workspaceRole, ticket.id)}>View ticket <ChevronRight size={15} /></a>
          </div>
          <div className="reservation-slide-meta">
            <span><MapPin size={13} aria-hidden="true" /> {(ticket.serviceName || serviceNames[ticket.service] || ticket.service)} · {ticket.room}</span>
            <span><Clock3 size={13} aria-hidden="true" /> {date(ticket.day)} · {windowLabel(ticket.start, ticket.end)}</span>
            {ticket.day === today && ticket.status !== 'called' && (
              <span className="is-wait">Est. {ticket.estimatedMinutes} min</span>
            )}
          </div>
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
