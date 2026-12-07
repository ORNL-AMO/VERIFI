import { getEmissionsReportSetup, resolveEmissionsReportSetup } from './accountReport';

describe('Emissions report settings defaults', () => {
  it.each([undefined, null])('resolves omitted settings (%s) to the existing defaults', settings => {
    expect(resolveEmissionsReportSetup(settings)).toEqual(getEmissionsReportSetup());
  });

  it('fills partial settings while retaining explicit choices and unknown saved fields without mutation', () => {
    const saved = { emissionsDisplay: 'market' as const, includeAbsoluteEmissions: false, futureSetting: 'keep' };
    expect(resolveEmissionsReportSetup(saved)).toEqual({ ...getEmissionsReportSetup(), ...saved });
    expect(saved).toEqual({ emissionsDisplay: 'market', includeAbsoluteEmissions: false, futureSetting: 'keep' });
  });
});
