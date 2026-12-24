// Runs your tests on the correct code, then on each impostor.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const tests = process.env.TESTS || here('./split.test.js');
const { NODE_TEST_CONTEXT, ...env } = process.env;      // lets this run inside another test
const run = file => spawnSync(process.execPath, ['--test', tests], { env: { ...env, SPLIT: file }, encoding: 'utf8' });

const good = run(here('./split.js'));
if (good.status !== 0) {
  console.log('Your tests fail on the correct code, so one of them expects the wrong thing:\n');
  console.log(good.stdout);
  process.exit(1);
}
let caught = 0;
for (let n = 1; n <= 6; n++) {
  const hit = run(here(`./impostors/${n}.js`)).status !== 0;
  caught += hit;
  console.log(`Impostor ${n}: ${hit ? 'caught' : 'got past you'}`);
}
console.log(`\n${caught} of 6 caught.${caught === 6 ? ' That is a proper set of tests.' : ' What input would show the difference? Read the three comment lines in split.js again: each promise there can be broken.'}`);
process.exit(caught === 6 ? 0 : 1);
