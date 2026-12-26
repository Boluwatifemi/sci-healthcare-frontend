import { describe, expect, it } from 'vitest';

import { humaniseError, humaniseHorizonResult } from './errors';
import {
  helpHref,
  topicMessageKey,
  TROUBLESHOOTING_STEP_COUNT,
  TROUBLESHOOTING_TOPICS,
  troubleshootingTopic,
} from './troubleshooting';

describe('troubleshootingTopic', () => {
  it.each([
    ['User declined access', 'rejected-signature'],
    ['The user rejected the request', 'rejected-signature'],
    ['Signature was declined in Freighter', 'rejected-signature'],
    ['request denied by the user', 'rejected-signature'],
    ['Payment rejected by wallet.', 'rejected-signature'],
    [
      'Your wallet needs a USDC trustline before it can hold or send USDC.',
      'no-trustline',
    ],
    ['Not enough USDC in your wallet for this.', 'low-usdc'],
    [
      'This account does not exist on the network yet. Fund it with Friendbot first.',
      'low-xlm',
    ],
    ['op_underfunded', 'low-xlm'],
    ['Cannot reach the API at http://localhost:8080', 'api-down'],
    ['TypeError: Failed to fetch', 'api-down'],
    ['HTTP 503 Service Unavailable', 'api-down'],
    ['Network passphrase does not match', 'wrong-network'],
    ['No wallet installed', 'no-wallet'],
    ['Contract rejected this (error #42).', 'transaction-failed'],
  ])('%s → %s', (message, topic) => {
    expect(troubleshootingTopic(message)).toBe(topic);
    expect(troubleshootingTopic(new Error(message))).toBe(topic);
  });

  it('does not read a contract rejection as a declined signature', () => {
    expect(troubleshootingTopic('Contract rejected this (error #3).')).not.toBe(
      'rejected-signature',
    );
    expect(
      troubleshootingTopic('The network rejected this request (tx_failed).'),
    ).toBe('transaction-failed');
  });

  it('links the errors the app already humanises', () => {
    expect(
      troubleshootingTopic(
        humaniseError(new Error('trustline entry is missing')),
      ),
    ).toBe('no-trustline');
    expect(
      troubleshootingTopic(humaniseError(new Error('insufficient balance'))),
    ).toBe('low-usdc');
    expect(
      troubleshootingTopic(
        humaniseHorizonResult(400, { operations: ['op_underfunded'] }),
      ),
    ).toBe('low-xlm');
    expect(
      troubleshootingTopic(humaniseHorizonResult(400, { tx: 'tx_bad_seq' })),
    ).toBe('transaction-failed');
  });

  it('returns null for errors with no matching section', () => {
    expect(troubleshootingTopic('Enter a patient reference')).toBeNull();
    expect(troubleshootingTopic('')).toBeNull();
    expect(troubleshootingTopic(null)).toBeNull();
    expect(troubleshootingTopic({ message: 'Failed to fetch' })).toBe(
      'api-down',
    );
  });
});

describe('topic helpers', () => {
  it('builds help links and message keys', () => {
    expect(helpHref('low-xlm')).toBe('/help#low-xlm');
    expect(topicMessageKey('rejected-signature')).toBe('rejectedSignature');
    expect(topicMessageKey('api-down')).toBe('apiDown');
  });

  it('gives every topic at least one step', () => {
    for (const topic of TROUBLESHOOTING_TOPICS) {
      expect(TROUBLESHOOTING_STEP_COUNT[topic]).toBeGreaterThan(0);
    }
  });
});
