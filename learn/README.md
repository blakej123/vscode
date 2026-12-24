# Zero to Shipped

A hands-on course that starts with "what is a pull request?" and ends with a product people pay for. It's taught from real code: the bike app next door.

**Open it:** https://blakej123.github.io/vscode/learn/ (or run `node learn/tools/serve.js` and open http://localhost:4000/learn/)

In Claude Code, in this repository: `/lesson` to study, `/check` to have your work examined, `/explain` to understand real code, `/drill` for a quick quiz.

## What's here

| Path | What it is |
|---|---|
| `lessons/` | The lessons, as readable text |
| `projects/` | Five projects that grow into one product, with tests |
| `practice/` | Bugs to hunt, tests to write, SQL to answer |
| `solutions/` | Look only after yours works |
| `progress.md` | Your log, which the tutor reads |
| `docs/` | What the course is for, how it should look, and its threat model |

## How the site works

There are no packages and no build step. `app.js` draws every page from data. `lib/parse.js` reads lessons, `lib/runner.js` runs a learner's code safely, and `lib/gitsim.js` is the pretend Git.

A lesson is Markdown plus special blocks that open with `~~~kind` and close with `~~~`:

| Block | Holds |
|---|---|
| `exercise id [html]` | A task, then parts headed `--- starter`, `--- tests`, `--- hints`, `--- solution`, `--- after`. A test is `expression ==> expected ## label` |
| `xray file:line title` | Code, with notes on lines that start with `^ ` |
| `quiz` | `? question`, `- wrong`, `+ right`, `! why` |
| `predict` | Code, then `= output` and `! why` |
| `todo id`, `ask title`, `note title`, `sim mission` | A real-world task, a prompt to copy, an aside, the Git playground |

After changing anything, run `/verify-learn`.

## Licences

Space Grotesk, Inter and JetBrains Mono are under the SIL Open Font License. Copies are in `fonts/`.
