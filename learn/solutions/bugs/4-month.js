// "2026-03-01" alone means midnight in London. In New York that's still the evening of 28 February.
// The simplest fix is to stay in one time zone the whole way through.

export function renewal(day) {
  const d = new Date(day);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}
