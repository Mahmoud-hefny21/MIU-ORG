export const visitFields = {
  studentId: ['MIU ID', 30], firstName: ['First name', 80], secondName: ['Second name', 80],
  major: ['Major', 100], faculty: ['Faculty', 100], purpose: ['Visit purpose', 160],
};

export default function VisitFields({ visit = {}, onChange, required = false }) {
  return <div className="admissions-fields">
    {Object.entries(visitFields).map(([key, [label, max]]) => <label key={key}>{label}
      <input name={key} maxLength={max} inputMode={key === 'studentId' ? 'numeric' : undefined}
        required={required && ['firstName', 'purpose'].includes(key)}
        {...(onChange ? { value: visit[key] ?? '', onChange: event => onChange(key, event.target.value) } :
          { defaultValue: visit[key] ?? '' })} />
    </label>)}
  </div>;
}
