import { defineSignal, defineUpdate } from '@temporalio/workflow';

import type { CaseSnapshot, LmsEvent } from './case.ts';

export const CASE_TASK_QUEUE = 'cases';
export const CASE_WORKFLOW = 'caseWorkflow';
export const caseWorkflowId = (caseId: string) => `case-${caseId}`;

/** Workflow history keeps every input, so it only gets a patient reference and file names. */
export interface CaseInput {
  id: string;
  patientRef: string;
  clinic: string;
  appliance: string;
  records: string[];
  /** Milliseconds to wait for the doctor before each reminder. */
  reminderAfterMs: number;
}

export type DesignReview =
  | { version: number; decision: 'approve' }
  | { version: number; decision: 'request_changes'; comment: string };

export const acceptRecords = defineUpdate<CaseSnapshot>('acceptRecords');
export const requestRecords = defineUpdate<CaseSnapshot, [{ message: string }]>('requestRecords');
export const addRecords = defineUpdate<CaseSnapshot, [{ files: string[] }]>('addRecords');
export const uploadDesign = defineUpdate<CaseSnapshot, [{ fileName: string }]>('uploadDesign');
export const reviewDesign = defineUpdate<CaseSnapshot, [DesignReview]>('reviewDesign');
export const cancelCase = defineUpdate<CaseSnapshot, [{ reason: string }]>('cancelCase');

export const lmsEventReceived = defineSignal<[LmsEvent]>('lmsEventReceived');
