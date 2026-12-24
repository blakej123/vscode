// The follow-up engine. No screen, no saving, no clock: only facts in, answers out.
// Days are text like "2026-01-05". Work through the steps in order.

// 1. How many days from day a to day b. Negative if b is earlier.
//    Hint: Date.parse("2026-01-05") gives milliseconds. A day is 86,400,000 of them.
export function daysBetween(a, b) {

}

// 2. The day that is n days after `day`, as text like "2026-01-05".
//    Hint: new Date(milliseconds).toISOString() gives "2026-01-05T00:00:00.000Z".
export function addDays(day, n) {

}

// 3. The most recent day in person.touches, or null if there are none.
//    The list can be in any order, and must not be changed.
export function lastTouch(person) {

}

// 4. The day this person should next be contacted.
//    Closed people: null. Never contacted: the day they were added.
//    Otherwise: `every` days after the last touch.
export function nextDue(person) {

}

// 5. One word: "closed", "late", "today", "soon" (due within the next 3 days) or "later".
export function status(person, today) {

}

// 6. The people to contact today: everyone who is "late" or "today".
//    The most overdue come first. If equal, the bigger value first. If still equal, by name A to Z.
//    Must not change the list it was given.
export function todayList(people, today) {

}

// 7. Counts for the top of the screen:
//    { late, today, soon, later, closed, atStake }
//    atStake is the total value of the people who are late.
export function summary(people, today) {

}

// 8. One line of text about a person:
//    "Dana Lee: 4 days late, last contact 25 days ago"
//    "Dana Lee: due today, last contact 21 days ago"
//    "Dana Lee: due in 5 days, last contact 16 days ago"
//    "Dana Lee: due today, never contacted"
//    "Dana Lee: closed"
//    Mind "1 day" and "2 days".
export function nudge(person, today) {

}

// 9. Turn spreadsheet text into people. The first line is the header:
//      name,every,value,last
//      Dana Lee,21,1200,2026-02-02
//      Sam Ortiz,,,
//    `today` becomes `added`. A blank `every` means 21. A blank `value` means 0. A blank `last` means no touches.
//    Skip empty lines. Lines can end in \r\n, because Excel does that.
//    Bad rows don't crash it: they're left out and reported.
//    Returns { people, problems }, where a problem is { line: 3, why: "no name" }.
//    The reasons are "no name", "every must be a whole number above 0", "value must be a number of 0 or more"
//    and "last must look like 2026-01-05". The header is line 1.
export function fromCSV(text, today) {

}
