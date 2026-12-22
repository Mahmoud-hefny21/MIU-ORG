import { FacultySelect } from './CustomerDetails.jsx';
import { formatMiuId, miuIdExample, normalizeMiuId } from './miu-id.js';

const visitFields = {
  studentId: ['MIU ID', 30], firstName: ['First name', 80], secondName: ['Second name', 80],
  major: ['Major', 100], faculty: ['Faculty', 100], purpose: ['Visit purpose', 160],
};

export default function VisitFields({ visit = {}, onChange, required = false }) {
  const bind = key => onChange
    ? { value: visit[key] ?? '', onChange: event => onChange(key, event.target.value) }
    : { defaultValue: key === 'studentId' ? formatMiuId(visit[key]) : visit[key] ?? '' };
  const fields = keys => <div className="admissions-fields">
    {keys.map(key => [key, visitFields[key]]).map(([key, [label, max]]) => <label key={key}>{label}
      {key === 'faculty'
        ? <FacultySelect staff {...(onChange ? { value: visit.faculty ?? '', onChange: value => onChange('faculty', value) } : { defaultValue: visit.faculty ?? '' })} />
        : <input name={key} maxLength={max} {...bind(key)}
          {...(key === 'studentId' && { inputMode: 'decimal', placeholder: miuIdExample,
            onBlur: event => onChange ? onChange(key, normalizeMiuId(event.target.value)) : (event.target.value = normalizeMiuId(event.target.value)) })}
          required={required && ['firstName', 'purpose'].includes(key)} />}
    </label>)}
  </div>;
  if (!required) return fields(Object.keys(visitFields));
  return <>
    {fields(['firstName', 'purpose', 'studentId'])}
    <details><summary>More details (optional)</summary>{fields(['secondName', 'faculty', 'major'])}</details>
  </>;
}
