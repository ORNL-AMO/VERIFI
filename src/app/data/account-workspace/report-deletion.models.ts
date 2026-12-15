import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';

export type ReviewedReportDeletion = {
  readonly accountGuid: string;
  readonly otherImpactsEnabled: boolean;
  readonly accountReports: readonly IdbAccountReport[];
  readonly facilityReports: readonly IdbFacilityReport[];
};
