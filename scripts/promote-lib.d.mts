export const SOURCE_OF: Record<string, string>;
export const CHECKS: string[];

export interface PromotionInput {
  pr: {
    state: string;
    isDraft: boolean;
    baseRefName: string;
    headRefName: string;
    headRefOid: string;
    isCrossRepository: boolean;
    reviews: { author: { login: string }; state: string; commit?: { oid: string } }[];
    statusCheckRollup: { name: string; conclusion: string }[];
  };
  compare: { status: string; behind_by: number };
  unresolvedThreads: number;
  headMessage: string;
  actor: string;
  lastPush: { after: string; actor: string };
  maintainers: string[];
}

export function promotionProblems(input: PromotionInput): string[];
