import { faculties, facultyName, formatMiuId, miuIdExample, normalizeMiuId } from './miu-id.js';

// Official faculty names; an older free-text value stays selectable so it is never lost.
// staff: options read "CS — Computer Science", so the code staff use comes first.
export function FacultySelect({ value, defaultValue, onChange, name = 'faculty', required = false, placeholder = 'Select faculty', disabled, staff = false }) {
  const controlled = value !== undefined;
  const current = facultyName((controlled ? value : defaultValue) ?? '');
  const known = !current || faculties.some(item => item.name === current);
  return <select name={name} {...(controlled ? { value: current } : { defaultValue: current })} required={required} disabled={disabled}
    onChange={event => onChange?.(event.target.value)}>
    <option value="">{placeholder}</option>
    {faculties.map(item => <option key={item.code} value={item.name}>{staff ? item.code + ' — ' + item.name : item.name}</option>)}
    {!known && <option value={current}>{current}</option>}
  </select>;
}

export function MiuIdInput({ value, onChange, required = false, name = 'studentId' }) {
  return <input name={name} value={value ?? ''} required={required} inputMode="decimal" autoComplete="off"
    placeholder={miuIdExample} title={'Year and ID, for example ' + miuIdExample} maxLength={30}
    onChange={event => onChange?.(event.target.value)}
    onBlur={event => onChange?.(normalizeMiuId(event.target.value))} />;
}

export const detailsComplete = (profile, needsId) =>
  Boolean(profile?.firstName && profile?.faculty && (!needsId || profile?.studentId));

export function detailsSummary(profile) {
  return [[profile.firstName, profile.secondName].filter(Boolean).join(' '), formatMiuId(profile.studentId), profile.faculty, profile.major]
    .filter(Boolean).join(' · ');
}

// The details a student or applicant gives once; the login only pre-fills them, every field stays editable.
export default function CustomerDetailsFields({ profile, onChange, needsId = true }) {
  const set = key => value => onChange({ ...profile, [key]: value });
  return <div className="admissions-fields customer-details-fields">
    <label><span>MIU ID{!needsId && <small className="muted"> (optional)</small>}</span>
      <MiuIdInput value={profile.studentId} required={needsId} onChange={set('studentId')} />
      {profile.idFromLogin && !profile.saved && <small className="muted">Filled from your MIU login. Change it if it is wrong.</small>}
    </label>
    <label>First name<input name="firstName" value={profile.firstName ?? ''} maxLength={80} required onChange={event => set('firstName')(event.target.value)} /></label>
    <label>Second name<input name="secondName" value={profile.secondName ?? ''} maxLength={80} onChange={event => set('secondName')(event.target.value)} /></label>
    <label>Faculty<FacultySelect value={profile.faculty ?? ''} required onChange={set('faculty')} /></label>
    <label>Major<input name="major" value={profile.major ?? ''} maxLength={100} onChange={event => set('major')(event.target.value)} /></label>
  </div>;
}
