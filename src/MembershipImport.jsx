import { useState } from 'react';
import { api, downloadExcel } from './api.js';
import { ErrorNote, Section } from './components.jsx';

const columns = ['Full name', 'MIU email', 'Student ID', 'Faculty', 'Major', 'Phone', 'Role', 'Team', 'Season', 'Status'];
const annualColumns = [...columns, 'Study year', 'Senior stars'];
const blankColumns = [...columns.slice(0, 7), 'Study year'];

async function readMembers(file) {
  if (!file?.size || file.size > 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx')) {
    throw new Error('Choose an Excel .xlsx file up to 1 MB.');
  }
  const ExcelJS = await import('exceljs/dist/exceljs.min.js');
  const workbook = new ExcelJS.default.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.getWorksheet('Members');
  const fields = [blankColumns, columns, annualColumns].find(items => items.length === sheet?.actualColumnCount);
  if (!sheet || sheet.actualRowCount > 501 || sheet.rowCount > 501 ||
    !fields || !fields.every((column, index) => sheet.getCell(1, index + 1).value === column)) {
    throw new Error('Use the Members template with up to 500 entries.');
  }
  const rows = [];
  for (let number = 2; number <= sheet.rowCount; number++) {
    const row = fields.map((field, index) => {
      let value = sheet.getCell(number, index + 1).value;
      if (value == null) return '';
      // Excel turns typed emails into hyperlinks and styled text into rich text; read their plain text.
      if (typeof value === 'object' && typeof value.text === 'string') value = value.text;
      else if (typeof value === 'object' && Array.isArray(value.richText)) value = value.richText.map(part => part.text).join('');
      if (['Study year', 'Senior stars'].includes(field) && Number.isInteger(value)) return String(value);
      if (typeof value === 'string' && value.length <= 190) return value;
      throw new Error('Row ' + number + ' contains a formula or a non-text value. Format student IDs and phones as text.');
    });
    rows.push(row);
  }
  return rows;
}

export default function MembershipImport({ data, reload }) {
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scopes = data.managedScopes ?? data.teams.flatMap(team => data.seasons.map(season => ({ teamId: team.id, seasonId: season.id })));
  if (!scopes.length) return null;

  async function run(work) {
    setBusy(true);
    setError('');
    try { await work(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <Section title="Excel membership import">
    <form className="panel admissions-card" onChange={() => { setPreview(null); setResult(''); }} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const [teamId, seasonId] = form.get('scope').split(':');
      const renewalYear = form.get('annual') ? Number(data.day.slice(0, 4)) : undefined;
      run(async () => {
        setPreview(null);
        setResult('');
        const rows = await readMembers(form.get('file'));
        setPreview({ ...await api('/admissions/import/preview', 'POST', { teamId, seasonId, rows, renewalYear }), annual: Boolean(renewalYear) });
      });
    }}>
      <div className="admissions-card-head">
        <h3>Bulk roster upload</h3>
        <button type="button" className="button secondary" disabled={busy} onClick={() =>
          run(() => downloadExcel('/admissions/import/template'))}>Download blank Excel template</button>
      </div>
      <p className="muted">Fill in the Members sheet and upload it here. The selected roster supplies the team and period.</p>
      <div className="admissions-fields">
        <label>Team and season<select name="scope" disabled={busy}>
          {scopes.map(({ teamId, seasonId }) => <option key={teamId + ':' + seasonId} value={teamId + ':' + seasonId}>
            {data.teams.find(team => team.id === teamId)?.name} / {data.seasons.find(season => season.id === seasonId)?.name}
          </option>)}
        </select></label>
        <label>Upload completed Excel sheet<input name="file" type="file" accept=".xlsx" disabled={busy} required /></label>
      </div>
      <label className="admissions-checkbox"><input type="checkbox" name="annual" disabled={busy} />
        Annual renewal · remove members missing from this roster after confirmation</label>
      <div className="admissions-actions">
        <button className="button primary" disabled={busy}>Preview import</button>
      </div>
    </form>
    <ErrorNote message={error} />
    {result && <p role="status">{result}</p>}
    {preview && <div className="panel admissions-card">
      <div className="admissions-card-head">
        <h3>Review changes</h3>
        <span className="pill">{preview.changes.length} changes</span>
      </div>
      {preview.changes.map(item => <p key={item.email}>{item.action} · {item.name} ({item.email})</p>)}
      {preview.errors.map(item => <ErrorNote key={item.row} message={'Row ' + item.row + ' · ' + item.message} />)}
      {!!preview.omitted && <p>{preview.omitted} active members are missing. {preview.annual
        ? 'Check the removal list before confirming.'
        : 'Only members explicitly marked Removed will be removed.'}</p>}
      {preview.previewId && <div className="admissions-actions">
        <button className="button primary" disabled={busy} onClick={() => run(async () => {
          const applied = await api('/admissions/import/confirm', 'POST', { previewId: preview.previewId, confirm: true });
          setResult(applied.changed + ' memberships updated from ' + applied.rows + ' rows.');
          setPreview(null);
          reload();
        })}>Confirm import</button>
      </div>}
    </div>}
  </Section>;
}
