// A small pretend Git and GitHub, for learning what each command does.
// It keeps one file ("the headline of a website") so you can see exactly which version is where.

const DEMO = ['Welcome', 'Welcome, riders', 'Bike loops near you', 'Find a new ride today', 'Rides for every day', 'Out and back by dinner'];

export function createSim(setup) {
  const s = {
    commits: {}, order: [], branches: {}, head: 'main', work: '', staged: null,
    remote: {}, prs: [], conflict: null, n: 0, edits: 0, seen: new Set(),
  };
  const add = (msg, text, parents, branch) => {
    const id = 'c' + ++s.n;
    s.commits[id] = { id, msg, text, parents, branch };
    s.order.push(id);
    return id;
  };
  const a = add('First version', DEMO[0], [], 'main');
  s.branches.main = a; s.remote.main = a; s.work = DEMO[0];
  const sim = { s, add, run: c => run(sim, c), log: [] };
  if (setup) setup(sim);
  return sim;
}

const tip = (s, b = s.head) => s.branches[b];
const textAt = (s, id) => s.commits[id].text;
export const dirty = s => s.work !== textAt(s, tip(s));
export const liveText = s => textAt(s, s.remote.main);

export function ancestors(s, id) {
  const seen = new Set(), todo = [id];
  while (todo.length) { const x = todo.pop(); if (!x || seen.has(x)) continue; seen.add(x); todo.push(...s.commits[x].parents); }
  return seen;
}
function base(s, a, b) {               // newest commit both sides share
  const A = ancestors(s, a);
  return [...s.order].reverse().find(id => A.has(id) && ancestors(s, b).has(id));
}

const say = (text, ok = true) => ({ ok, text });

function mergeInto(sim, from, name) {      // git merge <name> while on s.head
  const { s } = sim, mine = tip(s);
  if (ancestors(s, mine).has(from)) return say('Already up to date.');
  if (ancestors(s, from).has(mine)) { s.branches[s.head] = from; s.work = textAt(s, from); return say(`Fast-forward. ${s.head} had nothing new of its own, so it just moved up to match ${name}.`); }
  const b = base(s, mine, from), A = textAt(s, mine), B = textAt(s, from), O = textAt(s, b);
  if (A !== O && B !== O && A !== B) {
    s.conflict = { from, name };
    s.work = `<<<<<<< ${s.head}\n${A}\n=======\n${B}\n>>>>>>> ${name}`;
    return say('CONFLICT. Both branches changed the same line, and Git won\'t guess which one you want. Edit the file so it holds the line you want, then run: git add .  and  git commit -m "Merge main"', false);
  }
  const text = A === O ? B : A;
  s.branches[s.head] = sim.add(`Merge ${name} into ${s.head}`, text, [mine, from], s.head);
  s.work = text;
  return say(`Merged ${name} into ${s.head}.`);
}

export function openPR(sim) {
  const { s } = sim, b = s.head;
  if (b === 'main') return say('You are on main. A pull request asks to bring another branch into main, so switch to your branch first.', false);
  if (!s.remote[b]) return say(`GitHub has never heard of "${b}". Push it first: git push`, false);
  if (s.prs.some(p => p.branch === b && p.state === 'open')) return say('That branch already has an open pull request. New pushes are added to it by themselves.', false);
  if (ancestors(s, s.remote.main).has(s.remote[b])) return say('Nothing to merge: main already has everything on this branch.', false);
  const n = s.prs.length + 1;
  s.prs.push({ n, branch: b, state: 'open' });
  s.seen.add('pr');
  return say(`Opened pull request #${n}: "please merge ${b} into main". Nothing has changed for visitors yet.`);
}
export function mergePR(sim, n) {
  const { s } = sim, p = s.prs.find(x => x.n === n);
  if (!p || p.state !== 'open') return say('There is no open pull request to merge.', false);
  const m = s.remote.main, b = s.remote[p.branch], o = base(s, m, b), A = textAt(s, m), B = textAt(s, b), O = textAt(s, o);
  if (A !== O && B !== O && A !== B) { s.seen.add('blocked'); return say(`This branch has conflicts with main. On your branch, run: git pull origin main   then fix the file, commit and push.`, false); }
  s.remote.main = sim.add(`Merge pull request #${n}`, A === O ? B : A, [m, b], 'main');
  p.state = 'merged';
  s.seen.add('merged');
  return say(`Merged. main on GitHub now has your change, and the live site shows it. Your own copy of main is behind until you run: git switch main  and  git pull`);
}
export function edit(sim, text) {
  const { s } = sim;
  if (text === undefined) { s.edits++; const cur = s.work; let k = s.edits % DEMO.length; while (DEMO[k] === cur) k = (k + 1) % DEMO.length; text = DEMO[k]; }
  s.work = text; s.staged = null; s.seen.add('edit');
  return say(`Saved the file. The headline in your copy now says "${text}". Git has noticed, but has not recorded it.`);
}

export function run(sim, line) {
  const { s } = sim, w = (line.trim().match(/"[^"]*"|'[^']*'|\S+/g) || []).map(x => x.replace(/^["']|["']$/g, ''));
  if (!w.length) return say('');
  if (w[0] !== 'git') return say(`This pretend terminal only knows git commands. Try: git status`, false);
  const [, cmd, ...args] = w;
  const make = name => {
    if (!name) return say('Give the branch a name, like: git switch -c new-headline', false);
    if (!/^[\w./-]+$/.test(name)) return say('Branch names can\'t have spaces. Use dashes: new-headline', false);
    if (s.branches[name]) return say(`A branch named ${name} already exists. Switch to it with: git switch ${name}`, false);
    s.branches[name] = tip(s); return null;
  };
  const go = name => {
    if (!s.branches[name]) return say(`No branch named ${name}. Create it with: git switch -c ${name}`, false);
    if (s.conflict) return say('Finish the merge first.', false);
    if (dirty(s) && textAt(s, tip(s, name)) !== textAt(s, tip(s))) return say('You have uncommitted changes that switching would overwrite. Commit them first.', false);
    const keep = dirty(s) ? s.work : null;
    s.head = name; s.work = keep ?? textAt(s, tip(s)); return say(`Switched to branch ${name}.`);
  };
  switch (cmd) {
    case 'status': {
      const up = s.remote[s.head] === tip(s) ? 'GitHub has the same version.' : s.remote[s.head] ? 'Your branch and GitHub\'s copy differ.' : 'GitHub does not have this branch yet.';
      return say(`On branch ${s.head}. ${s.conflict ? 'A merge is half done: fix the conflict.' : dirty(s) ? (s.staged !== null ? 'Changes are staged, ready to commit.' : 'You have changes that are not committed.') : 'Nothing to commit.'} ${up}`);
    }
    case 'log': { const A = ancestors(s, tip(s)); return say([...s.order].reverse().filter(id => A.has(id)).map(id => `${id}  ${s.commits[id].msg}`).join('\n')); }
    case 'branch': if (!args.length) return say(Object.keys(s.branches).map(b => (b === s.head ? '* ' : '  ') + b).join('\n')); return make(args[0]) || say(`Created ${args[0]}. You are still on ${s.head}; move with: git switch ${args[0]}`);
    case 'switch': case 'checkout':
      if (args[0] === '-c' || args[0] === '-b') { const bad = make(args[1]); if (bad) return bad; const r = go(args[1]); return r.ok ? say(`Created branch ${args[1]} and switched to it. It starts as an exact copy of where you were.`) : r; }
      return args[0] ? go(args[0]) : say('Which branch? For example: git switch main', false);
    case 'add':
      if (!args.length) return say('Add what? "git add ." means everything that changed.', false);
      if (s.conflict && /<<<<<<<|=======|>>>>>>>/.test(s.work)) return say('The file still has conflict markers in it. Edit it down to just the headline you want.', false);
      if (!dirty(s) && !s.conflict) return say('Nothing has changed, so there is nothing to add.', false);
      s.staged = s.work; return say('Staged. These changes will go in the next commit.');
    case 'commit': {
      const at = args.findIndex(x => /^-a?m$/.test(x));
      if (at >= 0 && args[at] === '-am' && !s.conflict && dirty(s)) s.staged = s.work;
      if (s.staged === null) return say(dirty(s) || s.conflict ? 'Nothing is staged. Run "git add ." first to choose what goes in.' : 'Nothing to commit.', false);
      if (at < 0 || !args[at + 1]) return say('A commit needs a message: git commit -m "What changed"', false);
      const parents = s.conflict ? [tip(s), s.conflict.from] : [tip(s)];
      s.branches[s.head] = sim.add(args[at + 1], s.staged, parents, s.head);
      if (s.conflict) { s.conflict = null; s.seen.add('resolved'); }
      s.work = s.staged; s.staged = null;
      return say(`Recorded ${tip(s)} on ${s.head}: "${args[at + 1]}". It exists only in your copy until you push.`);
    }
    case 'push': {
      const r = s.remote[s.head], t = tip(s);
      if (r === t) return say('GitHub already has everything.', false);
      if (r && !ancestors(s, t).has(r)) return say('Rejected. GitHub has commits you don\'t. Run git pull first.', false);
      s.remote[s.head] = t; if (s.head === 'main') s.seen.add('pushmain');
      return say(`Sent ${s.head} to GitHub.` + (s.head === 'main' ? ' That was main, so the live site changed immediately. No review, no undo button.' : ' The live site has not changed.'));
    }
    case 'fetch': return say('Checked GitHub for news. Your files are unchanged.');
    case 'pull': {
      const b = args[1] || s.head;
      if (!s.remote[b]) return say(`GitHub has no branch named ${b}.`, false);
      if (dirty(s)) return say('Commit your changes first, then pull.', false);
      const r = mergeInto(sim, s.remote[b], b === s.head ? 'GitHub' : b); if (s.head === 'main') s.seen.add('pulled'); return r;
    }
    case 'merge':
      if (!args[0] || !s.branches[args[0]]) return say('Merge which branch? For example: git merge main', false);
      if (dirty(s)) return say('Commit your changes first, then merge.', false);
      return mergeInto(sim, tip(s, args[0]), args[0]);
    default: return say(`This pretend Git doesn't know "${cmd}". It knows status, log, branch, switch, add, commit, push, pull and merge.`, false);
  }
}

const onBranch = s => Object.keys(s.branches).some(b => b !== 'main');
const madeCommits = s => s.order.filter(id => s.commits[id].branch !== 'main' && s.commits[id].by !== 'other').length;

export const MISSIONS = {
  commit: {
    title: 'Record a change', steps: [
      ['Change the headline', 'edit', s => s.seen.has('edit')],
      ['Choose what goes in', 'git add .', s => s.staged !== null || s.order.length > 1],
      ['Record it', 'git commit -m "New headline"', s => s.order.length > 1],
      ['Look at the history', 'git log', s => s.seen.has('log') && s.order.length > 1],
    ],
  },
  pr: {
    title: 'From idea to live site', steps: [
      ['Start a branch', 'git switch -c new-headline', onBranch],
      ['Change the headline', 'edit', s => s.seen.has('edit') && onBranch(s)],
      ['Record it on your branch', 'git add . then git commit -m "New headline"', s => madeCommits(s) > 0],
      ['Send the branch to GitHub', 'git push', s => Object.keys(s.remote).some(b => b !== 'main')],
      ['Ask to merge it', 'Open pull request', s => s.prs.length > 0],
      ['Merge it into main', 'Merge', s => s.prs.some(p => p.state === 'merged')],
      ['Bring your own main up to date', 'git switch main then git pull', s => s.seen.has('merged') && s.head === 'main' && s.branches.main === s.remote.main],
    ],
  },
  conflict: {
    title: 'Settle a conflict',
    setup(sim) {
      const { s } = sim;
      s.branches['my-headline'] = sim.add('My headline', DEMO[2], [s.branches.main], 'my-headline');
      s.remote['my-headline'] = s.branches['my-headline'];
      s.remote.main = sim.add('Someone else\'s headline', DEMO[4], [s.remote.main], 'main');
      s.commits[s.remote.main].by = 'other';
      s.head = 'my-headline'; s.work = DEMO[2];
      s.prs.push({ n: 1, branch: 'my-headline', state: 'open' });
    },
    steps: [
      ['Try to merge the pull request', 'Merge', s => s.seen.has('blocked') || s.seen.has('resolved')],
      ['Bring the new main into your branch', 'git pull origin main', s => !!s.conflict || s.seen.has('resolved')],
      ['Edit the file to the headline you want', 'edit the text box', s => s.seen.has('resolved') || (!!s.conflict && !/<<<<<<<|=======|>>>>>>>/.test(s.work))],
      ['Record the decision', 'git add . then git commit -m "Merge main"', s => s.seen.has('resolved')],
      ['Send it, then merge', 'git push, then Merge', s => s.seen.has('resolved') && s.prs.some(p => p.state === 'merged')],
    ],
  },
};
