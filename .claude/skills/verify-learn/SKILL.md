---
name: verify-learn
description: Check a change to the course site in learn/ by running its tests, then using it in a real browser and trying to break it. Use before saying any change to learn/ is finished. Not for the owner's own exercise answers; use check for those.
---
1. `node --test learn/test/course.test.js`, about 10 seconds. It proves that every exercise can be solved, that quoted code is real, and that the graders work.
2. `node learn/tools/browser-check.mjs`, about a minute. It opens every page at phone and laptop width, solves every exercise in the real editor, plays the Git missions, and fails on any error or sideways scrolling. It needs Playwright, which cloud sessions already have. Screenshots go in the folder it prints.
3. Look at the screenshots of what you changed, in light and dark. Is anything cut off, overlapping or hard to read?
4. Try to break your change: an endless loop, an unclosed bracket, a page reload halfway through, damaged saved progress.
5. If you changed a lesson, read it as somebody who has done only the lessons before it. Does it use a word or symbol they haven't met?
6. Say what you ran, what you saw, and what you didn't check. Neither script tests a real iPhone.
