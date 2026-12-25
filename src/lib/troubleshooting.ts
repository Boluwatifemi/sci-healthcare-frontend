/**
 * Help and troubleshooting topics (#497).
 *
 * Each topic is a section of `/help`, with its wording in the message
 * catalogues under `help.topics.<id>`. `troubleshootingTopic` maps an error
 * the app shows (a wallet message, a humanised contract or Horizon error, an
 * API failure) to the section that explains it, so an error state can link
 * straight to the remedy instead of leaving the visitor with the message
 * alone.
 *
 * Matching is on text because that is all an error carries by the time it
 * reaches the screen; the patterns cover the wording of the wallet kit,
 * Soroban RPC, Horizon, the API client and our own `humaniseError`. Order
 * matters: the more specific problem wins (a missing trustline before low
 * USDC, a declined signature before a generic network failure).
 */
export const TROUBLESHOOTING_TOPICS = [
  'no-wallet',
  'low-xlm',
  'no-trustline',
  'low-usdc',
  'rejected-signature',
  'wrong-network',
  'api-down',
  'transaction-failed',
] as const;

export type TroubleshootingTopic = (typeof TROUBLESHOOTING_TOPICS)[number];

/** Steps per topic, as `help.topics.<id>.steps.<n>` keys (1-based). */
export const TROUBLESHOOTING_STEP_COUNT: Record<TroubleshootingTopic, number> =
  {
    'no-wallet': 3,
    'low-xlm': 3,
    'no-trustline': 2,
    'low-usdc': 3,
    'rejected-signature': 3,
    'wrong-network': 2,
    'api-down': 3,
    'transaction-failed': 3,
  };

/** Message-key segment for a topic id (`no-wallet` → `noWallet`). */
export function topicMessageKey(topic: TroubleshootingTopic): string {
  return topic.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
}

export function helpHref(topic: TroubleshootingTopic): string {
  return `/help#${topic}`;
}

export function isTroubleshootingTopic(
  value: string,
): value is TroubleshootingTopic {
  return (TROUBLESHOOTING_TOPICS as readonly string[]).includes(value);
}

const RULES: ReadonlyArray<[TroubleshootingTopic, RegExp]> = [
  [
    'rejected-signature',
    /\b(user|you)\s+(declined|rejected|denied|cancell?ed)\b|\b(declined|rejected|denied)\s+(by\s+(the\s+)?user|the\s+(request|transaction|signature))|signature\s+(was\s+)?(declined|rejected|denied)|request\s+(was\s+)?(declined|denied)|(declined|rejected|denied)\s+(in|by)\s+(the\s+|your\s+)?wallet|\bwallet\s+(declined|rejected|denied)|\buser\s+closed\b/i,
  ],
  ['no-trustline', /trustline|op_no_trust|not ready to hold usdc/i],
  [
    'low-xlm',
    /op_underfunded|not enough xlm|tx_insufficient_balance|insufficient\s+xlm|account not found|does not exist on the network|friendbot|minimum (xlm )?balance|\breserve\b/i,
  ],
  [
    'low-usdc',
    /not enough usdc|insufficient (usdc )?balance|balance is not sufficient|usdc balance is/i,
  ],
  [
    'wrong-network',
    /network passphrase|wrong network|different network|network mismatch/i,
  ],
  [
    'no-wallet',
    /no (stellar )?wallet|wallet (is )?not (found|installed|available|connected)|connect (a|your) wallet|install (a|freighter|lobstr)|not installed/i,
  ],
  [
    'api-down',
    /cannot reach the api|network_error|failed to fetch|networkerror|load failed|could not reach|http 50[234]|\b50[234]\b|service unavailable|bad gateway|gateway timeout|indexer/i,
  ],
  [
    'transaction-failed',
    /tx_bad_seq|tx_insufficient_fee|tx_failed|network rejected|contract rejected|could not accept this request|simulation failed|error\(contract|outdated version of this request|network fee was too low|request was built incorrectly/i,
  ],
];

/**
 * The help section that explains an error, or null when none fits. Accepts
 * an Error, a string or anything with a message.
 */
export function troubleshootingTopic(
  error: unknown,
): TroubleshootingTopic | null {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : error && typeof error === 'object' && 'message' in error
          ? String((error as { message: unknown }).message)
          : '';
  if (!message) return null;
  for (const [topic, pattern] of RULES) {
    if (pattern.test(message)) return topic;
  }
  return null;
}
