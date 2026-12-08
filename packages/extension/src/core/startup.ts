// Decides what the startup resume modal may offer.
import type { SavedSession } from '../storage/session';
import { hasResumableProgress } from '../storage/session';
import type { AccountIdentity } from '../shared/types';

export type StartupChoice = 'CONTINUE' | 'START_FRESH';
export type StartupReason = 'SAME_ACCOUNT' | 'DIFFERENT_ACCOUNT' | 'ACCOUNT_UNVERIFIED' | 'NO_PHOTOS_TAB';

export interface StartupPrompt {
  options: StartupChoice[];
  reason: StartupReason;
  session: SavedSession;
}

/**
 * Continue is offered only when saved progress exists AND the signed in account is
 * verified AND it matches the account that made the progress. Every other case
 * (different account, unverifiable account, no Google Photos tab) offers Start Fresh only.
 */
export function startupPrompt(session: SavedSession | null, account: AccountIdentity | null): StartupPrompt | null {
  if (!hasResumableProgress(session)) return null;
  if (!account) return { options: ['START_FRESH'], reason: 'NO_PHOTOS_TAB', session };
  if (account.status !== 'VERIFIED' || !account.accountKey || !session.accountKey) {
    return { options: ['START_FRESH'], reason: 'ACCOUNT_UNVERIFIED', session };
  }
  if (account.accountKey !== session.accountKey) {
    return { options: ['START_FRESH'], reason: 'DIFFERENT_ACCOUNT', session };
  }
  return { options: ['CONTINUE', 'START_FRESH'], reason: 'SAME_ACCOUNT', session };
}
