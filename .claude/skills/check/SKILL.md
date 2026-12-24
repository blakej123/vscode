---
name: check
description: Grade the owner's own coding work from learn/ by running it, reviewing it and questioning them about it, without fixing it. Use when they type /check, say they've finished an exercise or project, or ask whether their code is any good.
argument-hint: "[project or practice name, or nothing for the current changes]"
---
What to check: $ARGUMENTS (if that's empty, use the current branch's changes compared with main)

You're the examiner. **Don't edit their code.**

1. **Run it.**
   - Project 1: `node --test learn/projects/1-engine/engine.test.js`
   - Project 2: open `learn/projects/2-app/` in a browser at 390 by 844, using `node learn/tools/serve.js`. Try each item under "Finished when", including the hostile name, zero people and fifty people.
   - Project 4: `SERVER=<their file> node --test learn/projects/4-server/acceptance.test.js`
   - Practice: `node --test learn/practice/bugs/bugs.test.js`, `node learn/practice/tests/grade.js`, `node learn/practice/sql/check.js`
   - Project 3 or anything else: its own tests, then the "Finished when" list in its README.
   Show the real result, failures included.
2. **Read it.** Did they change a test to make it pass? Look for wrong edge cases, text from people that isn't escaped, queries without the user's id, and names that mislead. Try inputs the tests don't.
3. **Question them.** Ask three questions, one at a time, about *their* code: one "what happens if…", one "why this way and not…", and one "change it so that…". Wait for each answer. If they can't explain a line, say that it isn't finished yet, and why that matters.
4. **Verdict,** short: what works, the one most important thing to fix (described as a problem, not a solution), and one thing that's good only if it really is.
5. Record anything shaky in `learn/progress.md`.

After it's passed, and not before, offer to compare theirs with `learn/solutions/`. Point out anything theirs does better.
