export const roleLabels = {
  applicant: 'Applicant',
  student: 'MIU Student',
  registrar: 'Registrar Staff',
  advising_staff: 'Academic Advising Staff',
  finance_staff: 'Tuition Payment Staff',
  admin: 'Administrator',
  admissions_office: 'Admissions Office',
  disabled: 'Disabled',
};

// Admissions usher team roles, shown everywhere (pages, Excel exports). Used by the server too.
export const membershipRoleLabels = {
  leader: 'Team Leader',
  assistant: 'Assistant Leader',
  senior: 'Senior Usher',
  senior_star: 'Senior Usher ★',
  junior: 'Junior Usher',
};

// Reads a role typed in an Excel roster: the key (leader), the label (Leader Admission Usher) or an older label.
const olderLabels = { leader_admission_usher: 'leader', assistant_team_leader_usher: 'assistant', team_leader_assistant: 'assistant', senior_star: 'senior_star', 'senior_usher_★': 'senior_star' };
export function membershipRoleFromText(text) {
  const key = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  if (Object.hasOwn(membershipRoleLabels, key)) return key;
  const byLabel = Object.entries(membershipRoleLabels).find(([, label]) => label.toLowerCase().replace(/\s+/g, '_') === key);
  return byLabel?.[0] ?? olderLabels[key] ?? key;
}
