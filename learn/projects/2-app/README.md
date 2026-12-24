# Project 2: Give it a face

Your engine from Project 1, with a screen you can use every day on your phone. By the end you should be using it for real.

**You need:** Part 3, and a finished Project 1. **You'll practise:** HTML, CSS, events, state and render, saving, escaping.

## What it does

1. **Today** is the first thing you see: who to contact, most overdue first, with a line at the top such as "3 late, 1 due today, $1,650 at stake".
2. **Done** on a person records today as a contact, and they leave the list.
3. **Add** takes a name, how often, what's at stake, and the last contact.
4. **Everyone** shows the whole list, with a way to edit, close or delete someone.
5. **It remembers** after a reload.
6. **Backup** downloads everything as a file, and can load it back.

## How to start

`index.html` and `app.js` hold a skeleton that loads your engine. Start the course's small server and open it:

```
node learn/tools/serve.js
```

Then visit `http://localhost:4000/learn/projects/2-app/`. After you merge to main it's also live at `https://blakej123.github.io/vscode/learn/projects/2-app/`, so you can open it on your phone and add it to the home screen.

## A sensible order

1. `state`, and a `render` that draws the Today list from three made-up people
2. The Done button
3. The Add form
4. Saving and loading
5. The Everyone screen
6. Backup
7. Make it look good at phone size. Then dark mode

Commit after each one. Use learning mode for 1 to 4. For 5 to 7 you may let Claude draft, on two conditions: you wrote the request yourself, and you can explain every line before merging.

## Watch out for

- **Names are typed by people**, so escape them or use `textContent`. Test it with the name `<b>Dana</b>`.
- **Today's date.** `new Date().toISOString()` gives the date in London. At 9 p.m. in New York, that's already tomorrow. Build the date from `getFullYear()`, `getMonth() + 1` and `getDate()`, with `padStart`.
- **Empty is the first thing a new user sees.** Make it say something helpful.
- **It's saved only in this browser.** That's why Backup is on the list.
- **This page is public, and what you type into it isn't.** The page is on the internet, while your contacts stay in your own browser. Don't put real names in the code itself.

## Finished when

- [ ] All six things work on your actual phone
- [ ] A person called `<img src=x onerror=alert(1)>` shows up as harmless text
- [ ] Reloading loses nothing, and a backup restores after you've cleared everything
- [ ] It's usable with zero people, one person and fifty
- [ ] You've used it for real, every day, for one week
- [ ] You've shown it to two people from your ten conversations, and kept quiet while they tried it
