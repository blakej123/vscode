// Adds late fees to an invoice. A customer called: "You charged me the late fee twice!"
// Rule: a single 5% fee on the unpaid amount, once it is more than 30 days late.

const FEE = 0.05;

export function withLateFee(invoice, daysLate) {
  const updated = { ...invoice };   // a copy: the original was being changed on every call
  if (daysLate > 30) {
    updated.fee = (updated.fee || 0) + Math.round(updated.unpaid * FEE);
  }
  updated.total = updated.unpaid + (updated.fee || 0);
  return updated;
}
