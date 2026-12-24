# Project 4: Many users, one server

Right now everyone's data lives in their own browser. In this project it moves to a server with logins and a database, so people can sign in from any device and nobody can see anyone else's list.

This is the hardest project in the course. Give it time.

**You need:** Part 5. **You'll practise:** HTTP, SQL, logins, security, hosting.

## The API to build

All of it speaks JSON. `node:http`, `node:sqlite` and `node:crypto` come with Node, so no packages are needed. (In Node 22, `node:sqlite` prints a warning that it's experimental. That's expected.)

| Request | Does | Replies |
|---|---|---|
| `POST /api/signup` `{ email, password }` | Makes an account and logs in | 201, 400 if invalid, 409 if the email's taken |
| `POST /api/login` `{ email, password }` | Logs in | 200, or 401 |
| `POST /api/logout` | Ends the session | 200 |
| `GET /api/people` | Your people | 200 and a list |
| `POST /api/people` `{ name, every, value, last }` | Adds one | 201 and the person, or 400 |
| `PATCH /api/people/:id` | Changes some fields | 200 and the person, 400, or 404 |
| `POST /api/people/:id/touches` `{ day }` | Records a contact | 201 and the person, or 404 |
| `DELETE /api/people/:id` | Removes one | 200, or 404 |

The rules:

- Everything under `/api/people` gives 401 without a login.
- Passwords need at least 10 characters. They're stored hashed, and are never sent back.
- Emails ignore capitals and surrounding spaces, so `Dana@x.com` and `dana@x.com ` are the same account.
- Another person's id gives 404, exactly as if it didn't exist.
- A person looks as it did in Project 1, with an `id`: `{ id, name, stage, added, every, value, touches }`.
- After 10 failed logins for one email within 15 minutes, reply 429, even if the password is then right.
- The port comes from `PORT`, and the database file from `DB_FILE`.

## Design the tables first

On paper, before any code. You need four: users, sessions, people, touches. For each one: what are the columns, what is the primary key, and what points to what? What should happen to someone's touches when that person is deleted?

Show Claude your drawing and ask it to find problems. Don't ask it for a drawing.

## How to check yourself

`acceptance.test.js` knows nothing about your code. It starts your server and talks to it over HTTP, the way a stranger would:

```
SERVER=path/to/your/server.js node --test learn/projects/4-server/acceptance.test.js
```

It tries normal use, bad input, SQL injection, reading another person's data, and restarting to see whether anything's lost. Copy it into your own repository so that CI can run it.

## Then connect the app and put it online

1. Swap `localStorage` for `fetch` calls in your app. Your `load` and `save` functions should be the only things that change. If much more than that has to change, notice why.
2. Decide what the user sees when the network fails. The bike app's `store.js`, from line 40, has one answer: show the change at once, and undo it if saving fails.
3. Choose a host with the prompt in lesson 5.5. Set up backups, and restore one.
4. Run `/security-review` on the whole thing before letting anyone in.

## Finished when

- [ ] Every acceptance test passes, in CI as well
- [ ] You can draw what happens between pressing Log in and seeing the list, and name each step
- [ ] It's live on HTTPS, and works on your phone and laptop with the same account
- [ ] You've restored a backup
- [ ] `docs/SECURITY.md` is written, and you've compared it with the code
- [ ] Three real people have accounts
