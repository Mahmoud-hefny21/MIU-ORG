export function requireCondition(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
