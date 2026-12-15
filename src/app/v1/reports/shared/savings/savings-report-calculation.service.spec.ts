import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { SavingsReportCalculationService } from './savings-report-calculation.service';

describe('Savings synchronous fallback', () => {
  afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });
  it('returns the same typed account result without Workers and surfaces invalid periods', async () => {
    vi.stubGlobal('Worker', undefined);
    const original = analysisReportFixture('water');
    const snapshot = { ...original, account: { ...original.account, isSingleFacilityCompany: false } };
    const input = { inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 5, endYear: 2023 } };
    const service = TestBed.inject(SavingsReportCalculationService);
    await expect(firstValueFrom(service.execute({ operation: 'account', input }))).resolves.toEqual(calculateAccountSavings(input));
    await expect(firstValueFrom(service.execute({ operation: 'account', input: { ...input, period: { ...input.period, endMonth: 12 } } })))
      .rejects.toThrow('reporting period');
  });
});
