import { ApplicationFailure } from '@temporalio/common';

import type { LmsActivities } from './types.ts';

export function createLmsActivities(lmsUrl: string): LmsActivities {
  async function post(path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(new URL(path, lmsUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(2_000),
    });
    if (response.status >= 500) throw new Error(`LMS answered ${response.status}`);
    return response;
  }

  return {
    async createLmsOrder(order) {
      // The case ID never changes between attempts, so a retry gets the same order back.
      const response = await post('/orders', order, { 'idempotency-key': `create-order:${order.caseId}` });
      if (!response.ok) {
        throw ApplicationFailure.nonRetryable(
          `LMS rejected the order: ${await response.text()}`,
          'LmsRejected',
        );
      }
      const { orderId } = (await response.json()) as { orderId: string };
      return { orderId };
    },

    async cancelLmsOrder(orderId) {
      const response = await post(`/orders/${encodeURIComponent(orderId)}/cancel`);
      if (response.ok) return 'cancelled';
      if (response.status === 409) return 'too_late';
      throw ApplicationFailure.nonRetryable(
        `LMS could not cancel the order: ${await response.text()}`,
        'LmsRejected',
      );
    },
  };
}
