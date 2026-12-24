# Side quests

Real improvements to things you already own. Do one whenever the main path gets heavy. Each is worth its own branch and pull request.

## After Part 2

- [ ] Your bike app has its own version of several functions you wrote in Part 2, such as `plural`, `total` and `progress`. Find three of them, and note one thing each does better than yours
- [ ] The loop labels in `app.js` go from Flat to Hilly. Add a fifth level for very steep loops. You'll choose the cutoff, so look at the real numbers first

## After Part 3

- [ ] Change the bike app's accent colour, in light and dark mode. It's defined once, at the top of `app.css`
- [ ] Add a line to the Stats tab showing your average ride length. The numbers are already in `total`
- [ ] Make the "Goal met" message celebrate properly

## After Part 4

- [ ] Write tests for `plural`, `dur` and `clockT` in `app.js`. First problem: they're trapped inside a file that needs a browser. How do you get them out?
- [ ] The engine tests can depend on how fast the computer is, because the loop finder stops at a time limit. Design a fair way to test it
- [ ] Use `git blame` to find out when line 66 of `app.js` was written, and why

## After Part 5

- [ ] Read `store.js` from line 40. It shows a change at once and undoes it if saving fails. Draw the steps
- [ ] Build a small API that returns the weather for a ride's start time, without exposing your key

## After Part 6

- [ ] Give Claude a measurable goal for the bike app: "first loop on screen in under two seconds on a slow phone". Let it iterate
- [ ] Take one feature all the way without typing any code: a strong request, a verify skill, a review, a merge. Then explain every file it touched
