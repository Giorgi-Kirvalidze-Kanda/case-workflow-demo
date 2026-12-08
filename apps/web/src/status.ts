import type { CaseStatus } from '@demo/contracts';

export const statusLabel: Record<CaseStatus, string> = {
  records_review: 'Lab is checking the records',
  records_requested: 'Waiting for records from the doctor',
  designing: 'Lab is designing',
  doctor_review: 'Waiting for the doctor to approve',
  ordering: 'Sending the order to the LMS',
  ordered: 'Order is waiting for production',
  in_production: 'In production',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

export const STATIONS = ['Records', 'Design', 'Approval', 'LMS order', 'Production', 'Shipped'] as const;

export const stationOf: Record<Exclude<CaseStatus, 'cancelled'>, number> = {
  records_review: 0,
  records_requested: 0,
  designing: 1,
  doctor_review: 2,
  ordering: 3,
  ordered: 3,
  in_production: 4,
  shipped: 5,
};
