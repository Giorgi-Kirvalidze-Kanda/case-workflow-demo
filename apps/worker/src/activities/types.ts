import type { CaseEvent, CaseSnapshot, Notification } from '@demo/contracts';

export interface CaseActivities {
  saveCase(snapshot: CaseSnapshot, event: CaseEvent): Promise<void>;
  sendNotification(notification: Notification): Promise<void>;
}

export interface LmsActivities {
  createLmsOrder(order: {
    caseId: string;
    appliance: string;
    designFile: string;
  }): Promise<{ orderId: string }>;
  cancelLmsOrder(orderId: string): Promise<'cancelled' | 'too_late'>;
}
