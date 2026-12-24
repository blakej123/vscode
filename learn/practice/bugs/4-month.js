// The day a yearly plan started on `day` should renew. Customers who joined on the 1st say their
// renewal date shows as a day early, but nobody in the London office can reproduce it.
// `day` is text like "2026-03-01". The answer should look the same: "2027-03-01".

export function renewal(day) {
  const d = new Date(day);
  d.setFullYear(d.getFullYear() + 1);
  const two = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
