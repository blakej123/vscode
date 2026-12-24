# Project 1: The follow-up engine

**The problem.** People lose jobs, sales and friendships because they forgot to follow up. You're building the brain of a tool that answers one question each morning: *who do I need to contact today, and in what order?*

There's no screen yet, only functions and tests. Keeping the thinking separate from the screen is the most useful habit in software, and your bike app does the same: `engine.js` does the thinking and `app.js` does the drawing.

**You need:** Part 2. **You'll practise:** functions, objects, lists, dates, edge cases, reading tests.

## What a person looks like

```
{
  name: "Dana Lee",
  stage: "active",          // "active" or "closed"
  added: "2026-01-05",      // the day you put them in
  every: 21,                // contact them every 21 days
  value: 1200,              // what's at stake, in dollars. 0 if you don't know
  touches: ["2026-01-09", "2026-02-02"]   // days you were in contact, in any order
}
```

Days are text in the form year-month-day. That's deliberate: they sort correctly as plain text, and they mean the same thing in every time zone.

## The nine steps

Open `engine.js`. Each function is empty and has a comment saying what it should do. Do them in order, because later ones use earlier ones.

1. `daysBetween(a, b)`
2. `addDays(day, n)`
3. `lastTouch(person)`
4. `nextDue(person)`
5. `status(person, today)`
6. `todayList(people, today)`
7. `summary(people, today)`
8. `nudge(person, today)`
9. `fromCSV(text)`, the hard one

## How to check yourself

```
node --test learn/projects/1-engine/engine.test.js
```

The tests are numbered to match the steps. Most fail at first. Read a failure before you fix it: it shows what it expected and what you gave. To run only step 3:

```
node --test --test-name-pattern="^3" learn/projects/1-engine/engine.test.js
```

When they all pass, see it work on sample people:

```
node learn/projects/1-engine/run.js
```

## Working on a phone or without Node

Start a cloud session in this repository and type `/lesson project 1`. Claude opens the file with you and runs the tests, and you say what each line should be.

## Rules

- You write every line. Claude can give hints and question you.
- Commit after each step that passes. By the end you'll have nine small commits, and that's what a healthy history looks like.
- Open a pull request when it's done, then run `/check`.

## Finished when

- [ ] All the tests pass
- [ ] You can explain `todayList` out loud without looking at it
- [ ] You've added one test of your own, for a case these missed
- [ ] You've merged your own pull request
- [ ] You've had three of the ten conversations from lesson 7.1

## If you want more

- Skip weekends: if something falls due on a Saturday, move it to Monday.
- Someone who has replied twice in a week probably shouldn't wait 21 days. What rule would you use?
- `fromCSV` breaks if a name has a comma in it, like `"Lee, Dana"`. Real files do that. Handle the quotes.
