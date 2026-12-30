import { describe, expect, it } from 'vitest';

import { CHECKS, promotionProblems, type PromotionInput } from '../../scripts/promote-lib.mjs';

function ready(): PromotionInput {
  return {
    pr: {
      state: 'OPEN',
      isDraft: false,
      baseRefName: 'main',
      headRefName: 'staging',
      headRefOid: 'abc',
      isCrossRepository: false,
      reviews: [{ author: { login: 'second' }, state: 'APPROVED', commit: { oid: 'abc' } }],
      statusCheckRollup: CHECKS.map((name) => ({ name, conclusion: 'SUCCESS' })),
    },
    compare: { status: 'ahead', behind_by: 0 },
    unresolvedThreads: 0,
    headMessage: 'feat: something',
    actor: 'first',
    lastPush: { after: 'abc', actor: 'first' },
    maintainers: ['first', 'second'],
  };
}

describe('promotionProblems', () => {
  it('allows an approved, green, fast-forward promotion', () => {
    expect(promotionProblems(ready())).toEqual([]);
  });

  it.each<[string, (i: PromotionInput) => void, RegExp]>([
    ['a draft', (i) => (i.pr.isDraft = true), /not open and ready/],
    ['the wrong source', (i) => (i.pr.headRefName = 'dev'), /must come from staging/],
    ['a fork', (i) => (i.pr.isCrossRepository = true), /must come from staging/],
    ['dev as the target', (i) => (i.pr.baseRefName = 'dev'), /not a promotion target/],
    ['diverged branches', (i) => (i.compare = { status: 'diverged', behind_by: 1 }), /not a fast-forward/],
    [
      'an approval of an older commit',
      (i) => (i.pr.reviews = i.pr.reviews.map((r) => ({ ...r, commit: { oid: 'old' } }))),
      /no approval of/,
    ],
    ['a head that moved', (i) => (i.lastPush.after = 'def'), /moved/],
    ['an approval by the last pusher', (i) => (i.lastPush.actor = 'second'), /no approval of/],
    ['a runner who is not a maintainer', (i) => (i.actor = 'stranger'), /not a maintainer/],
    ['only the runner approving', (i) => (i.actor = 'second'), /no approval of/],
    [
      'changes requested',
      (i) => i.pr.reviews.push({ author: { login: 'third' }, state: 'CHANGES_REQUESTED' }),
      /requested changes/,
    ],
    ['an open thread', (i) => (i.unresolvedThreads = 1), /unresolved review thread/],
    ['a missing check', (i) => i.pr.statusCheckRollup.pop(), /checks not green: branch-source/],
    ['a skip marker', (i) => (i.headMessage = 'chore: x [skip ci]'), /skip marker/],
  ])('refuses %s', (_name, change, message) => {
    const input = ready();
    change(input);
    const found = promotionProblems(input);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
  });
});
