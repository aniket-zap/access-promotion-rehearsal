#!/usr/bin/env node
/**
 * Tests which pushes the `main` rulesets allow and refuse, on a throwaway branch.
 *
 *   node scripts/test-promotion-rules.mjs [--repo owner/name]
 *
 * Copies the live `main-protection` and `linear-history` rulesets onto
 * `test/promotion-rules`, tries four pushes, then removes the rulesets and the
 * branch. `main` is never pushed to. Needs `gh` with repository admin. The
 * fast-forward is expected to succeed only for an organization admin, so run it
 * as one to test the allowed path. Organization rulesets cover only the default
 * branch and are not part of this test.
 *
 * Exit codes: 0 every push behaved as expected, 1 one did not, 2 setup failed.
 */
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const repoAt = args.indexOf('--repo');
const repo = repoAt === -1 ? 'financebuddha/access' : args[repoAt + 1];
const BRANCH = 'test/promotion-rules';
const REF = `refs/heads/${BRANCH}`;
const COPIED = ['main-protection', 'linear-history'];
const url = `https://github.com/${repo}.git`;

const run = (cmd, argv, options = {}) =>
  execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options }).trim();
const api = (argv, input) => {
  const out = run('gh', ['api', ...argv], input ? { input: JSON.stringify(input) } : {});
  return out ? JSON.parse(out) : null;
};

/** Pushes a refspec; a refusal counts only when a repository rule caused it. */
function push(refspec) {
  try {
    run('git', ['push', url, refspec]);
    return { outcome: 'allowed' };
  } catch (error) {
    const stderr = String(error.stderr);
    return /GH013|rule violations|protected branch/i.test(stderr)
      ? { outcome: 'refused' }
      : { outcome: 'error', detail: stderr.trim() };
  }
}

const created = [];
let branchPushed = false;
let failed = 0;

try {
  const login = api(['user']).login;
  const org = repo.split('/')[0];
  const isOrgAdmin = api([`user/memberships/orgs/${org}`]).role === 'admin';

  const list = api([`repos/${repo}/rulesets?includes_parents=false`]);
  const sources = COPIED.map((name) => {
    const found = list.find((r) => r.name === name);
    if (!found) throw new Error(`ruleset "${name}" not found`);
    return api([`repos/${repo}/rulesets/${found.id}`]);
  });
  if (list.some((r) => r.name.startsWith('tmp-promotion-test-')))
    throw new Error('temporary rulesets from an earlier run exist; delete them first');
  if (api([`repos/${repo}/git/matching-refs/heads/${BRANCH}`]).length > 0)
    throw new Error(`${BRANCH} already exists; delete it first`);

  run('git', ['fetch', '--quiet', url, 'refs/heads/dev']);
  const base = run('git', ['rev-parse', 'FETCH_HEAD']);
  const tree = run('git', ['rev-parse', `${base}^{tree}`]);
  const commit = (...parents) =>
    run('git', ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', 'test: promotion probe']);
  const child = commit(base);
  const sibling = commit(`${base}^`);
  const merge = commit(base, sibling);

  run('git', ['push', url, `${base}:${REF}`]);
  branchPushed = true;

  for (const source of sources) {
    const made = api(['-X', 'POST', `repos/${repo}/rulesets`, '--input', '-'], {
      name: `tmp-promotion-test-${source.name}`,
      target: source.target,
      enforcement: 'active',
      conditions: { ref_name: { include: [REF], exclude: [] } },
      rules: source.rules,
      bypass_actors: (source.bypass_actors ?? []).map((a) => ({ ...a, actor_id: a.actor_id ?? 1 })),
    });
    created.push(made.id);
  }

  console.log(`${repo} ${BRANCH}, as ${login} (${isOrgAdmin ? '' : 'not an '}organization admin)`);
  // The fast-forward goes last: it is the only push that can move the branch.
  const probes = [
    ['force push', `+${sibling}:${REF}`, 'refused'],
    ['branch deletion', `:${REF}`, 'refused'],
    ['merge commit', `${merge}:${REF}`, 'refused'],
    ['fast-forward', `${child}:${REF}`, isOrgAdmin ? 'allowed' : 'refused'],
  ];
  for (const [name, refspec, expected] of probes) {
    const { outcome, detail } = push(refspec);
    if (outcome !== expected) failed++;
    console.log(`${outcome === expected ? 'PASS' : 'FAIL'}  ${name}: expected ${expected}, got ${outcome}`);
    if (detail) console.log(detail);
  }
} catch (error) {
  console.error(`test-promotion-rules: ${String(error.stderr || error.message).trim()}`);
  process.exitCode = 2;
} finally {
  // Rulesets first: they block deleting the branch.
  try {
    for (const id of created) api(['-X', 'DELETE', `repos/${repo}/rulesets/${id}`]);
    if (branchPushed) run('git', ['push', url, `:${REF}`]);
  } catch (error) {
    console.error(
      `cleanup failed, remove the tmp-promotion-test-* rulesets and ${BRANCH} by hand: ${String(error.stderr || error.message).trim()}`
    );
    process.exitCode = 2;
  }
}
if (failed > 0) process.exitCode = 1;
