export const SOURCE_OF: Record<string, string>;
export const CHECKS: string[];
export const GITHUB_ACTIONS_APP_ID: number;

export interface PromotionInput {
  pr: {
    state: string;
    isDraft: boolean;
    baseRefName: string;
    headRefName: string;
    headRefOid: string;
    isCrossRepository: boolean;
    reviews: { author: { login: string }; state: string; commit?: { oid: string } }[];
    author: { is_bot: boolean };
  };
  checkRuns: { id: number; name: string; conclusion: string | null; app: { id: number } }[];
  compare: { status: string; behind_by: number };
  unresolvedThreads: number;
  headMessage: string;
  lastPush: { after: string; actor: string };
  maintainers: string[];
}

export function promotionProblems(input: PromotionInput): string[];
