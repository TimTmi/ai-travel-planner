// How a member is named to other members of their group (plan-runs.md §3 `updatedByLabel`,
// reports.md §2 `reporterLabel`): the trimmed display name when set; otherwise "Bạn" for the
// caller and "Thành viên" for anyone else. Never an email. Only for authenticated responses:
// never for the model, a log line or a trace (D15, D18).
export function memberLabel(
  displayName: string | null,
  userId: string | null,
  callerId: string,
): string {
  const name = displayName?.trim() ?? '';
  if (name !== '') return name;
  return userId !== null && userId.toLowerCase() === callerId ? 'Bạn' : 'Thành viên';
}
