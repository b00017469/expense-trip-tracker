import { REPORT_STATUSES } from '@shared/reportStatuses.js';

export const STATUS_LABELS = {
  [REPORT_STATUSES.DRAFT]: 'Черновик',
  [REPORT_STATUSES.SUBMITTED]: 'На проверке',
  [REPORT_STATUSES.CLARIFICATION_REQUESTED]: 'Нужны уточнения',
  [REPORT_STATUSES.APPROVED]: 'Утверждён',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}
