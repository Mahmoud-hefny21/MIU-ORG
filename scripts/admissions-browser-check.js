import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';
import ExcelJS from 'exceljs';
import { admissionsFixture, fixtureDay } from './admissions-test-fixture.js';

const { chromium } = await import(process.env.ADMISSIONS_PLAYWRIGHT_MODULE || 'playwright');
const fixture = await admissionsFixture();
const browser = await chromium.launch({ ...(process.env.ADMISSIONS_BROWSER_CHANNEL && { channel: process.env.ADMISSIONS_BROWSER_CHANNEL }) });
const captures = process.env.ADMISSIONS_SCREENSHOTS_DIR
  ? pathToFileURL(resolve(process.env.ADMISSIONS_SCREENSHOTS_DIR) + sep)
  : new URL('../docs/screenshots/', import.meta.url);
await mkdir(captures, { recursive: true });
const errors = [];

async function call(username, path, body, method) {
  const response = await fixture.request(path, { cookie: await fixture.login(username), body, method });
  const result = await response.json();
  assert.ok(response.ok, path + ' ' + JSON.stringify(result));
  return result;
}

async function pageFor(username, mobile = false) {
  const viewport = mobile ? { width: 393, height: 852 } : { width: 1280, height: 850 };
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const [name, value] = (await fixture.login(username)).split('=');
  await context.addCookies([{ name, value, url: fixture.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-07-12T05:25:00Z'));
  return page;
}

async function noOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow');
}

try {
  const office = await pageFor('office');
  await office.goto(fixture.url + '/admissions');
  await office.getByRole('heading', { name: 'Admissions Office Dashboard', exact: true }).waitFor();
  await office.getByRole('button', { name: 'Teams & membership', exact: true }).click();
  await office.getByLabel('Team name', { exact: true }).fill('Campus team');
  await office.getByRole('button', { name: 'Create team', exact: true }).click();
  await office.getByText('Manage members', { exact: true }).click();
  await office.getByRole('heading', { name: 'Add member', exact: true }).waitFor();
  const officeData = await call('office', '/admissions');
  const scope = { teamId: officeData.teams[0].id, seasonId: officeData.seasons[0].id };

  const download = office.waitForEvent('download');
  await office.getByRole('button', { name: 'Download blank Excel template' }).click();
  assert.equal((await download).suggestedFilename(), 'miu-admissions-members.xlsx');
  await office.getByLabel('Upload completed Excel sheet').setInputFiles({ name: 'members.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await readFile(await (await download).path()) });
  await office.getByRole('button', { name: 'Preview import' }).click();
  await office.getByRole('alert').filter({ hasText: 'Provide 1 to 500 spreadsheet rows.' }).waitFor();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile(await (await download).path()));
  workbook.getWorksheet('Members').addRow(['Fixture imported usher', 'oob@miuegypt.edu.eg', '00009',
    'Pharmacy', 'Clinical', '', 'Junior', 4]);
  await office.getByLabel('Upload completed Excel sheet').setInputFiles({ name: 'filled-members.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await office.getByRole('button', { name: 'Preview import' }).click();
  await office.getByText(/Add · Fixture imported usher/).waitFor();
  await office.getByRole('button', { name: 'Confirm import' }).click();
  await office.getByRole('status').filter({ hasText: '1 memberships updated from 1 rows.' }).waitFor();
  assert.equal((await call('office', '/admissions')).memberships[0].studentId, '00009');

  const member = {};
  for (const [index, [name, role]] of [['leader', 'leader'], ['outside', 'senior'], ['inside', 'junior']].entries()) {
    member[name] = await call('office', '/admissions/memberships', { ...scope, name: 'Fixture ' + name, role, active: true,
      studentId: '000' + index, email: name + '@miuegypt.edu.eg', revision: 0 }, 'PUT');
  }
  const outside = await call('leader', '/admissions/tasks', { ...scope, name: 'Outside desk', capability: 'outside' });
  const inside = await call('leader', '/admissions/tasks', { ...scope, name: 'Room 007', capability: 'room_007' });
  await call('leader', '/admissions/batches', { ...scope, name: 'July batch', start: fixtureDay, end: '2026-07-23',
    members: [member.outside.id, member.inside.id], revision: 0 });

  const leader = await pageFor('leader', true);
  await leader.goto(fixture.url + '/admissions');
  const teamNavigation = leader.getByRole('navigation', { name: 'Admissions workspace' });
  await teamNavigation.waitFor();
  assert.equal(await teamNavigation.evaluate(nav => getComputedStyle(nav).position), 'fixed');
  assert.equal(await leader.locator('.customer-nav').isVisible(), false);
  await teamNavigation.getByRole('button', { name: 'Menu', exact: true }).click();
  await leader.getByRole('link', { name: 'Tickets', exact: true }).waitFor();
  const closeMenu = leader.getByRole('button', { name: 'Close menu', exact: true });
  assert.equal(await closeMenu.evaluate(node => node === document.activeElement), true);
  await leader.keyboard.press('Shift+Tab');
  assert.equal(await leader.getByRole('dialog', { name: 'Menu' }).evaluate(node => node.contains(document.activeElement)), true);
  await leader.keyboard.press('Escape');
  assert.equal(await teamNavigation.getByRole('button', { name: 'Menu', exact: true }).evaluate(node => node === document.activeElement), true);
  await teamNavigation.getByRole('button', { name: 'Updates', exact: true }).click();
  await teamNavigation.getByRole('button', { name: 'Today', exact: true }).click();
  const outsideTask = leader.getByRole('combobox', { name: 'Assign Fixture outside', exact: true });
  const insideTask = leader.getByRole('combobox', { name: 'Assign Fixture inside', exact: true });
  await outsideTask.selectOption(outside.id);
  await insideTask.selectOption(inside.id);
  await leader.evaluate(() => window.scrollTo(0, 0));
  assert.ok(await leader.getByRole('button', { name: 'Publish', exact: true }).evaluate(button => {
    const box = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }), 'Publish should stay reachable above the bottom navigation after assigning.');
  const outsideAssignment = page => page.getByRole('article', { name: 'Outside desk', exact: true })
    .getByText('Fixture outside', { exact: true });
  await leader.getByRole('button', { name: 'Remove Fixture outside', exact: true }).click();
  await outsideTask.selectOption(outside.id);
  // Setup is its own page in Menu now; an unsaved distribution must survive the trip there and back.
  await teamNavigation.getByRole('button', { name: 'Menu', exact: true }).click();
  await leader.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Tasks & batches', exact: true }).click();
  await teamNavigation.getByRole('button', { name: 'Today', exact: true }).click();
  await outsideAssignment(leader).waitFor();
  await leader.getByRole('button', { name: 'Save draft', exact: true }).click();
  await leader.getByText('Draft saved.', { exact: true }).waitFor();
  await leader.getByRole('button', { name: 'Publish', exact: true }).click();
  // Once published, the leader's Today folds the board to one line.
  await leader.getByRole('button', { name: 'Edit tasks', exact: true }).waitFor();
  const work = await call('leader', '/admissions/scheduling');
  assert.deepEqual(new Map(work.schedules[0].published.map(item => [item.memberId, item.taskId])),
    new Map([[member.outside.id, outside.id], [member.inside.id, inside.id]]));
  await leader.reload();
  await teamNavigation.getByRole('button', { name: 'Today', exact: true }).click();
  await leader.getByRole('button', { name: 'Edit tasks', exact: true }).click();
  await outsideAssignment(leader).waitFor();
  await noOverflow(leader);
  await leader.evaluate(() => window.scrollTo(0, 0));
  await leader.screenshot({ path: fileURLToPath(new URL('leader-mobile.png', captures)) });

  const desktopLeader = await pageFor('leader');
  await desktopLeader.goto(fixture.url + '/admissions');
  await desktopLeader.getByRole('button', { name: 'Edit tasks', exact: true }).click();
  const outsideCard = desktopLeader.getByRole('article', { name: 'Outside desk', exact: true });
  const insideCard = desktopLeader.getByRole('article', { name: 'Room 007', exact: true });
  async function moveMember(sourceCard, targetCard) {
    const source = sourceCard.getByText('Fixture outside', { exact: true });
    const dataTransfer = await desktopLeader.evaluateHandle(() => new DataTransfer());
    try {
      await source.dispatchEvent('dragstart', { dataTransfer });
      await targetCard.dispatchEvent('dragover', { dataTransfer });
      await targetCard.dispatchEvent('drop', { dataTransfer });
    } finally {
      await dataTransfer.dispose();
    }
  }
  await moveMember(outsideCard, insideCard);
  await insideCard.getByText('Fixture outside', { exact: true }).waitFor();
  await moveMember(insideCard, outsideCard);
  await outsideAssignment(desktopLeader).waitFor();
  await noOverflow(desktopLeader);

  await call('applicant', '/services/registrar/reservations', {
    requestId: randomUUID(), day: fixtureDay, start: '08:30', education: 'American',
  });
  const [reservation] = await call('applicant', '/tickets');
  const room = await pageFor('inside', true);
  await room.goto(fixture.url + '/admissions');
  await room.getByRole('heading', { name: 'Today', exact: true }).waitFor();
  // A room usher's Today opens straight on the room's handoffs, with no scanner.
  await room.getByRole('heading', { name: /handoffs$/ }).waitFor();
  assert.equal(await room.getByLabel('Ticket number or QR code').count(), 0);
  if (process.env.ADMISSIONS_SCREENSHOTS_DIR) {
    await room.screenshot({ path: fileURLToPath(new URL('usher-home-mobile.png', captures)), fullPage: true });
  }
  const outsidePage = await pageFor('outside', true);
  await outsidePage.goto(fixture.url + '/admissions');
  await outsidePage.getByRole('heading', { name: 'Verify a ticket', exact: true }).waitFor();
  const lookup = outsidePage.getByLabel('Ticket number or QR code');
  assert.ok((await lookup.boundingBox()).y < 600, 'The check-in field should appear near the top of the mobile screen.');
  await noOverflow(outsidePage);
  if (process.env.ADMISSIONS_SCREENSHOTS_DIR) {
    await outsidePage.screenshot({ path: fileURLToPath(new URL('outside-mobile.png', captures)), fullPage: true });
  }
  await lookup.fill('invalid-test-ticket');
  await lookup.press('Enter');
  await outsidePage.getByRole('alert').filter({ hasText: 'No MIU Smart Queue booking matched' }).waitFor();
  await lookup.fill(reservation.label);
  await lookup.press('Enter');
  await outsidePage.getByRole('button', { name: 'Confirm check-in · ' + reservation.label, exact: true }).waitFor();
  assert.equal((await call('applicant', '/tickets'))[0].status, 'booked');
  await outsidePage.getByRole('button', { name: 'Confirm check-in · ' + reservation.label, exact: true }).click();
  await outsidePage.getByRole('status').filter({ hasText: 'Checked in' }).waitFor();
  await outsidePage.getByText('Register walk-in', { exact: true }).click();
  await outsidePage.getByRole('heading', { name: 'Walk-in', exact: true }).waitFor();

  await room.reload();
  const handoff = room.locator('.registrar-handoff').filter({ hasText: reservation.label });
  await handoff.getByText('Fixture applicant', { exact: true }).waitFor();
  await room.getByRole('button', { name: 'Start preparation', exact: true }).click();
  await room.getByRole('button', { name: 'Mark ready for Registrar', exact: true }).click();
  await room.getByText('Ready for Registrar', { exact: true }).waitFor();
  await noOverflow(room);
  await room.evaluate(() => window.scrollTo(0, 0));
  await room.screenshot({ path: fileURLToPath(new URL('room-usher-mobile.png', captures)), fullPage: true });

  const staff = await pageFor('first');
  await staff.goto(fixture.url + '/staff/queues');
  await staff.getByRole('combobox', { name: 'Room', exact: true }).selectOption(reservation.room);
  await staff.getByRole('button', { name: 'Start serving', exact: true }).click();
  await staff.getByRole('button', { name: 'Call next', exact: true }).click();
  await staff.getByRole('article', { name: 'Current student' }).getByText(reservation.label, { exact: true }).waitFor();
  await noOverflow(staff);
  await staff.screenshot({ path: fileURLToPath(new URL('service-staff-desktop.png', captures)), fullPage: true });
  await staff.setViewportSize({ width: 393, height: 852 });
  await noOverflow(staff);

  await office.getByRole('button', { name: 'Overview', exact: true }).click();
  await office.getByRole('heading', { name: 'Campus team', exact: true }).waitFor();
  await noOverflow(office);
  await office.screenshot({ path: fileURLToPath(new URL('office-desktop.png', captures)), fullPage: true });
  await office.setViewportSize({ width: 393, height: 852 });
  const officeNav = office.getByRole('navigation', { name: 'Admissions workspace' });
  await officeNav.getByRole('button', { name: 'Menu', exact: true }).click();
  await office.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Reports', exact: true }).click();
  const [operationsExport] = await Promise.all([
    office.waitForEvent('download'),
    office.getByRole('button', { name: 'Export Excel', exact: true }).click(),
  ]);
  const operationsWorkbook = new ExcelJS.Workbook();
  await operationsWorkbook.xlsx.readFile(await operationsExport.path());
  for (const sheet of operationsWorkbook.worksheets) {
    assert.equal(sheet.getCell('A1').fill.fgColor.argb, 'FFA71D2D');
    assert.equal(sheet.views[0].state, 'frozen');
    assert.ok(sheet.autoFilter);
    assert.equal(sheet.getCell('A2').numFmt, 'yyyy-mm-dd');
  }
  await noOverflow(office);
  await officeNav.getByRole('button', { name: 'Overview', exact: true }).click();
  await office.getByRole('button', { name: 'Assign tasks', exact: true }).click();
  await office.getByRole('region', { name: 'Daily tasks', exact: true }).waitFor();
  if (process.env.ADMISSIONS_SCREENSHOTS_DIR) {
    const admin = await pageFor('admin');
    await admin.goto(fixture.url + '/staff/overview');
    await admin.getByRole('heading', { name: 'Administrator Dashboard', exact: true }).waitFor();
    await noOverflow(admin);
    await admin.screenshot({ path: fileURLToPath(new URL('admin-desktop.png', captures)), fullPage: true });
    await admin.setViewportSize({ width: 393, height: 852 });
    await noOverflow(admin);
    await admin.getByRole('button', { name: 'My account', exact: true }).click();
    const accountMenu = admin.getByRole('dialog', { name: 'Account menu' });
    await accountMenu.getByRole('button', { name: 'Live Operations', exact: true }).click();
    await accountMenu.getByRole('link', { name: 'Room 007 handoffs', exact: true }).click();
    await admin.getByRole('heading', { name: 'Room 007 handoffs', exact: true }).waitFor();
    await admin.getByRole('button', { name: 'My account', exact: true }).click();
    const operationsGroup = accountMenu.getByRole('button', { name: 'Live Operations', exact: true });
    if (await operationsGroup.getAttribute('aria-expanded') !== 'true') await operationsGroup.click();
    await accountMenu.getByRole('link', { name: 'Tuition Payment queue', exact: true }).click();
    await admin.getByRole('heading', { name: 'Tuition Payment queue', exact: true }).waitFor();
    await admin.getByRole('heading', { name: 'Tuition Payment', exact: true }).waitFor();
    assert.equal(await admin.getByRole('heading', { name: 'Academic Advising', exact: true }).count(), 0);
  }

  const applicant = await pageFor('applicant', true);
  await applicant.route('**/brand/**', route => route.abort());
  await applicant.goto(fixture.url + '/services/registrar/book');
  await applicant.getByRole('heading', { name: 'Reserve arrival day', exact: true }).waitFor();
  await applicant.locator('.top .brand-fallback').waitFor();
  await applicant.locator('.campus-photo img').waitFor({ state: 'detached' });
  await noOverflow(applicant);
  await applicant.screenshot({ path: fileURLToPath(new URL('booking-mobile.png', captures)), fullPage: true });
  await applicant.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  assert.equal(await applicant.locator('html').getAttribute('data-theme'), 'dark');
  await noOverflow(applicant);

  await room.context().setOffline(true);
  await room.getByText('Could not connect to the server. Try again.', { exact: true }).waitFor({ timeout: 16000 });
  await room.context().setOffline(false);
  await room.getByText('Could not connect to the server. Try again.', { exact: true }).waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('Admissions browser workflows passed on desktop and mobile, including task publication, worksheet validation, preparation, staff calls, reconnect and horizontal overflow checks.');
} finally {
  await browser.close();
  await fixture.close();
}
