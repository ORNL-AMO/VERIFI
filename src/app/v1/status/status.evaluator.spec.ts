import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbFacilityReport, getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { calendarizedMeter, facility, group, meter, monthlyData, reading, account } from '@app/v1/data/meters/facility-meters.testing';
import { evaluateWorkspaceStatus, isOlderThanThreshold } from './status.evaluator';
import { StatusRuleCode } from './status.models';
import { getNewIdbAccountReport } from '@data/models/idbModels/accountReport';
import { getNewIdbAccount } from '@data/models/idbModels/account';

describe('v1 workspace status evaluator', () => {
  it('asks about the matching utility until that owner sets or explicitly turns off its goal', () => {
    const defaults = getNewIdbAccount().sustainabilityQuestions;
    const questions = { ...defaults, energyReductionGoal: false };
    const energy = meter({});
    const water = meter({ guid: 'water-a', source: 'Water Intake' });
    const value = snapshot({ account: account({ sustainabilityQuestions: questions }), meters: [energy, water],
      facilities: [facility({ sustainabilityQuestions: questions })] });
    const energyMonth = calendarizedMeter(energy, [monthlyData({ hasMeterData: true, energyUse: 0 })]);
    const waterMonth = calendarizedMeter(water, [monthlyData({ hasMeterData: true, energyConsumption: 42 })]);
    const goalCodes = (input: AccountWorkspaceSnapshot, data: ReturnType<typeof calendarizedMeter>[]) =>
      evaluate(input, data).findings.filter(item => item.code.startsWith('goal.')).map(item => [item.entity.guid, item.code]);

    expect(goalCodes(value, [])).toEqual([]);
    expect(goalCodes(value, [energyMonth])).toEqual([['account-a', 'goal.energy.setup'], ['facility-a', 'goal.energy.setup']]);
    expect(goalCodes(value, [waterMonth])).toEqual([['account-a', 'goal.water.setup'], ['facility-a', 'goal.water.setup']]);
    expect(goalCodes(value, [energyMonth, waterMonth])).toHaveLength(4);
    const updated = { ...value, facilities: [facility({ sustainabilityQuestions: { ...defaults, waterGoalOffConfirmed: true } })] };
    expect(goalCodes(updated, [energyMonth, waterMonth])).toEqual([['account-a', 'goal.energy.setup'], ['account-a', 'goal.water.setup']]);
  });

  it('offers facility energy analysis only with a valid goal and a complete eligible fiscal baseline', () => {
    const energy = meter({ groupId: 'group-a' });
    const questions = { ...getNewIdbAccount().sustainabilityQuestions, energyReductionBaselineYear: 2023 };
    const value = snapshot({ meters: [energy], facilities: [facility({ sustainabilityQuestions: questions,
      fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: true })] });
    const months = Array.from({ length: 12 }, (_, index) => monthlyData({
      year: 2024, monthNumValue: 6 + index, hasMeterData: true, energyUse: 100
    }));
    const finding = (input: AccountWorkspaceSnapshot, data = months) =>
      evaluate(input, [calendarizedMeter(energy, data)]).findings.find(item => item.code === 'facility.analysis.energy.create');
    expect(finding(value, months.slice(0, 6))).toBeUndefined();
    expect(finding(value, months.map((month, index) => index === 6 ? { ...month, hasMeterData: false } : month))).toBeUndefined();
    expect(finding(value)).toMatchObject({ evidence: { baselineYear: 2025 } });
    expect(finding({ ...value, meters: [{ ...energy, groupId: undefined }] })).toBeUndefined();
    const secondMeter = meter({ guid: 'meter-b', groupId: 'group-a' });
    const twoMeters = { ...value, meters: [energy, secondMeter] };
    const complementaryMonths = [calendarizedMeter(energy, months.slice(0, 6)), calendarizedMeter(secondMeter, months.slice(6))];
    expect(codes(evaluate(twoMeters, complementaryMonths))).not.toContain('facility.analysis.energy.create');
    expect(finding(twoMeters)).toBeUndefined();
    expect(finding({ ...value, meterGroups: [] })).toBeUndefined();
    expect(finding({ ...value, facilityAnalyses: [facilityAnalysis('analysis-a', [])] })).toBeUndefined();
    expect(finding({ ...value, facilities: [{ ...value.facilities[0],
      sustainabilityQuestions: { ...questions, energyReductionGoal: false, energyGoalOffConfirmed: true } }] })).toBeUndefined();
  });
  it('keeps status available and uses numeric names saved by spreadsheet imports', () => {
    const result = evaluate(snapshot({
      facilities: [facility({ name: 1001 as unknown as string })],
      meters: [meter({ name: 204 as unknown as string })],
      meterData: [],
      predictors: []
    }));

    expect(result.findings.find(finding => finding.code === 'facility.predictors.missing')?.entity.name).toBe('1001');
    expect(result.findings.find(finding => finding.code === 'meter.data.missing')?.entity.name).toBe('204');
  });

  it('reports only selected regression checks and retains their severity', () => {
    const group = analysisGroup({ analysisType: 'regression', isGeneratedModel: true, selectedModelId: 'selected',
      regressionModelYear: 2026, regressionConstant: 12,
      models: [
        { modelId: 'unselected', predictorVariables: [], isValid: false, modelValidationNotes: ['Unselected check'] },
        { modelId: 'selected', predictorVariables: [], isValid: false, SEPValidationPass: false,
          modelValidationNotes: ['Model p-value'], dataValidationNotes: ['Predictor range'], modelNotes: ['Negative constant'] }
      ] });
    const input = snapshot({ facilityAnalyses: [facilityAnalysis('analysis-a', [group])] });
    const warning = evaluate(input).findings.find(item => item.code === 'analysis-group.model.invalid');
    expect(warning).toMatchObject({ severity: 'warning', evidence: {
      modelId: 'selected', checks: ['Critical: Model p-value', 'Moderate: Predictor range', 'Minor: Negative constant']
    } });
    expect(codes(evaluate({ ...input, facilityAnalyses: [facilityAnalysis('analysis-a', [{ ...group, selectedModelId: undefined }])] })))
      .not.toContain('analysis-group.model.invalid');
  });

  it('applies inherited and overridden weather gap settings without suppressing source changes or confirmed missing data', () => {
    const baseline = snapshot({ predictors: [predictor({ predictorType: 'Weather', weatherDataType: 'HDD' })] });
    const gap = predictorData({ weatherDataWarning: true, weatherSourceEvidence: { longestGapMinutes: 1080, missingSource: false } });
    const old = predictorData({ weatherDataWarning: true });
    const disabled = { ...baseline, account: { ...baseline.account, weatherGapSettings: { enabled: false, thresholdHours: 12 } } };
    const warns = (value: AccountWorkspaceSnapshot, row: IdbPredictorData) =>
      codes(evaluate({ ...value, predictorData: [row] })).includes('predictor.weather.warning');

    expect(warns(baseline, gap)).toBe(true);
    expect(warns(baseline, old)).toBe(true);
    expect(warns(disabled, gap)).toBe(false);
    expect(warns(disabled, old)).toBe(false);
    expect(warns(disabled, { ...old, weatherDataChanged: true })).toBe(true);
    expect(warns(disabled, { ...gap, weatherSourceEvidence: { longestGapMinutes: 0, missingSource: true } })).toBe(true);
    const overridden = (thresholdHours: number) => ({
      ...disabled, facilities: [{ ...baseline.facilities[0], weatherGapSettings: { enabled: true, thresholdHours, useAccountSettings: false } }]
    });
    expect(warns(overridden(17), gap)).toBe(true);
    expect(warns(overridden(18), gap)).toBe(false);
  });
  it('derives Emissions selection readiness from current owned sources without altering saved references', () => {
    const value = snapshot();
    const report = { ...getNewIdbAccountReport(value.account, [...value.facilities], [...value.meterGroups]),
      guid: 'emissions', reportType: 'betterClimate' as const, baselineYear: 2022, reportYear: 2022 };
    report.betterClimateReportSetup.selectMeterData = true;
    const selected = { ...value, accountReports: [report] };
    const saved = structuredClone(report);
    expect(entityCodes(evaluate(selected), report.guid)).not.toContain('report.data.incomplete');
    expect(entityCodes(evaluate({ ...selected, meterGroups: [] }), report.guid)).toContain('report.data.incomplete');
    expect(report).toEqual(saved);
  });
  it('defaults an Emissions report with omitted setup without changing the saved record', () => {
    const value = snapshot();
    const report = { ...getNewIdbAccountReport(value.account, [...value.facilities], [...value.meterGroups]),
      guid: 'emissions', reportType: 'betterClimate' as const, baselineYear: 2022, reportYear: 2022 };
    delete (report as Partial<IdbAccountReport>).betterClimateReportSetup;
    const selected = { ...value, accountReports: [report] }, before = structuredClone(selected);
    expect(entityCodes(evaluate(selected), report.guid)).not.toContain('report.data.incomplete');
    expect(entityCodes(evaluate({ ...selected, meters: [] }), report.guid)).toContain('report.data.incomplete');
    expect(selected).toEqual(before);
  });

  it('derives Data Quality selection readiness from owned records rather than a stale saved missingSelection flag', () => {
    const report = { ...getNewIdbFacilityReport('facility-a', 'account-a', 'dataQuality', []), guid: 'quality-report' };
    report.dataQualityReportSettings = { ...report.dataQualityReportSettings,
      selectedMode: 'manual', selectedMeterIds: ['meter-a'], missingSelection: true };
    const value = snapshot({ facilityReports: [report] });
    expect(entityCodes(evaluate(value), report.guid)).not.toContain('report.data.incomplete');
    report.dataQualityReportSettings.missingSelection = false;
    expect(entityCodes(evaluate({ ...value, meters: [] }), report.guid)).toContain('report.data.incomplete');
    expect(report.dataQualityReportSettings.missingSelection).toBe(false);
  });
  it('suppresses only range findings and restores them when re-enabled or overridden', () => {
    const amounts = [10, 10, 11, 12, 100];
    const value = snapshot({
      predictors: [predictor({ predictorType: 'Weather', weatherDataType: 'CDD' })],
      meterData: amounts.map((amount, index) => reading({ guid: `m${index}`, month: index + 1, totalEnergyUse: amount, totalCost: amount * 2 })),
      predictorData: amounts.map((amount, index) => predictorData({ guid: `p${index}`, month: index + 1, amount, weatherDataChanged: true }))
    });
    const rangeCodes = ['meter.quality.consumption-outlier', 'meter.quality.cost-outlier', 'predictor.quality.outlier'];
    const enabled = evaluate(value);
    expect(codes(enabled)).toEqual(expect.arrayContaining(rangeCodes));
    const disabledValue = { ...value, account: { ...value.account, expectedRangeSettings: { enabled: false } } };
    const disabled = evaluate(disabledValue);
    expect(disabled.findings).toEqual(enabled.findings.filter(finding => !rangeCodes.includes(finding.code)));
    expect(codes(disabled)).toContain('predictor.weather.warning');
    expect(evaluate({ ...disabledValue, facilities: [{ ...value.facilities[0], expectedRangeSettings: { enabled: true, useAccountSettings: false } }] }).findings).toEqual(enabled.findings);
    expect(evaluate({ ...disabledValue, facilities: [{ ...value.facilities[0], expectedRangeSettings: { enabled: true, useAccountSettings: true } }] }).findings).toEqual(disabled.findings);
    expect(evaluate({ ...disabledValue, account: { ...disabledValue.account, expectedRangeSettings: { enabled: true } } }).findings).toEqual(enabled.findings);
  });

  it('retains the evidence used to dismiss meter and predictor outlier warnings', () => {
    const meterValue = meter({ source: 'Natural Gas', scope: 1, startingUnit: 'ft3' });
    const value = snapshot({
      meters: [meterValue],
      meterData: [10, 10, 10, 100, Infinity].map((amount, index) => reading({
        guid: `meter-${index}`, month: index + 1, totalEnergyUse: 0, totalVolume: amount, totalCost: amount
      })),
      predictorData: [0, 1, 2, 1, 2, 3, 4, 0].map((amount, index) => predictorData({
        guid: `regular-${index}`, month: index + 1, amount
      })).concat([
        predictorData({ guid: 'late-a', month: 7, amount: 100 }),
        predictorData({ guid: 'invalid-period', month: 13, amount: 130 }),
        predictorData({ guid: 'earlier', month: 5, amount: 120 }),
        predictorData({ guid: 'late-b', month: 7, amount: 110 }),
        predictorData({ guid: 'non-finite', month: 4, amount: Infinity })
      ])
    });

    expect(evaluate(value).findings.filter(finding => finding.code.endsWith('outlier'))).toEqual([
      {
        id: 'meter.quality.consumption-outlier:meter:meter-a',
        code: 'meter.quality.consumption-outlier',
        severity: 'warning',
        category: 'quality',
        entity: { kind: 'meter', guid: 'meter-a', name: meterValue.name, accountGuid: 'account-a', facilityGuid: 'facility-a' },
        evidence: { count: 1 }
      },
      {
        id: 'meter.quality.cost-outlier:meter:meter-a',
        code: 'meter.quality.cost-outlier',
        severity: 'warning',
        category: 'quality',
        entity: { kind: 'meter', guid: 'meter-a', name: meterValue.name, accountGuid: 'account-a', facilityGuid: 'facility-a' },
        evidence: { count: 1 }
      },
      {
        id: 'predictor.quality.outlier:predictor:predictor-a',
        code: 'predictor.quality.outlier',
        severity: 'warning',
        category: 'quality',
        entity: { kind: 'predictor', guid: 'predictor-a', name: 'Production', accountGuid: 'account-a', facilityGuid: 'facility-a' },
        evidence: { count: 4, periods: ['2026-05', '2026-07', 'invalid:invalid-period'] }
      }
    ]);
  });
  it('reports account and facility readiness without creating parent duplicates', () => {
    const emptyAccount = evaluate(snapshot({ facilities: [] }));
    expect(codes(emptyAccount)).toContain('account.facilities.missing');

    const emptyFacility = evaluate(snapshot({ meters: [], meterGroups: [], predictors: [] }));
    expect(codes(emptyFacility)).toEqual(expect.arrayContaining([
      'facility.meters.missing',
      'facility.predictors.missing'
    ]));
    expect(codes(emptyFacility)).not.toContain('facility.meter-groups.missing');

    const ungroupedFacility = evaluate(snapshot({ meterGroups: [] }));
    expect(codes(ungroupedFacility)).toContain('facility.meter-groups.missing');
  });

  it('suppresses derived meter and predictor findings when no data exists', () => {
    const result = evaluate(snapshot({ meterData: [], predictorData: [] }));
    expect(entityCodes(result, 'meter-a')).toEqual(expect.arrayContaining(['meter.data.missing']));
    expect(entityCodes(result, 'meter-a')).not.toEqual(expect.arrayContaining([
      'meter.data.gap', 'meter.currency.stale', 'meter.currency.behind-facility',
      'meter.quality.consumption-outlier', 'meter.quality.cost-outlier'
    ]));
    expect(entityCodes(result, 'predictor-a')).toEqual(['predictor.data.missing']);
  });

  it('reports independent meter problems together and honors the negative-value exception', () => {
    const configuredMeter = meter({ meterReadingDataApplication: 'fullMonth', canBeNegative: false });
    const duplicateNegative = [
      reading({ guid: 'r1', month: 1, year: 2026, totalEnergyUse: -5 }),
      reading({ guid: 'r2', month: 1, year: 2026, totalEnergyUse: 10 }),
      reading({ guid: 'r3', month: 3, year: 2026, totalEnergyUse: 15 })
    ];
    const result = evaluate(snapshot({ meters: [configuredMeter], meterData: duplicateNegative }));
    expect(entityCodes(result, configuredMeter.guid)).toEqual(expect.arrayContaining([
      'meter.data.duplicate-date', 'meter.data.negative', 'meter.data.gap'
    ]));

    const allowed = evaluate(snapshot({ meters: [{ ...configuredMeter, canBeNegative: true }], meterData: duplicateNegative }));
    expect(entityCodes(allowed, configuredMeter.guid)).not.toContain('meter.data.negative');
  });

  it('accepts the effective heat capacity displayed by meter settings without rewriting legacy data', () => {
    const naturalGasMeter = meter({
      source: 'Natural Gas',
      scope: 1,
      startingUnit: 'ft3',
      energyUnit: 'MMBtu',
      heatCapacity: undefined
    });
    const derivedDefault = evaluate(snapshot({ meters: [naturalGasMeter] }));
    expect(configurationFields(derivedDefault, naturalGasMeter.guid)).not.toContain('heatCapacity');

    const numericString = evaluate(snapshot({
      meters: [{ ...naturalGasMeter, heatCapacity: '0.001029' as unknown as number }]
    }));
    expect(configurationFields(numericString, naturalGasMeter.guid)).not.toContain('heatCapacity');

    const explicitlyInvalid = evaluate(snapshot({ meters: [{ ...naturalGasMeter, heatCapacity: -1 }] }));
    expect(configurationFields(explicitlyInvalid, naturalGasMeter.guid)).toContain('heatCapacity');
  });

  it('uses an explicit evaluation date and treats the exact staleness threshold as current', () => {
    expect(isOlderThanThreshold(new Date(2026, 0, 17), new Date(2026, 3, 17), 3)).toBe(false);
    expect(isOlderThanThreshold(new Date(2026, 0, 16), new Date(2026, 3, 17), 3)).toBe(true);
    expect(isOlderThanThreshold(new Date(2026, 1, 28), new Date(2026, 4, 31), 3)).toBe(false);
    expect(isOlderThanThreshold(new Date(2026, 1, 27), new Date(2026, 4, 31), 3)).toBe(true);
    expect(isOlderThanThreshold(new Date(2024, 1, 29), new Date(2024, 4, 31), 3)).toBe(false);
  });

  it('uses the calendarized last month for annual-meter currency checks', () => {
    const annualMeter = meter({ guid: 'meter-a', meterReadingDataApplication: 'fullYear' });
    const annualMonths = Array.from({ length: 12 }, (_, monthNumValue) => monthlyData({
      year: 2026,
      monthNumValue,
      month: new Date(2026, monthNumValue, 1).toLocaleString('en-US', { month: 'long' })
    }));
    const result = evaluate(
      snapshot({
        meters: [annualMeter],
        meterData: [reading({ guid: 'reading-a', meterId: annualMeter.guid, month: 1, year: 2026 })]
      }),
      [calendarizedMeter(annualMeter, annualMonths)],
      new Date(2027, 2, 1)
    );

    expect(entityCodes(result, annualMeter.guid)).not.toEqual(expect.arrayContaining([
      'meter.currency.stale',
      'meter.currency.behind-facility'
    ]));
  });

  it('keeps validation findings independent from meter display unit and basis preferences', () => {
    const original = snapshot();
    const withDisplayOverrides = snapshot({
      meters: [{ ...original.meters[0], displayEnergyUnit: 'GJ', displayEnergyIsSource: true }]
    });

    expect(evaluate(withDisplayOverrides).findings.map(finding => finding.code))
      .toEqual(evaluate(original).findings.map(finding => finding.code));
  });

  it('keeps historical gaps and final expected periods without treating post-closure readings as coverage', () => {
    const installedPredictor = predictor({ noLongerInUse: true, noLongerInUseYear: 2026, noLongerInUseMonth: 4,
      ignoreDateStatusChecks: true });
    const result = evaluate(snapshot({
      facilities: [facility({ closureMonth: '2026-06' })],
      meters: [meter({ meterReadingDataApplication: 'fullMonth', ignoreDateStatusChecks: true })],
      meterData: [
        reading({ guid: 'invalid', year: -1_000_000_000 }),
        reading({ guid: 'february', month: 2, totalEnergyUse: -5 }),
        reading({ guid: 'april', month: 4 }),
        reading({ guid: 'october', month: 10 })
      ],
      predictors: [installedPredictor],
      predictorData: [
        predictorData({ guid: 'february', month: 2 }),
        predictorData({ guid: 'april', month: 4 }),
        predictorData({ guid: 'october', month: 10 })
      ]
    }), [], new Date(2027, 0, 1));

    expect(result.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'meter.data.gap', evidence: expect.objectContaining({ periods: ['2026-03', '2026-05', '2026-06'] }) }),
      expect.objectContaining({ code: 'meter.data.negative' }),
      expect.objectContaining({ code: 'predictor.data.gap', evidence: expect.objectContaining({ periods: ['2026-03', '2026-05'] }) })
    ]));
    expect(codes(result).filter(code => code.includes('.currency.'))).toEqual([]);
  });

  it('accepts the annual reading for the closing calendar year even if saved in a later month', () => {
    const annualMeter = meter({ meterReadingDataApplication: 'fullYear' });
    const value = snapshot({
      facilities: [facility({ closureMonth: '2026-06' })],
      meters: [annualMeter],
      meterData: [reading({ guid: 'prior', year: 2025 }), reading({ guid: 'later', year: 2027 })]
    });
    const before = evaluate(value, [], new Date(2028, 0, 1));
    expect(before.findings).toContainEqual(expect.objectContaining({
      code: 'meter.data.gap', evidence: expect.objectContaining({ periods: ['2026'], reportingThrough: '2026' })
    }));
    const after = evaluate({ ...value, meterData: [...value.meterData, reading({ guid: 'final', year: 2026, month: 12 })] },
      [], new Date(2028, 0, 1));
    expect(entityCodes(after, annualMeter.guid).filter(code => code.startsWith('meter.currency') || code === 'meter.data.gap')).toEqual([]);
  });

  it('accepts a late backward bill only when calendarized coverage completes the closing month', () => {
    const backwardMeter = meter({ meterReadingDataApplication: 'backward' });
    const value = snapshot({
      facilities: [facility({ closureMonth: '2026-06' })],
      meters: [backwardMeter],
      meterData: [
        reading({ guid: 'march', month: 3, day: 10 }),
        reading({ guid: 'april', month: 4, day: 10 }),
        reading({ guid: 'may', month: 5, day: 10 }),
        reading({ guid: 'june', month: 6, day: 10 })
      ]
    });
    const may = monthlyData({ monthNumValue: 4, hasMeterData: true });
    const june = monthlyData({ monthNumValue: 5, hasMeterData: true });
    const asOf = new Date(2026, 7, 1);
    const before = evaluate(value, [calendarizedMeter(backwardMeter, [may, june])], asOf);
    expect(before.findings).toContainEqual(expect.objectContaining({
      code: 'meter.currency.behind-facility', evidence: { latestPeriod: '2026-05', reportingThrough: '2026-06' }
    }));

    const after = evaluate({ ...value, meterData: [...value.meterData, reading({ guid: 'july', month: 7, day: 10 })] },
      [calendarizedMeter(backwardMeter, [may, june])], asOf);
    expect(entityCodes(after, backwardMeter.guid).filter(code => code.startsWith('meter.currency'))).toEqual([]);
    const finalBill = evaluate({ ...value, meterData: [...value.meterData, reading({ guid: 'june-end', month: 6, day: 30 })] },
      [calendarizedMeter(backwardMeter, [may, june])], asOf);
    expect(entityCodes(finalBill, backwardMeter.guid).filter(code => code.startsWith('meter.currency'))).toEqual([]);
  });

  it('keeps the current reporting rules before a scheduled closure', () => {
    const value = snapshot({ facilities: [facility({ closureMonth: '2026-10' })], meterData: [reading({ year: 2025 })] });
    expect(entityCodes(evaluate(value, [], new Date(2026, 7, 1)), 'meter-a')).toContain('meter.currency.stale');
  });

  it('combines wall-clock staleness and facility lag into one primary currency finding', () => {
    const result = evaluate(
      snapshot({ meterData: [reading({ month: 1, year: 2025 })] }),
      [calendarizedMeter(meter({ guid: 'meter-b' }), [monthlyData({ year: 2026, monthNumValue: 2 })])],
      new Date(2026, 3, 17)
    );
    expect(entityCodes(result, 'meter-a').filter(code => code.startsWith('meter.currency'))).toEqual(['meter.currency.stale']);
    const finding = result.findings.find(item => item.code === 'meter.currency.stale' && item.entity.guid === 'meter-a');
    expect(finding?.evidence.facilityLatestPeriod).toBe('2026-03');
  });

  it('honors date, retirement, weather, and predictor negative-value exceptions independently', () => {
    const predictorValue = predictor({
      predictorType: 'Weather',
      canBeNegative: true,
      ignoreWeatherDataWarning: true,
      noLongerInUse: true,
      noLongerInUseMonth: 2,
      noLongerInUseYear: 2026
    });
    const result = evaluate(snapshot({
      predictors: [predictorValue],
      predictorData: [predictorData({ amount: -2, month: 3, year: 2026, weatherDataWarning: true })]
    }), [], new Date(2027, 0, 1));
    expect(entityCodes(result, predictorValue.guid)).not.toEqual(expect.arrayContaining([
      'predictor.data.negative', 'predictor.currency.stale', 'predictor.weather.warning'
    ]));
  });

  it('reports Predictor outliers with affected periods and revised Weather source data', () => {
    const predictorValue = predictor({ predictorType: 'Weather', weatherDataType: 'CDD' });
    const result = evaluate(snapshot({
      predictors: [predictorValue],
      predictorData: [
        predictorData({ guid: 'p1', month: 1, amount: 10 }),
        predictorData({ guid: 'p2', month: 2, amount: 10 }),
        predictorData({ guid: 'p3', month: 3, amount: 11 }),
        predictorData({ guid: 'p4', month: 4, amount: 12, weatherDataChanged: true }),
        predictorData({ guid: 'p5', month: 5, amount: 100 })
      ]
    }));

    expect(entityCodes(result, predictorValue.guid)).toEqual(expect.arrayContaining([
      'predictor.weather.warning',
      'predictor.quality.outlier'
    ]));
    expect(result.findings.find(finding => finding.code === 'predictor.quality.outlier')?.evidence)
      .toEqual({ count: 1, periods: ['2026-05'] });
  });

  it('keeps legacy zero-MAD Predictor data out of the outlier rule', () => {
    const result = evaluate(snapshot({
      predictorData: [
        predictorData({ guid: 'p1', month: 1, amount: 10 }),
        predictorData({ guid: 'p2', month: 2, amount: 10 }),
        predictorData({ guid: 'p3', month: 3, amount: 10 }),
        predictorData({ guid: 'p4', month: 4, amount: 100 })
      ]
    }));

    expect(entityCodes(result, 'predictor-a')).not.toContain('predictor.quality.outlier');
  });

  it.each(['analysis', 'savings'] as const)('allows a facility %s report baseline year and rejects earlier years or a foreign-facility analysis', type => {
    const analysis = facilityAnalysis('analysis-a', [], { baselineYear: 2022 });
    const report = getNewIdbFacilityReport('facility-a', 'account-a', type, []);
    report.analysisItemId = analysis.guid;
    report.analysisReportSettings.reportYear = 2022;
    report.savingsReportSettings.endMonth = 11;
    report.savingsReportSettings.endYear = 2022;
    expect(entityCodes(evaluate(snapshot({ facilityAnalyses: [analysis], facilityReports: [report] })), report.guid)).not.toContain('report.dates.invalid');
    report.analysisReportSettings.reportYear = 2021;
    report.savingsReportSettings.endYear = 2021;
    expect(entityCodes(evaluate(snapshot({ facilityAnalyses: [analysis], facilityReports: [report] })), report.guid)).toContain('report.dates.invalid');
    const foreign = { ...analysis, facilityId: 'other-facility' };
    expect(entityCodes(evaluate(snapshot({ facilityAnalyses: [foreign], facilityReports: [report] })), report.guid)).toContain('report.analysis.invalid');
  });

  it('keeps account Savings inventory period errors aligned with Setup', () => {
    const value = snapshot();
    const linked = { guid: 'savings-analysis', accountId: value.account.guid, baselineYear: 2022, name: 'Savings', facilityAnalysisItems: [] } as unknown as IdbAccountAnalysisItem;
    const report = { ...getNewIdbAccountReport(value.account, [...value.facilities], []), reportType: 'accountSavings' as const, endMonth: 11, endYear: 2023 };
    report.accountSavingsReportSetup.analysisItemId = linked.guid;
    const input = { ...value, accountAnalyses: [linked], accountReports: [report] };
    expect(entityCodes(evaluate(input), report.guid)).not.toContain('report.dates.invalid');
    report.endYear = 2022;
    expect(entityCodes(evaluate(input), report.guid)).toContain('report.dates.invalid');
    report.endYear = 2023; report.endMonth = 12;
    expect(entityCodes(evaluate(input), report.guid)).toContain('report.configuration.invalid');
  });
  it('flags a Savings month before the start of its fiscal baseline year', () => {
    const analysis = facilityAnalysis('analysis-a', [], { baselineYear: 2022 });
    const report = getNewIdbFacilityReport('facility-a', 'account-a', 'savings', []);
    report.analysisItemId = analysis.guid;
    report.savingsReportSettings.endYear = 2022;
    const input = snapshot({ facilities: [facility({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 9, fiscalYearCalendarEnd: false })],
      facilityAnalyses: [analysis], facilityReports: [report] });
    report.savingsReportSettings.endMonth = 5;
    expect(entityCodes(evaluate(input), report.guid)).toContain('report.dates.invalid');
    report.savingsReportSettings.endMonth = 9;
    expect(entityCodes(evaluate(input), report.guid)).not.toContain('report.dates.invalid');
  });

  it('derives Cost Savings rate completeness and analysis eligibility without repairing saved flags', () => {
    const analysis = facilityAnalysis('cost-analysis', [analysisGroup()], { baselineYear: 2022 });
    const report = getNewIdbFacilityReport('facility-a', 'account-a', 'costSavings', []);
    report.analysisItemId = analysis.guid;
    Object.assign(report.costSavingsReportSettings, { endYear: 2022, endMonth: 0, isDataComplete: false, unitCostTable: { 2022: { 'group-a': 0 } } });
    const input = snapshot({ facilityAnalyses: [analysis], facilityReports: [report] });
    expect(entityCodes(evaluate(input), report.guid)).not.toContain('report.data.incomplete');
    expect(report.costSavingsReportSettings.isDataComplete).toBe(false);
    report.costSavingsReportSettings.isDataComplete = true;
    delete report.costSavingsReportSettings.unitCostTable[2022]['group-a'];
    expect(entityCodes(evaluate(input), report.guid)).toContain('report.data.incomplete');
    analysis.energyIsSource = true;
    expect(entityCodes(evaluate(input), report.guid)).toContain('report.analysis.invalid');
  });

  it('reports analysis, account-analysis, and report setup errors', () => {
    const facilityAnalysis = {
      guid: 'analysis-a', accountId: 'account-a', facilityId: 'facility-a', name: '', groups: [],
      baselineYear: undefined, hasBanking: true, bankedAnalysisItemId: undefined
    } as unknown as IdbAnalysisItem;
    const accountAnalysis = {
      guid: 'account-analysis-a', accountId: 'account-a', name: '', baselineYear: undefined,
      facilityAnalysisItems: []
    } as unknown as IdbAccountAnalysisItem;
    const facilityReport = {
      guid: 'facility-report-a', accountId: 'account-a', facilityId: 'facility-a', name: '',
      facilityReportType: 'unknown'
    } as unknown as IdbFacilityReport;
    const accountReport = {
      guid: 'account-report-a', accountId: 'account-a', name: '', reportType: 'unknown',
      analysisReportSetup: {}, betterPlantsReportSetup: {}, performanceReportSetup: {}, accountSavingsReportSetup: {}
    } as unknown as IdbAccountReport;
    const result = evaluate(snapshot({ facilityAnalyses: [facilityAnalysis], accountAnalyses: [accountAnalysis], facilityReports: [facilityReport], accountReports: [accountReport] }));

    expect(entityCodes(result, facilityAnalysis.guid)).toContain('analysis.configuration.invalid');
    expect(entityCodes(result, accountAnalysis.guid)).toContain('account-analysis.configuration.invalid');
    expect(entityCodes(result, facilityReport.guid)).toContain('report.configuration.invalid');
    expect(entityCodes(result, accountReport.guid)).toContain('report.configuration.invalid');
  });

  it('requires owned predictor readings through the last month of a user-defined regression period', () => {
    const regression = analysisGroup({
      analysisType: 'regression', regressionConstant: 1, regressionStartYear: 2026, regressionEndYear: 2026,
      regressionModelStartMonth: 0, regressionModelEndMonth: 11,
      predictorVariables: [{ id: 'predictor-a', production: true, productionInAnalysis: true, regressionCoefficient: 1 }]
    });
    const readings = Array.from({ length: 12 }, (_, index) => predictorData({ guid: `predictor-${index}`, month: index + 1 }));
    const value = snapshot({ facilityAnalyses: [facilityAnalysis('analysis-a', [regression])], predictorData: readings });
    const calendarized = [calendarizedMeter(value.meters[0],
      Array.from({ length: 12 }, (_, monthNumValue) => monthlyData({ year: 2026, monthNumValue })))];
    const groupFinding = (input: AccountWorkspaceSnapshot) => evaluate(input, calendarized).findings.find(
      item => item.entity.guid === 'analysis-a:group-a' && item.code === 'analysis-group.setup.invalid'
    );

    expect(groupFinding(value)).toBeUndefined();
    expect(groupFinding({
      ...value,
      predictorData: [...readings.slice(0, -1), { ...readings[11], facilityId: 'other-facility' }]
    })?.evidence).toEqual({ reasons: ['invalidModelDateSelection'], analysisType: 'regression' });
  });

  it('rejects circular banking sources and unusable matching source groups', () => {
    const currentGroup = analysisGroup({ applyBanking: true, bankedAnalysisYear: 2025, newBaselineYear: 2026 });
    const sourceGroup = analysisGroup({ analysisType: 'skip' });
    const current = facilityAnalysis('current', [currentGroup], {
      hasBanking: true, bankedAnalysisItemId: 'source'
    });
    const source = facilityAnalysis('source', [sourceGroup], {
      hasBanking: true, bankedAnalysisItemId: 'current'
    });

    const result = evaluate(snapshot({ facilityAnalyses: [current, source] }));
    const analysisFinding = result.findings.find(item => item.entity.guid === current.guid
      && item.code === 'analysis.configuration.invalid');
    const groupFinding = result.findings.find(item => item.entity.guid === `${current.guid}:group-a`
      && item.code === 'analysis-group.setup.invalid');

    expect(analysisFinding?.evidence.reasons).toEqual(expect.arrayContaining(['bankingError']));
    expect(groupFinding?.evidence.reasons).toContain('bankingSourceGroupUnavailable');
  });

  it('uses readable analysis group labels while keeping finding IDs stable', () => {
    const groupGuid = 'a19k703xy';
    const analysis = facilityAnalysis('analysis-a', [analysisGroup({ idbGroupId: groupGuid })], { name: 'Boiler performance' });
    const meterGroup = group({ guid: groupGuid, name: 'Steam' });
    const input = snapshot({ facilityAnalyses: [analysis], meterGroups: [meterGroup] });
    const finding = (value: AccountWorkspaceSnapshot) => evaluate(value).findings.find(
      item => item.entity.kind === 'analysis-group' && item.code === 'analysis-group.setup.invalid'
    )!;

    const named = finding(input);
    expect(named.entity.name).toBe('Boiler performance · Steam');
    for (const meterGroups of [[], [{ ...meterGroup, name: groupGuid }], [{ ...meterGroup, facilityId: 'other-facility' }]]) {
      const fallback = finding({ ...input, meterGroups });
      expect(fallback.entity.name).toBe('Boiler performance · Meter group 1');
      expect(fallback.id).toBe(named.id);
    }
  });

  it('propagates an invalid banking dependency without duplicating the consumer finding', () => {
    const current = facilityAnalysis('current', [analysisGroup()], {
      hasBanking: true, bankedAnalysisItemId: 'source'
    });
    const source = facilityAnalysis('source', [analysisGroup()], { name: ' ' });

    const result = evaluate(snapshot({ facilityAnalyses: [current, source] }));
    const findings = result.findings.filter(item => item.entity.guid === current.guid
      && item.code === 'analysis.configuration.invalid');

    expect(findings).toHaveLength(1);
    expect(findings[0].evidence.reasons).toEqual(expect.arrayContaining(['bankingError', 'bankingSourceInvalid']));
  });

  it('rejects an applied banking year beyond complete source predictor inputs', () => {
    const currentGroup = analysisGroup({ applyBanking: true, bankedAnalysisYear: 2023, newBaselineYear: 2024 });
    const sourceGroup = analysisGroup({
      analysisType: 'regression', isGeneratedModel: true, regressionModelYear: 2020, regressionConstant: 1,
      selectedModelId: 'model-a', models: [{
        modelId: 'model-a', isValid: true,
        predictorVariables: [{ id: 'predictor-a', name: 'Production' }]
      }],
      predictorVariables: [{
        id: 'predictor-a', name: 'Production', production: true, productionInAnalysis: true,
        regressionCoefficient: 1
      }]
    });
    const current = facilityAnalysis('current', [currentGroup], {
      baselineYear: 2023, hasBanking: true, bankedAnalysisItemId: 'source'
    });
    const source = facilityAnalysis('source', [sourceGroup], { baselineYear: 2020 });
    const value = snapshot({
      facilityAnalyses: [current, source],
      predictorData: [2020, 2021].flatMap(year => Array.from({ length: 12 }, (_, month) => predictorData({
        guid: `predictor-a-${year}-${month}`,
        year,
        month: month + 1
      })))
    });
    const calendarized = [calendarizedMeter(value.meters[0], [2020, 2021, 2022, 2023, 2024, 2025]
      .flatMap(year => Array.from({ length: 12 }, (_, monthNumValue) => monthlyData({ year, monthNumValue }))))];

    const result = evaluate(value, calendarized);
    const groupFinding = result.findings.find(item => item.entity.guid === 'current:group-a'
      && item.code === 'analysis-group.setup.invalid');

    expect(groupFinding?.evidence.reasons).toContain('bankingAppliedYearOutOfRange');
  });
});

function facilityAnalysis(
  guid: string,
  groups: IdbAnalysisItem['groups'],
  overrides: Partial<IdbAnalysisItem> = {}
): IdbAnalysisItem {
  return {
    guid, accountId: 'account-a', facilityId: 'facility-a', name: guid,
    analysisCategory: 'energy', energyIsSource: false, energyUnit: 'MMBtu', waterUnit: 'gal',
    baselineYear: 2026, hasBanking: false, groups, ...overrides
  } as IdbAnalysisItem;
}

function analysisGroup(overrides: Record<string, unknown> = {}): IdbAnalysisItem['groups'][number] {
  return {
    idbGroupId: 'group-a', analysisType: 'absoluteEnergyConsumption', predictorVariables: [],
    specifiedMonthlyPercentBaseload: false, monthlyPercentBaseload: [], dataAdjustments: [], baselineAdjustmentsV2: [],
    isGeneratedModel: false, maxModelVariables: 4, applyBanking: false, ...overrides
  } as IdbAnalysisItem['groups'][number];
}

function snapshot(overrides: Partial<AccountWorkspaceSnapshot> = {}): AccountWorkspaceSnapshot {
  const meterValue = meter({ guid: 'meter-a', groupId: 'group-a', meterReadingDataApplication: 'fullMonth' });
  return { homeDashboards: [], homeOwners: [],
    account: account({ dataStalenessSettings: { enabled: true, thresholdMonths: 3 } }),
    facilities: [facility({ dataStalenessSettings: { enabled: true, thresholdMonths: 3, useAccountSettings: true } })],
    meters: [meterValue],
    meterData: [reading({ guid: 'reading-a', month: 3, year: 2026 })],
    meterGroups: [group({ guid: 'group-a' })],
    predictors: [predictor()],
    predictorData: [predictorData()],
    facilityAnalyses: [],
    accountAnalyses: [],
    accountReports: [],
    facilityReports: [],
    customEmissions: [],
    customFuels: [],
    customGWPs: [],
    energyUseGroups: [],
    savedVisualizations: [], energyUseEquipment: [],
    ...overrides
  };
}

function predictor(overrides: Partial<IdbPredictor> = {}): IdbPredictor {
  return {
    guid: 'predictor-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Production',
    predictorType: 'Standard', canBeNegative: false, ignoreDateStatusChecks: false,
    ...overrides
  } as IdbPredictor;
}

function predictorData(overrides: Partial<IdbPredictorData> = {}): IdbPredictorData {
  return {
    guid: 'predictor-data-a', accountId: 'account-a', facilityId: 'facility-a', predictorId: 'predictor-a',
    month: 3, year: 2026, amount: 10, weatherDataWarning: false, weatherOverride: false,
    ...overrides
  } as IdbPredictorData;
}

function evaluate(value: AccountWorkspaceSnapshot, calendarized?: ReturnType<typeof calendarizedMeter>[], asOfDate = new Date(2026, 3, 17)) {
  const resolvedCalendarized = calendarized ?? (value.meters[0]
    ? [calendarizedMeter(value.meters[0], [monthlyData({ year: 2026, monthNumValue: 2 })])]
    : []);
  return evaluateWorkspaceStatus({ snapshot: value, calendarizedMeters: resolvedCalendarized, revision: 7, asOfDate });
}

function codes(result: ReturnType<typeof evaluate>): StatusRuleCode[] {
  return result.findings.map(item => item.code);
}

function entityCodes(result: ReturnType<typeof evaluate>, guid: string): StatusRuleCode[] {
  return result.findings.filter(item => item.entity.guid === guid).map(item => item.code);
}

function configurationFields(result: ReturnType<typeof evaluate>, guid: string): string[] {
  const finding = result.findings.find(item => item.entity.guid === guid && item.code === 'meter.configuration.invalid');
  return (finding?.evidence.fields as string[] | undefined) ?? [];
}
