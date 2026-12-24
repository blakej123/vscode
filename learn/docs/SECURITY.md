# Security

**What we protect.** The learner's progress, and their other sites on the same address (the bike app shares `blakej123.github.io`, so it shares saved data).

**From whom.** Mostly from the learner's own mistakes: endless loops, code pasted from elsewhere, damaged saved data. The site has no server and no accounts, and it collects nothing.

**How**

- JavaScript exercises run in a Web Worker, which can't touch the page or `localStorage`, and are stopped after 4 seconds.
- HTML exercises run in a sandboxed frame without `allow-same-origin`, so they can't read this site's storage.
- Lesson text is escaped before formatting. Links are limited to `https:` and pages in the course.
- Pasted progress is parsed, checked for shape, and only ever shown as text.

**What we accept**

- A learner's code can send network requests from the worker or frame, as code on any web page can. So don't run code here that you wouldn't open in a browser tab.
- Solutions are public. Peeking is the learner's own business.
- `progress.md` is public. The file says so at the top.
