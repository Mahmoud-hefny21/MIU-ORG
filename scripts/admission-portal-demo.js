// Demo only: the site on in-memory data plus a pretend admission portal that calls it the way MIU's portal would.
// It never reads .env, so the real database is not touched. Everything is lost when it stops.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { admissionsFixture } from './admissions-test-fixture.js';
import { cairoNow } from '../server/queue.js';
import { date, time } from '../src/api.js';
import { faculties } from '../src/miu-id.js';

const key = randomBytes(32).toString('hex');
const site = await admissionsFixture(5180, { clock: cairoNow, env: { ADMISSION_PORTAL_KEY: key } });
const portalPort = 5181;
const bookings = new Map();
let nextNumber = 1001;

const escape = value => String(value).replace(/[&<>"']/g, character => '&#' + character.charCodeAt(0) + ';');
const options = values => values.map(value => `<option>${escape(value)}</option>`).join('');

async function callSite(method, path, body) {
  const response = await fetch(site.url + '/api/portal' + path, {
    method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

// The site's own stylesheet, so the demo always looks like the site.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const stylesheet = /href="(\/assets\/[^"]+\.css)"/.exec(await readFile(dist + 'index.html', 'utf8'))[1];
const documents = ['Birth certificate', 'National ID or passport copy', 'High school certificate', 'Proof of 12 years of schooling'];
const decisions = { pending: 'Test booked', documents_pending: 'Accepted · documents needed', accepted: 'Accepted', rejected: 'Not accepted' };

function bookingCard(booking) {
  const { bookingNumber, decision } = booking;
  const action = (name, label, style = 'secondary', fields = '') => `<form class="stack" method="post" action="/${name}/${bookingNumber}">${fields}<button class="button ${style}">${label}</button></form>`;
  const steps = {
    pending: () => action('open', 'View your test QR', 'primary') + (booking.status === 'cancelled' ? '' : `<details><summary>Change or cancel the test</summary><div class="stack">
      ${action('move', 'Reschedule', 'secondary', `<div class="admissions-fields"><label>New date<input type="date" name="date" value="${booking.date}" required></label>
        <label>New time<input type="time" name="time" value="${booking.time}" required></label></div>`)}
      ${action('cancel', 'Cancel test')}</div></details>`),
    documents_pending: () => `<p>You are accepted. Submit these documents to book your campus visit.</p>` + action('documents', 'Submit documents', 'primary',
      documents.map(name => `<label class="admissions-checkbox"><input type="checkbox" required> ${name}</label>`).join('')),
    accepted: () => '<p>Your documents are received. Choose a day for your campus visit.</p>' + action('visit', 'Book your visit now', 'primary'),
    rejected: () => '<p>Your application was not accepted.</p>',
  };
  const rows = [['Applicant no.', booking.applicantNumber], ['Test', booking.testType], ['Date', date(booking.date)], ['Time', time(booking.time)], ['Room', booking.room]];
  return `<article class="panel stack"><div class="admin-booking-top"><h3>${escape(booking.name)}</h3><span class="pill">${booking.status === 'cancelled' ? 'Test cancelled' : decisions[decision]}</span></div>
    <dl class="reservation-confirm-summary">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    ${steps[decision]()}
    ${decision === 'pending' ? `<div class="demo-staff"><small class="muted">Demo only: act as MIU</small><div class="admissions-actions">${action('documents_pending', 'MIU: accept')}${action('rejected', 'MIU: reject')}</div></div>` : ''}
  </article>`;
}

function page(error = '') {
  const cards = [...bookings.values()].reverse().map(bookingCard).join('');
  return `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Demo admission portal</title>
    <link rel="stylesheet" href="${stylesheet}"><style>.demo-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:20px;align-items:start}.demo-staff{border-top:1px solid var(--line);padding-top:12px}.demo-note{margin:18px 0}</style></head>
    <body><header class="top"><div class="shell top-inner"><a class="brand" href="/" aria-label="Demo admission portal"><img src="${site.url}/brand/miu-logo-color.webp" alt=""></a>
      <div class="top-actions"><a class="button secondary" href="/usher">Usher scan page</a></div></div></header>
    <main class="shell"><p class="booking-info-note demo-note"><span><strong>DEMO. This is not MIU's admission portal.</strong> Use made-up names. No payment is taken and no files are uploaded. Open the usher page in a private window, because it signs in as staff.</span></p>
    <div class="workspace service-detail-page"><header class="panel service-hub-head"><div class="campus-photo"><img src="${site.url}/brand/miu-campus-wide.png" alt="Misr International University campus"></div>
      <div class="service-hub-body"><div class="service-hub-title"><div><h1>Admission Portal</h1><p class="intro">Book your placement test and follow your application.</p></div></div></div></header>
    ${error && `<p class="error" role="alert">${escape(error)}</p>`}
    <div class="demo-grid"><section class="section"><h2>Book a placement test</h2><form class="panel stack" method="post" action="/book"><div class="admissions-fields">
      <label>Name<input name="name" value="Ahmed Ali" maxlength="120" required></label>
      <label>Faculty<select name="faculty">${options(faculties.map(item => item.name))}</select></label>
      <label>Test<select name="testType">${options(['English Placement Test', 'Engineering Aptitude Test'])}</select></label>
      <label>Room<input name="room" value="Placement Test Hall" maxlength="100" required></label>
      <label>Date<input type="date" name="date" value="${cairoNow().day}" min="${cairoNow().day}" required></label>
      <label>Time<input type="time" name="time" value="23:30" required></label></div>
      <button class="button primary">Pretend to pay and confirm booking</button></form></section>
    <section class="section"><h2>My applications</h2><div class="stack">${cards || '<p class="panel">No bookings yet.</p>'}</div></section></div></div></main></body></html>`;
}

const portal = express();
portal.use(express.urlencoded({ extended: false }));
portal.use(express.static(dist, { index: false }));
portal.get('/', (req, res) => res.send(page()));
portal.get('/usher', async (req, res) => {
  // Cookies ignore the port, so this session also works on the site.
  res.set('Set-Cookie', await site.login('admin') + '; Path=/; HttpOnly; SameSite=Lax').redirect(site.url + '/staff/arrivals');
});
portal.post('/book', async (req, res) => {
  const { name, faculty, testType, date, time, room } = req.body;
  const number = String(nextNumber++);
  const booking = { bookingNumber: 'B' + number, applicantNumber: '27' + number, name, faculty, testType, date, time, room, status: 'confirmed' };
  await callSite('PUT', '/bookings/' + booking.bookingNumber, booking);
  bookings.set(booking.bookingNumber, { ...booking, decision: 'pending' });
  res.redirect('/');
});
portal.post('/:action/:number', async (req, res) => {
  const booking = bookings.get(req.params.number);
  if (!booking) throw new Error('Booking not found.');
  const { action } = req.params;
  const path = '/bookings/' + booking.bookingNumber;
  if (action === 'open' || action === 'visit') {
    const { url } = await callSite('POST', '/sign-in-links', { bookingNumber: booking.bookingNumber, page: action === 'visit' ? 'visit' : 'ticket' });
    return res.redirect(url);
  }
  if (action === 'move' || action === 'cancel') {
    const changed = action === 'cancel' ? { ...booking, status: 'cancelled' } : { ...booking, date: req.body.date, time: req.body.time, status: 'confirmed' };
    await callSite('PUT', path, changed);
    bookings.set(booking.bookingNumber, changed);
  } else {
    const decision = action === 'documents' ? 'accepted' : action;
    await callSite('PUT', '/applicants/' + booking.applicantNumber + '/decision', { decision });
    booking.decision = decision;
  }
  res.redirect('/');
});
portal.use((error, req, res, next) => res.status(400).send(page(error.message)));
portal.listen(portalPort, '127.0.0.1', () => console.log('Demo admission portal: http://127.0.0.1:' + portalPort + '\nYour website:          ' + site.url));
