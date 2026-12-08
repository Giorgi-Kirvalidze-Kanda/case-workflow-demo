import type { Actor, CaseStatus } from '@demo/contracts';

export const statusLabel: Record<CaseStatus, string> = {
  records_review: 'Records to check',
  records_requested: 'Records missing',
  designing: 'Design in progress',
  doctor_review: 'Design to approve',
  ordering: 'Sending the order',
  ordered: 'Ready for production',
  in_production: 'In production',
  shipped: 'Shipped',
  cancelled: 'Cancelled',
};

/** Who has to act before the case can move on. */
export const turnOf: Record<CaseStatus, Actor | undefined> = {
  records_review: 'lab',
  records_requested: 'doctor',
  designing: 'lab',
  doctor_review: 'doctor',
  ordering: 'system',
  ordered: 'lms',
  in_production: 'lms',
  shipped: undefined,
  cancelled: undefined,
};

export const actorLabel: Record<Actor, string> = {
  doctor: 'Doctor',
  lab: 'Lab',
  lms: 'LMS',
  system: 'Workflow',
};

export const STATIONS = ['Records', 'Design', 'Approval', 'Order', 'Production', 'Shipped'] as const;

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
