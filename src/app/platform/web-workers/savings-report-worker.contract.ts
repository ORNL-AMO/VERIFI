import { FacilitySavingsRequest, FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { AccountSavingsRequest, AccountSavingsResult } from '@domain/calculations/savings-report-calculations/account-savings-calculation';

export type SavingsReportWorkerRequest = { readonly operation: 'facility'; readonly input: FacilitySavingsRequest }
  | { readonly operation: 'account'; readonly input: AccountSavingsRequest };
export type SavingsReportWorkerResponse = { readonly ok: true; readonly operation: 'facility'; readonly value: FacilitySavingsResult }
  | { readonly ok: true; readonly operation: 'account'; readonly value: AccountSavingsResult }
  | { readonly ok: false; readonly message: string };
