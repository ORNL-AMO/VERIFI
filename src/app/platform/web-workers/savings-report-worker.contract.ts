import { FacilitySavingsRequest, FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';

export type SavingsReportWorkerRequest = { readonly operation: 'facility'; readonly input: FacilitySavingsRequest };
export type SavingsReportWorkerResponse = { readonly ok: true; readonly operation: 'facility'; readonly value: FacilitySavingsResult }
  | { readonly ok: false; readonly message: string };
