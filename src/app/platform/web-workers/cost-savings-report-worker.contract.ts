import { CostSavingsRequest, CostSavingsResult, CostRatePreparation } from '@domain/reports/cost-savings-report';

export type CostSavingsWorkerRequest = { readonly operation: 'report'; readonly input: CostSavingsRequest }
  | { readonly operation: 'rates'; readonly input: CostSavingsRequest };
export type CostSavingsWorkerResponse = { readonly ok: true; readonly operation: 'report'; readonly value: CostSavingsResult }
  | { readonly ok: true; readonly operation: 'rates'; readonly value: CostRatePreparation }
  | { readonly ok: false; readonly message: string };
