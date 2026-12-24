// One way to write Project 1. Look only after yours passes, and then compare.
const DAY = 86_400_000;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
export const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const lastTouch = person => person.touches.reduce((best, d) => (best === null || d > best ? d : best), null);

export function nextDue(person) {
  if (person.stage === 'closed') return null;
  const last = lastTouch(person);
  return last ? addDays(last, person.every) : person.added;
}

export function status(person, today) {
  const due = nextDue(person);
  if (due === null) return 'closed';
  const left = daysBetween(today, due);
  return left < 0 ? 'late' : left === 0 ? 'today' : left <= 3 ? 'soon' : 'later';
}

export function todayList(people, today) {
  return people
    .filter(p => ['late', 'today'].includes(status(p, today)))
    .sort((a, b) => daysBetween(nextDue(b), nextDue(a)) || b.value - a.value || a.name.localeCompare(b.name));
}

export function summary(people, today) {
  const out = { late: 0, today: 0, soon: 0, later: 0, closed: 0, atStake: 0 };
  for (const p of people) {
    const s = status(p, today);
    out[s] += 1;
    if (s === 'late') out.atStake += p.value;
  }
  return out;
}

export function nudge(person, today) {
  if (person.stage === 'closed') return `${person.name}: closed`;
  const left = daysBetween(today, nextDue(person)), last = lastTouch(person);
  const due = left < 0 ? `${plural(-left, 'day')} late` : left === 0 ? 'due today' : `due in ${plural(left, 'day')}`;
  return `${person.name}: ${due}, ${last ? `last contact ${plural(daysBetween(last, today), 'day')} ago` : 'never contacted'}`;
}

const isDay = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;   // rejects 30 February
};

export function fromCSV(text, today) {
  const people = [], problems = [];
  text.split(/\r?\n/).forEach((row, i) => {
    if (i === 0 || !row.trim()) return;
    const [name = '', every = '', value = '', last = ''] = row.split(',').map(x => x.trim());
    const n = every === '' ? 21 : Number(every), v = value === '' ? 0 : Number(value);
    const why = !name ? 'no name'
      : !(Number.isInteger(n) && n > 0) ? 'every must be a whole number above 0'
      : !(v >= 0) ? 'value must be a number of 0 or more'
      : last && !isDay(last) ? 'last must look like 2026-01-05' : '';
    if (why) problems.push({ line: i + 1, why });
    else people.push({ name, stage: 'active', added: today, every: n, value: v, touches: last ? [last] : [] });
  });
  return { people, problems };
}
