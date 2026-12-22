import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, Check, ChevronRight, Clock3, Download, Headphones, MapPin, QrCode, RotateCcw, Ticket, X, XCircle } from 'lucide-react';
import { api, date, reservationRequestId, time, windowLabel } from './api.js';
import { showSavedToast } from './toast.js';
import { roleLabels } from './role-labels.js';
import CustomerDetailsFields, { detailsComplete, detailsSummary } from './CustomerDetails.jsx';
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

// Applicants from the admission portal have no services to book until MIU accepts them.
export const servicesOpen = user => !user.decision || user.decision === 'accepted';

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
            <p className="intro">Choose an eligible MIU service to view its live queue and choose an arrival day.</p>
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

export function Booking({ service, showBooking, workspaceRole }) {
  const physical = !['online', 'unavailable'].includes(service.mode);
  const { data, error, reload } = useData(physical ? customerServicesPath(workspaceRole) + '/' + service.id : null, 10000);
  const [chosenEducation, setEducation] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingReservation, setPendingReservation] = useState(null);
  const [confirmChange, setConfirmChange] = useState(null);
  const [chosenDay, setChosenDay] = useState('');
  const { data: savedProfile } = useData(physical ? '/profile/details' : null);
  const [details, setDetails] = useState(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [note, setNote] = useState('');
  const [showExtras, setShowExtras] = useState(false);
  const needsId = savedProfile?.idRequired ?? true;
  const isRegistrar = service.id === 'registrar';
  const profile = details ?? savedProfile;
  // The educational system chosen on the first booking is saved and picked again next time.
  const education = chosenEducation || (data?.rooms && Object.hasOwn(data.rooms, savedProfile?.education ?? '') ? savedProfile.education : '');
  // The line of the room this student would be sent to (registrar rooms run separately), else the whole service.
  const queue = (education && data?.roomQueues?.[data.rooms?.[education]]) || data;
  const hasCompleteDetails = Boolean(profile && detailsComplete(profile, needsId));
  const showSummary = !editingDetails && hasCompleteDetails;

  const visibleDays = data?.bookingDays ?? [];
  const tomorrowDay = (() => {
    if (!data?.day) return '';
    const next = new Date(data.day + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    return next.toISOString().slice(0, 10);
  })();
  const bookingDay = visibleDays.find(item => item.day === chosenDay) || visibleDays[0];
  const bookingState = bookingDay?.bookingState;
  const blockedForDay = bookingState?.status === 'active_exists';
  const remaining = bookingDay?.remaining ?? 0;
  const ServiceIcon = serviceIcons[service.id] ?? Ticket;
  async function book(event) {
    event.preventDefault();
    if (!bookingDay || busy || (!pendingReservation && (blockedForDay || !remaining))) return;
    if (!profile) return;
    const { firstName, secondName, studentId, faculty, major } = profile;
    const reservation = pendingReservation || { day: bookingDay.day, requestId: reservationRequestId(), education,
      firstName, secondName, studentId, faculty, major,
      ...(purpose.trim() && { purpose: purpose.trim() }),
      ...(note.trim() && { note: note.trim() }) };
    if (!pendingReservation && bookingState?.status === 'change_day') {
      setConfirmChange({ ...reservation, replaceIds: bookingState.previous.map(ticket => ticket.id) });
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
      action="Confirm new date"
      backLabel="Keep current"
      rows={[
        { label: 'Service', value: service.name },
        { label: 'New date', value: date(confirmChange.day) },
      ]}
      onBack={() => setConfirmChange(null)}
      onConfirm={() => {
        setConfirmChange(null);
        saveReservation(confirmChange);
      }}
    >
      Your previous reservation will be replaced once this change is confirmed.
    </ReservationConfirmation>}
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
                {queue.nowServing ? (
                  <strong>{queue.nowServing}</strong>
                ) : (
                  <span className="queue-compact-idle">{data.closedToday ? 'Closed for today' : 'Queue not started yet'}</span>
                )}
              </div>
              <dl className="queue-compact-stats">
                <div><dt>Ahead of you</dt><dd>{queue.peopleAhead}</dd></div>
                <div><dt>Est. wait</dt><dd>{data.closedToday ? 'Closed' : queue.staffWorking || queue.nowServing ? queue.estimatedMinutes + ' min' : 'Pending'}</dd></div>
                <div><dt>{service.id === 'advising' ? 'Advisors' : 'Staff'}</dt><dd>{queue.staffWorking ?? 0}</dd></div>
              </dl>
            </div>
            <p className="queue-compact-note"><Clock3 size={14} /> {data.closedToday ? 'Open your ticket to see the estimate for your turn.'
              : 'If you book for today now. ' + (queue.notArrived ? queue.notArrived + ' of them booked but have not arrived yet.' : 'Everyone ahead has arrived.')}</p>
          </article>
        </section>

        <form className="panel stack booking-compact-card" onSubmit={book} aria-label={showBooking ? 'Reserve arrival day' : 'Book arrival day'}>
          <div className="booking-card-head">
            <h2>Reserve arrival day</h2>
            <span className="muted">{remaining ? remaining + ' places available' : 'Fully booked for selected day'}</span>
          </div>
          <div className="booking-field">
            <span className="booking-field-label">Arrival day</span>
            <div className="day-chip-row" role="group" aria-label="Arrival day">
              {visibleDays.map(({ day }) => {
                const activeDay = day === bookingDay.day;
                const parsed = new Date(day + 'T00:00:00Z');
                const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(parsed);
                const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(parsed);
                const label = day === data.day ? 'Today' : day === tomorrowDay ? 'Tomorrow' : weekday;
                return (
                  <button
                    key={day}
                    type="button"
                    className="day-chip"
                    aria-pressed={activeDay}
                    disabled={Boolean(pendingReservation)}
                    onClick={() => {
                      setChosenDay(day);
                      setNotice('');
                    }}
                  >
                    <strong>{label}</strong>
                    <small>{shortDate}</small>
                  </button>
                );
              })}
            </div>
            {data.closedToday && (
              <small className="booking-closed-hint">
                <Clock3 size={13} aria-hidden="true" /> Today ended &mdash; next available days shown.
              </small>
            )}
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
                {bookingState.room && (
                  <div className="booking-active-meta">
                      <span><MapPin size={14} aria-hidden="true" /> {bookingState.room}</span>
                  </div>
                )}
                <p className="booking-active-note">
                  {bookingState.ticketStatus === 'completed'
                    ? 'This visit is already completed for today.'
                    : ['checked_in', 'called', 'skipped'].includes(bookingState.ticketStatus)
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
            <div className="booking-field booking-details">
              {!profile ? <p className="muted">Loading your details…</p>
                : showSummary ? (
                  <div className="booking-details-bar">
                    <span className="booking-details-text">{detailsSummary(profile)}</span>
                    {!pendingReservation && (
                      <button type="button" className="text-button" onClick={() => setEditingDetails(true)}>Edit</button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="booking-details-head">
                      <span className="booking-field-label">Your details</span>
                      {hasCompleteDetails && !pendingReservation && (
                        <button type="button" className="text-button" onClick={() => setEditingDetails(false)}>Done</button>
                      )}
                    </div>
                    <CustomerDetailsFields profile={profile} needsId={needsId} onChange={setDetails} />
                    <small className="muted">Saved for future bookings.</small>
                  </>
                )}
              <label className="booking-purpose">
                <span>Visit purpose {!isRegistrar && <small className="muted">(optional)</small>}</span>
                <input value={purpose} maxLength={160} required={isRegistrar} disabled={Boolean(pendingReservation)}
                  placeholder="e.g. Document review"
                  onChange={event => setPurpose(event.target.value)} />
              </label>
              {showExtras ? (
                <label className="booking-purpose">
                  <span>Notes <small className="muted">(optional)</small></span>
                  <input value={note} maxLength={300} disabled={Boolean(pendingReservation)}
                    placeholder="Extra notes for staff"
                    onChange={event => setNote(event.target.value)} />
                </label>
              ) : !pendingReservation && (
                <button type="button" className="text-button booking-extras-toggle" onClick={() => setShowExtras(true)}>
                  + Add a note
                </button>
              )}
            </div>
            {data.rooms && education && !service.routed && (
              <p className="pill"><MapPin size={15} /> Assigned room: {data.rooms[education]}</p>
            )}
            {bookingState?.status === 'change_day' && <p className="booking-info-note">
              <CalendarDays size={14} aria-hidden="true" />
              <span>Replaces your previous booking
                {' (' + bookingState.previous.map(item => item.label + ' · ' + date(item.day)).join(', ') + ').'}</span>
            </p>}
            <ErrorNote message={notice} />
            {workspaceRole && (
              <p className="booking-info-note">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>Admin preview &mdash; booked under your account.</span>
              </p>
            )}
            {pendingReservation ? (
              <button className="button primary booking-submit-btn" disabled={busy}>{busy ? 'Confirming…' : 'Retry confirmation'}</button>
            ) : (
              <button className="button primary booking-submit-btn" disabled={!remaining || !hasCompleteDetails || Boolean(data.rooms && !education) || (isRegistrar && !purpose.trim())}>
                {bookingState?.status === 'change_day' ? 'Confirm date change' :
                  'Confirm reservation'}
              </button>
            )}
          </>}
        </form>
      </div>
    ) : !error && <LoadingScreen label="Loading your page…" />)}
  </div>;
}

function ticketWait(ticket, today) {
  if (ticket.test) return { value: 'Test at ' + time(ticket.start) };
  if (ticket.day > today) return { value: 'Visit day', detail: date(ticket.day) };
  if (ticket.status === 'called') return { value: 'Your turn', detail: ticket.room };
  if (ticket.status === 'skipped') return { value: 'On hold', detail: 'See an usher' };
  if (!ticket.staffWorking && !ticket.nowServing) return { value: 'Pending', detail: 'Waiting for staff' };
  if (ticket.peopleAhead === 0) {
    return ticket.status === 'checked_in'
      ? { value: 'Up next', detail: 'No one ahead' }
      : { value: 'No wait', detail: 'Check in on arrival' };
  }
  return { value: ticket.estimatedMinutes + ' min',
    detail: ticket.peopleAhead + ' ahead' + (ticket.notArrived ? ' · ' + ticket.notArrived + ' not arrived yet' : '') };
}

const statuses = { booked: 'Confirmed', checked_in: 'Checked in', called: 'Now serving', skipped: 'Waiting to return', completed: 'Completed', no_show: 'Missed (no show)', replaced: 'Replaced', cancelled: 'Cancelled' };
const inactive = ticket => ['replaced', 'cancelled'].includes(ticket.status);
const expiredBooking = (ticket, today) => ticket.status === 'booked' && (ticket.qrExpired || ticket.day < today);
const checkInClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', hour12: true });
export function Tickets({ focused: focusedId, workspaceRole, canBook = true }) {
  const { data, error, reload } = useData(customerTicketsPath(workspaceRole), 10000);
  const [past, setPast] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [dismissedTicket, setDismissedTicket] = useState(null);
  const focused = dismissedTicket?.id === focusedId ? null : focusedId;
  const active = focused ? data?.find(ticket => ticket.id === focused) : null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const focusedUnavailable = Boolean(active && !active.test && (active.status === 'cancelled' || expiredBooking(active, today)));
  const tickets = data?.filter(ticket => ticket.status !== 'cancelled' && !expiredBooking(ticket, today) &&
    !(dismissedTicket?.cancelled && dismissedTicket.id === ticket.id));
  const isPastTicket = ticket => ['completed', 'no_show'].includes(ticket.status) || inactive(ticket) || ticket.day < today;
  const hasArrivalPass = ticket => ticket.status === 'booked' && !expiredBooking(ticket, today);
  const closed = active && isPastTicket(active);
  const test = active?.test;
  const liveWait = active && ticketWait(active, today);
  const upcomingCount = tickets?.filter(ticket => !isPastTicket(ticket)).length ?? 0;
  const pastCount = (tickets?.length ?? 0) - upcomingCount;
  const visibleTickets = tickets?.filter(ticket => isPastTicket(ticket) === past);

  useEffect(() => {
    if (focusedUnavailable) window.location.replace(customerTicketsLink(workspaceRole));
  }, [focusedUnavailable, workspaceRole]);

  if (focusedUnavailable) return null;

  return <div className="workspace service-detail-page">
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
              <span className="hero-meta-item"><Clock3 size={14} /> {date(active.day)}{test && ' · ' + time(active.start)}</span>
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
    {tickets?.length === 0 && !focused && <div className="panel empty"><Ticket size={28} /><h2>No reservations to display</h2>{canBook
      ? <><p className="muted">Choose an arrival day to receive your digital MIU QR ticket.</p><a className="button primary" href={customerServicesLink(workspaceRole)}>Browse services</a></>
      : <p className="muted">Book your placement test in the admission portal.</p>}</div>}
    {!focused && tickets?.length > 0 && <>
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
              <span className="ticket-card-meta"><Clock3 size={14} /> {date(ticket.day)}{ticket.test && ' · ' + time(ticket.start)}</span>
            </div>
            <span className="card-action">{hasArrivalPass(ticket) ? 'Open QR pass' : 'View details'} <ChevronRight size={15} /></span>
          </a>
        ))}
      </div>
    </>}
    {active && (
      <div className={closed || test ? 'ticket-focus-grid is-single' : 'ticket-focus-grid'}>
        <div className={closed ? 'ticket panel is-inactive' : 'ticket panel'}>
          <div className={closed && active.status !== 'completed' ? 'ticket-pass-head is-inactive' : 'ticket-pass-head'}>
            <div className="ticket-pass-id">
              <span className="ticket-pass-service">{(active.serviceName || serviceNames[active.service] || active.service)}</span>
              <strong className={closed && active.status !== 'completed' ? 'ticket-pass-code is-inactive' : 'ticket-pass-code'}>{active.label}</strong>
              {active.studentId && <span className="ticket-pass-student">MIU ID {active.studentId}</span>}
              {test && <span className="ticket-pass-student">Applicant no. {test.applicantNumber}</span>}
            </div>
            <span className={closed ? 'pill is-muted' : 'pill ticket-pass-status'}>{statuses[active.status]}</span>
          </div>

          <div className="ticket-pass-body">
            {!hasArrivalPass(active) ? (
              <>
                <p className="ticket-inactive-note">
                  {test && active.status === 'cancelled' ? 'This test was cancelled and its QR no longer works. Open the admission portal to book another test.'
                    : active.status === 'replaced' ? 'This ticket was replaced by a newer reservation.'
                    : active.status === 'completed' ? 'Your visit is complete.'
                    : active.day < today ? 'This reservation has ended.' : test ? 'You are checked in for your test. MIU will announce the result in the admission portal.'
                    : 'Your arrival is recorded. Keep your ticket number ready.'}
                </p>
                <dl className="reservation-confirm-summary ticket-inactive-details">
                  <div><dt>Date</dt><dd>{date(active.day)}</dd></div>
                  <div><dt>Location</dt><dd>{active.room}</dd></div>
                  {active.checkedInAt && <div><dt>Checked in</dt><dd>{checkInClock.format(new Date(active.checkedInAt))}{active.admittedLate ? ' (late arrival)' : ''}</dd></div>}
                </dl>
                {closed && !test && <div className="ticket-actions">
                  <a className="button primary" href={serviceLink(active.service, workspaceRole)}>
                    <CalendarDays size={16} aria-hidden="true" /> Book a new day
                  </a>
                </div>}
              </>
            ) : (
              <>
                {active.checkInClosed && <p className="ticket-inactive-note">
                  Check-in is closed. No staff are on duty for this room.
                </p>}
                <div className="ticket-qr-stage">
                  <div className="qr"><img src={'/api/tickets/' + active.id + '/qr?v=' + encodeURIComponent(active.day)} alt={'Arrival verification QR for ticket ' + active.label} /></div>
                </div>
                <div className="ticket-pass-meta" aria-label="Reservation details">
                  <span className="is-date"><CalendarDays size={14} aria-hidden="true" /> {shortDate(active.day)}</span>
                  <span className="is-room" title={active.room}><MapPin size={14} aria-hidden="true" /> <span>{active.room}</span></span>
                  {active.checkedInAt && <span className="is-time"><Clock3 size={14} aria-hidden="true" /> Checked in {checkInClock.format(new Date(active.checkedInAt))}</span>}
                </div>
                {test && <dl className="reservation-confirm-summary ticket-visit-details">
                  <div><dt>Name</dt><dd>{[active.visit?.firstName, active.visit?.secondName].filter(Boolean).join(' ')}</dd></div>
                  <div><dt>Test</dt><dd>{test.type}</dd></div>
                  <div><dt>Time</dt><dd>{time(active.start)}</dd></div>
                  <div><dt>Booking no.</dt><dd>{test.bookingNumber}</dd></div>
                  {active.visit?.faculty && <div><dt>Faculty</dt><dd>{active.visit.faculty}</dd></div>}
                </dl>}
                {test?.instructions && <p className="ticket-inactive-note">{test.instructions}</p>}
                {!test && (active.visit?.faculty || active.visit?.purpose || active.note) && (
                  <dl className="reservation-confirm-summary ticket-visit-details">
                    {active.visit?.faculty && <div><dt>Faculty</dt><dd>{[active.visit.faculty, active.visit.major].filter(Boolean).join(' · ')}</dd></div>}
                    {active.visit?.purpose && <div><dt>Visit purpose</dt><dd>{active.visit.purpose}</dd></div>}
                    {active.note && <div><dt>Notes</dt><dd>{active.note}</dd></div>}
                  </dl>
                )}
                <div className={!test && active.status === 'booked' && active.day >= today ? 'ticket-actions is-split' : 'ticket-actions'}>
                  <a className="button primary" href={'/api/tickets/' + active.id + '/qr'} download={active.label + '-QR.png'}><Download size={15} /> Download QR</a>
                  {!test && active.status === 'booked' && active.day >= today && <button type="button" className="button secondary" disabled={cancelling}
                    onClick={() => setConfirmCancel(active)}>{cancelling ? 'Cancelling…' : 'Cancel'}</button>}
                </div>
                {test && <p className="ticket-inactive-note">To change or cancel your test, use the admission portal.</p>}
              </>
            )}
          </div>
        </div>
        {!closed && !test && (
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
                    {active.day > today ? '—' : active.nowServing || '—'}
                  </strong>
                  <small>
                    {active.status === 'called'
                      ? 'Your turn now'
                      : active.nowServing
                        ? `You: ${active.label}`
                        : active.day > today ? 'Starts on your visit day' : 'No ticket being served'}
                  </small>
                </div>

                <div className="ticket-live-box is-soft">
                  <span className="ticket-live-eyebrow">Estimated wait</span>
                  <strong className="ticket-live-big">{liveWait.value}</strong>
                  <small>{liveWait.detail}</small>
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
                      ? 'Stay nearby and watch for your ticket number. The estimate updates as the queue moves.'
                      : active.day > today
                        ? 'Live queue activates on your visit day.'
                        : 'Use the live estimate to plan your visit. Show your QR to an usher when you arrive to join the queue.'}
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
      ]}
      onBack={() => setConfirmCancel(null)}
      onConfirm={async () => {
        const target = confirmCancel;
        setConfirmCancel(null);
        setCancelling(true);
        setCancelError('');
        try {
          await api('/tickets/' + target.id + '/cancel', 'POST', { day: target.day, start: target.start });
          window.history.replaceState(window.history.state, '', customerTicketsLink(workspaceRole));
          setDismissedTicket({ id: target.id, cancelled: true });
          showSavedToast({
            title: `Ticket ${target.label} cancelled`,
            undoLabel: 'Undo',
            onUndo: async () => {
              try {
                await api('/tickets/' + target.id + '/restore', 'POST', {});
                setDismissedTicket({ id: target.id, cancelled: false });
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
      Your place for that day will be released and this ticket will no longer be valid.
    </ReservationConfirmation>}
    {!data && !error && <LoadingScreen label="Loading your page…" />}
  </div>;
}

// Where a new applicant stands until acceptance, from the admission portal's decision and their test tickets.
function AdmissionStage({ decision, tickets }) {
  // The test's own ticket card already says it all.
  if (decision === 'pending' && tickets.some(ticket => ticket.test && ticket.status === 'booked')) return null;
  const [title, text] = {
    documents_pending: ['You are accepted', 'Submit your documents in the admission portal. Then you can book your campus visit.'],
    rejected: ['Your application was updated', 'Open the admission portal to see your result.'],
  }[decision] ?? (tickets.some(ticket => ticket.test && ticket.status === 'checked_in') ? ['Waiting for your result', 'Registrar and Tuition Payment open after your final acceptance.']
      : tickets.some(ticket => ticket.test && ticket.status === 'cancelled') ? ['Placement test cancelled', 'Book another test in the admission portal.']
      : ['No upcoming test', 'Book your placement test in the admission portal.']);
  return <Section title="Your admission"><div className="panel stack"><strong>{title}</strong><p className="muted">{text}</p></div></Section>;
}

export function CustomerHome({ campusImage, workspaceRole, role = workspaceRole, decision }) {
  const { data: tickets, error: ticketError } = useData(customerTicketsPath(workspaceRole), 10000);
  const { data: services, error: serviceError } = useData(customerServicesPath(workspaceRole));
  const reservationList = useRef(null);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(new Date());
  const active = (tickets || []).filter(ticket => !(ticket.test && ['documents_pending', 'accepted'].includes(decision)) &&
    ticket.status !== 'completed' && !inactive(ticket) && ticket.day >= today && !expiredBooking(ticket, today))
    .sort((a, b) => Number(b.status === 'called') - Number(a.status === 'called') ||
      (a.day + a.start).localeCompare(b.day + b.start));
  return <div className="workspace customer-home">
    {(!services || !tickets) && !ticketError && !serviceError && <LoadingScreen label="Loading your page…" />}
    <section className="customer-banner">
      <CampusPhoto url={campusImage} caption={false} />
      <div className="customer-banner-copy">
        <span className="hero-badge">MIU Smart Queue</span>
        <h1>{roleLabels[role]} Dashboard</h1>
        <p>Choose an arrival day and keep your queue ticket ready.</p>
        <div className="hero-meta">
          <span className="hero-meta-item"><Clock3 size={14} /> 8:30 AM – 3:00 PM · Egypt time</span>
          <span className="hero-meta-item"><MapPin size={14} /> Misr International University</span>
        </div>
      </div>
    </section>
    <ErrorNote message={ticketError || serviceError} />
    {decision && decision !== 'accepted' && tickets && <AdmissionStage decision={decision}
      tickets={tickets.filter(ticket => !expiredBooking(ticket, today))} />}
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
            <span><MapPin size={13} aria-hidden="true" /> {[ticket.serviceName || serviceNames[ticket.service] || ticket.service, ticket.room]
              .filter((value, index, list) => value && (index === 0 || value.toLowerCase() !== list[0].toLowerCase()))
              .join(' · ')}</span>
            <span><Clock3 size={13} aria-hidden="true" /> {date(ticket.day)}</span>
            {ticket.day === today && <>
              {ticket.nowServing && <span>Now serving {ticket.nowServing}</span>}
              <span className="is-wait">{ticketWait(ticket, today).value}</span>
            </>}
          </div>
        </article>)}
      </div>
    </section>}
    {servicesOpen({ decision }) && <Section title="Quick Services">
      <div className="quick-services">{services?.map(service => {
        const Icon = serviceIcons[service.id] ?? Ticket;
        return <a className="panel" data-service={service.id} href={serviceLink(service.id, workspaceRole)} key={service.id}><span className="icon-box"><Icon /></span>{service.name}</a>;
      })}</div>
    </Section>}
    <a className="help-card" href="/help">
      <Headphones /><span><strong>Need Help?</strong><small>Booking and ticket help</small></span><ChevronRight />
    </a>
  </div>;
}
