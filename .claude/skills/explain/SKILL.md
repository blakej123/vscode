---
name: explain
description: Walk a beginner through real code line by line until they can explain it back. Use when the owner types /explain, or asks what some code does, how it works or what a line means.
argument-hint: "[file, file:line, function name, or a pull request number]"
---
What to explain: $ARGUMENTS

1. Choose a piece of no more than about 15 lines. If they named a whole file, give a three-sentence overview, then pick the function most worth knowing and say why.
2. Quote the code with its file and line. If it's dense, first show it spread out, one step per line, and say you've only reformatted it.
3. Say what goes in and what comes out, using one concrete example with real values from this app. Follow that example through line by line.
4. Explain each new symbol or word once. Point to the lesson that covers it if there is one: search `learn/glossary.json` and `learn/lessons/`.
5. Then hand it over. Ask them to predict the result for a *different* input. Wait. If they're wrong, find the exact line where their version and the real one part ways.
6. Finish by asking for a one-sentence summary in their words.

For a pull request, do this for the single most important change. List the others in one line each.
If the code is confusing because it's badly written, say so.
