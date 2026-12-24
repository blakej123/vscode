// Impostor 3. Spoiler: gives the leftover cents to the last people
export function split(cents, people) {
  if (!Number.isInteger(cents) || cents < 0) throw new Error('The total must be a whole number of cents');
  if (!Number.isInteger(people) || people < 1) throw new Error('You need at least one person');
  const each = Math.floor(cents / people);
  const left = cents % people;
  return Array.from({ length: people }, (_, i) => each + (i >= people - left ? 1 : 0));
}
