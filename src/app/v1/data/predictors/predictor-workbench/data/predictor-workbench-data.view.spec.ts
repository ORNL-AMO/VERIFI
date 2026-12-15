import { getNewIdbPredictor, type WeatherDataType } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { predictorWorkbenchHistory, yearlyPredictorData } from './predictor-workbench-data.view';

function history(points: readonly [number, number, number][], weatherDataType?: WeatherDataType) {
  const snapshot = visualizationSnapshot();
  const facility = { ...snapshot.facilities[0], fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
  const predictor = {
    ...getNewIdbPredictor(snapshot.account.guid, facility.guid),
    name: 'Test predictor',
    predictorType: weatherDataType ? 'Weather' as const : 'Standard' as const,
    ...(weatherDataType ? { weatherDataType } : {})
  };
  const predictorData = points.map(([year, month, amount], index) => ({
    ...getNewIdbPredictorData(predictor), guid: `row-${index}`, year, month, amount
  }));
  return { facility, predictor, result: predictorWorkbenchHistory({
    ...snapshot, facilities: [facility], predictors: [predictor], predictorData
  }, facility, predictor) };
}

describe('predictor workbench data', () => {
  it('uses the same saved observations for monthly charts and annual data, with an equal fiscal YTD cutoff', () => {
    const { facility, predictor, result } = history([
      [2023, 7, 0], [2023, 9, 9], [2023, 9, 99], [2023, 10, 4], [2024, 7, -2], [2024, 8, 3], [2024, 9, NaN]
    ]);
    if (result.state !== 'ready') throw new Error(result.message);
    expect(result.monthlyRows.slice(0, 4).map(row => [row.periodLabel, row.values['value']])).toEqual([
      ['Jul 2023', 0], ['Aug 2023', null], ['Sep 2023', null], ['Oct 2023', 4]
    ]);
    expect(result.comparison.months[0]).toBe('Jul');
    expect(result.comparison.panels[0].years[0].points.slice(0, 4).map(point => point.observation.value)).toEqual([0, null, null, 4]);
    const full = yearlyPredictorData(result.months, facility, predictor, false);
    expect(full.rows.map(row => [row.periodLabel, row.values['value'], row.observedMonths, row.expectedMonths]))
      .toEqual([['FY 2024', 4, 2, 12], ['FY 2025', 1, 2, 12]]);
    const ytd = yearlyPredictorData(result.months, facility, predictor, true);
    expect(ytd.context?.label).toBe('YTD through August · 2 months');
    expect(ytd.rows.map(row => [row.periodLabel, row.values['value'], row.observedMonths, row.expectedMonths]))
      .toEqual([['FY 2024 YTD', 0, 1, 2], ['FY 2025 YTD', 1, 2, 2]]);
  });

  it.each([
    ['HDD', 30], ['CDD', 30], ['precipitation', 30], ['dryBulbTemp', 15], ['relativeHumidity', 15]
  ] as const)('uses the correct annual operation for %s without filling a missing month', (type, expected) => {
    const { facility, predictor, result } = history([[2024, 7, 10], [2024, 9, 20]], type);
    if (result.state !== 'ready') throw new Error(result.message);
    expect(yearlyPredictorData(result.months, facility, predictor, false).rows[0]).toMatchObject({
      values: { value: expected }, observedMonths: 2, expectedMonths: 12
    });
  });

  it('does not chart a history with no usable values', () => {
    expect(history([[2024, 1, 8], [2024, 1, 9], [2024, 2, NaN]]).result.state).toBe('empty');
  });
});
