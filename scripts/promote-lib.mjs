/**
 * Pure checks for a fast-forward promotion (`dev` -> `main`).
 * The organization admin who runs `promote.mjs --push` bypasses the pull request
 * ruleset, so everything that ruleset would have enforced is checked here. No I/O.
 */

export const SOURCE_OF = { main: 'dev' };
export const CHECKS = ['test', 'denylist', 'install-smoke', 'example-smoke', 'branch-source'];
/** The rulesets accept a required check only from GitHub Actions; so does this. */
export const GITHUB_ACTIONS_APP_ID = 15368;
const VERDICTS = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];
const SKIP_MARKER = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|skip-checks: ?true/i;

/**
 * Every reason the pull request must not be promoted; empty when it may be.
 *
 * @param input `{ pr, checkRuns, compare, unresolvedThreads, headMessage, lastPush, maintainers }`
 */
export function promotionProblems({
  pr,
  checkRuns,
  compare,
  unresolvedThreads,
  headMessage,
  lastPush,
  maintainers,
}) {
  const problems = [];
  if (pr.state !== 'OPEN' || pr.isDraft) problems.push('the pull request is not open and ready for review');
  // GitHub asks for one more approval when Copilot opens a pull request on its own; refuse bot authors instead.
  if (pr.author.is_bot) problems.push('a bot opened the pull request; a maintainer must open it');
  const source = SOURCE_OF[pr.baseRefName];
  if (!source) problems.push(`${pr.baseRefName} is not a promotion target (main)`);
  else if (pr.headRefName !== source || pr.isCrossRepository)
    problems.push(`a promotion into ${pr.baseRefName} must come from ${source} of this repository`);
  if (compare.status !== 'ahead' || compare.behind_by !== 0)
    problems.push(`not a fast-forward: ${pr.headRefName} is ${compare.status} of ${pr.baseRefName}`);

  // Each reviewer's latest verdict counts; comments and drafts do not replace a verdict.
  const verdicts = new Map();
  for (const r of pr.reviews) if (VERDICTS.includes(r.state)) verdicts.set(r.author.login, r);
  if ([...verdicts.values()].some((r) => r.state === 'CHANGES_REQUESTED'))
    problems.push('a reviewer has requested changes');
  if (lastPush.after !== pr.headRefOid)
    problems.push(`${pr.headRefName} moved: its last push is not the pull request head`);
  // Last-push approval: a maintainer approved this exact head and did not push it.
  const approved = maintainers.some((login) => {
    const r = verdicts.get(login);
    return login !== lastPush.actor && r?.state === 'APPROVED' && r.commit?.oid === pr.headRefOid;
  });
  if (!approved) problems.push('no approval of the current head from a maintainer who did not push it');
  if (unresolvedThreads > 0) problems.push(`${unresolvedThreads} unresolved review thread(s)`);

  // The newest GitHub Actions run of each name decides, so a rerun replaces an earlier failure.
  const failing = CHECKS.filter((name) => {
    const runs = checkRuns.filter((c) => c.name === name && c.app?.id === GITHUB_ACTIONS_APP_ID);
    const latest = runs.sort((a, b) => b.id - a.id)[0];
    return latest?.conclusion !== 'success';
  });
  if (failing.length > 0) problems.push(`checks not green: ${failing.join(', ')}`);

  // After a fast-forward, the head commit's message decides whether push workflows start.
  if (pr.baseRefName === 'main' && SKIP_MARKER.test(headMessage))
    problems.push('the head commit message holds a skip marker, so Publish would not start');
  return problems;
}
