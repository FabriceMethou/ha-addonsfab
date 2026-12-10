/** Where a profile's salary comes from, e.g. "Average of 3 payments, Jan 2026 – Mar 2026". */
export function salaryNote(profile: any) {
  const info = profile.salary_info;
  if (!info || !info.payments) return `No salary lines in the last ${info?.months ?? 12} months`;
  const month = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return `Average of ${info.payments} payment${info.payments !== 1 ? 's' : ''}, ${month(info.first_date)} – ${month(info.last_date)}`;
}
