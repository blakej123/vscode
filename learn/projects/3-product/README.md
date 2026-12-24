# Project 3: A real product repository

You've got something useful in a practice folder. Now it moves into its own private repository, set up the way professional software is, so that you and Claude can change it quickly without breaking it.

**You need:** Part 4. Lessons 6.1 and 6.2 help too. **You'll practise:** Git, TypeScript, tests, CI, writing for Claude.

## Part A: Move out

1. Ask Claude Code: *"Make me a new private repository for my follow-up app."* It opens a form, and you press the button. Private matters, because this one will hold your business.
2. Clone it. Copy in your engine, its tests and your app.
3. Add a `.gitignore` containing `node_modules` and `.env`.
4. Write the README last: what it is, how to run it, how to test it.

A good starting shape:

```
src/engine.ts          the thinking
src/engine.test.ts     its tests
web/index.html         the screen
web/app.ts
docs/PRODUCT.md        who it's for, and what it will never do
docs/DESIGN.md         how it looks and sounds
docs/SECURITY.md       the threat model
CLAUDE.md              how to run it, the rules, the traps
.claude/skills/verify/SKILL.md
.github/workflows/checks.yml
```

## Part B: Types

1. `npm init -y`, then `npm install --save-dev typescript @types/node`, then `npx tsc --init` to create the settings file. Keep `strict` on.
2. Rename `engine.js` to `engine.ts`. Write the `Person` type first. Everything follows from it.
3. Run `npx tsc --noEmit` and work through the complaints one at a time. Each one is a question about your code. **Do this file by hand.**
4. The screen can go second, and Claude can do that one while you review it.

Recent versions of Node (22.18 and later) run simple `.ts` files directly, so `node --test` keeps working. Browsers don't, so the web part needs a small build step. That's a good moment to ask Claude for two options, and to pick one yourself.

## Part C: The safety net

1. CI: types and tests on every pull request (lesson 4.6).
2. Protect `main` in the repository's settings, so nothing merges while the checks are red. If GitHub says that needs a paid plan for a private repository, make it a personal rule.
3. A verify skill (lesson 6.2).
4. `CLAUDE.md`, under a page.

## Part D: Prove that it works

Ask Claude for a real feature, using the four-part request from lesson 6.3. Say nothing about how to test it. If your setup is good, Claude finds the tests, runs your verify skill, and tells you what it didn't check. If it doesn't, improve the setup and not the prompt.

## Finished when

- [ ] A pull request with a type error in it goes red by itself
- [ ] There isn't a single `any` in the engine
- [ ] A fresh cloud session can run and test the project using only what's in the repository
- [ ] Claude shipped one feature that you reviewed and merged
- [ ] All ten conversations are done, and `docs/PRODUCT.md` names one kind of customer
