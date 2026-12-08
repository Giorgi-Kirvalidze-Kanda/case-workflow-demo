export type CaseStatus =
  | 'records_review'
  | 'records_requested'
  | 'designing'
  | 'doctor_review'
  | 'ordering'
  | 'ordered'
  | 'in_production'
  | 'shipped'
  | 'cancelled';

export type Actor = 'doctor' | 'lab' | 'lms' | 'system';

export interface Design {
  version: number;
  fileName: string;
}

export interface CaseSnapshot {
  id: string;
  patientRef: string;
  clinic: string;
  appliance: string;
  status: CaseStatus;
  revision: number;
  records: string[];
  recordsRequest?: string;
  design?: Design;
  changeRequest?: string;
  orderId?: string;
  trackingNumber?: string;
}

export interface CaseEvent {
  revision: number;
  actor: Actor;
  message: string;
  at: string;
}

export interface Notification {
  key: string;
  caseId: string;
  to: 'doctor' | 'lab';
  message: string;
}

export interface LmsEvent {
  eventId: string;
  caseId: string;
  orderId: string;
  /** Increases with every change to an order, so late events can be ignored. */
  sequence: number;
  status: 'in_production' | 'shipped' | 'cancelled';
  trackingNumber?: string;
}
