// Splits a bill between people, in whole cents, so that the shares always add up to the total.
// split(1000, 3) gives [334, 333, 333]. Any leftover cents go to the first people, one each.
// A bill of 0 is fine. Fewer than 1 person, or a total that isn't a whole number of 0 or more, throws an error.

export function split(cents, people) {
  if (!Number.isInteger(cents) || cents < 0) throw new Error('The total must be a whole number of cents');
  if (!Number.isInteger(people) || people < 1) throw new Error('You need at least one person');
  const each = Math.floor(cents / people);
  const left = cents % people;
  return Array.from({ length: people }, (_, i) => each + (i < left ? 1 : 0));
}
