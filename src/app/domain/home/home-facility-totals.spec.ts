import { homeFacilityTotalPlan, homeFacilityTotals, homeFiscalYears, twelveUtilityMonthsThrough } from './home-facility-totals';
import { homeUtilityScope } from './home-utilities';
import { homeUtilityFixture } from './testing/home-utility-fixtures';
import { resolveCalendarizedUtility } from '../visualizations/utility/utility-calendarized';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';

const owner = { kind: 'account' as const, guid: 'account-a' };

describe('Home facility totals', () => {
  it.each([
    ['2026-12-02', '2026-01-01', '2026-12-31'],
    ['2024-02-01', '2023-03-01', '2024-02-29'],
    ['2025-01-28', '2024-02-01', '2025-01-31']
  ])('includes the entire month containing the entered date %s', (day, start, end) => {
    expect(twelveUtilityMonthsThrough(day)).toEqual({ start, end });
  });

  it('recognizes intake and recorded zero costs only for owned meters', () => {
    const { snapshot } = homeUtilityFixture('water');
    const withoutIntake = { ...snapshot, meters: snapshot.meters.slice(1), meterData: [] };
    const empty = homeFacilityTotalPlan(withoutIntake, owner, '2025-03-01');
    expect(empty.columns.map(column => column.kind)).toEqual(['energy']);
    expect(empty.range).toBeUndefined();
    const zero = { ...snapshot.meterData[0], totalCost: 0 };
    const tracked = { ...snapshot, meterData: [zero, { ...snapshot.meterData.at(-1)!, facilityId: 'unowned' }] };
    const { columns, range } = homeFacilityTotalPlan(tracked, owner, '2025-03-01');
    expect(range?.end).toBe('2024-02-29');
    expect(columns.map(column => column.kind)).toEqual(['energy', 'water', 'cost']);
    const intakeGuid = snapshot.meters[0].guid;
    expect(columns[1].source?.selection).toEqual({ kind: 'fixed', resource: 'meter', guids: [intakeGuid] });
    expect(columns[2].source?.selection).toEqual({ kind: 'fixed', resource: 'meter', guids: [intakeGuid] });
  });

  it.each([
    { fixed: false, end: '2025-02-28', value: 15 },
    { fixed: true, end: '2025-01-31', value: 120 }
  ])('rolls canonical meter observations to their owned group, facility and account through $end', ({ fixed, end, value }) => {
    const { snapshot: initial, canonical } = homeUtilityFixture();
    const facilityGuid = initial.facilities[0].guid;
    const group = getNewIdbUtilityMeterGroup('Energy', 'Production', facilityGuid, owner.guid);
    const snapshot = { ...initial, meterGroups: [group, { ...group, accountId: 'foreign', name: 'Foreign' }],
      meters: initial.meters.map(meter => ({ ...meter, groupId: group.guid })) };
    const plan = homeFacilityTotalPlan(snapshot, owner, '2025-03-01', fixed
      ? { period: { kind: 'fixed', basis: 'calendar', start: '2024-02-01', end } } : {});
    const source = plan.columns[0].source!;
    const range = plan.range!;
    expect(range.end).toBe(end);
    const result = resolveCalendarizedUtility(snapshot, {
      identity: { accountGuid: owner.guid, workspaceRevision: 1, definitionGuid: 'test', definitionRevision: 1,
        requestId: 'test', sourceId: source.id, scope: homeUtilityScope(owner, snapshot) },
      source,
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'line', stack: 'none' },
      period: { kind: 'fixed', basis: 'calendar', ...range },
      comparison: { kind: 'none' },
      series: [],
      dateContext: { calendarDate: '2025-03-01' }
    }, canonical);
    const totals = homeFacilityTotals(snapshot, source, homeUtilityScope(owner, snapshot), result);
    expect(totals?.total).toMatchObject({ value, partial: true });
    expect(totals?.facilities.get(facilityGuid)).toMatchObject({ value, partial: true });
    expect(totals?.groupTotals.get(facilityGuid)).toEqual([
      expect.objectContaining({ name: 'Production', observation: expect.objectContaining({ value, partial: true }) })
    ]);
  });

  it('keeps eligible meter groups visible and unavailable when there are no saved readings', () => {
    const { snapshot: initial } = homeUtilityFixture('water');
    const snapshot = { ...initial, meterData: [] };
    const plan = homeFacilityTotalPlan(snapshot, owner, '2025-03-15');
    expect(plan.period).toBeUndefined();
    const source = plan.columns.find(column => column.kind === 'water')?.source;
    expect(source).toBeDefined();
    const totals = homeFacilityTotals(snapshot, source!, homeUtilityScope(owner, snapshot));
    expect(totals?.total).toBeUndefined();
    expect(totals?.groupTotals.get(snapshot.facilities[0].guid)).toEqual([
      expect.objectContaining({ name: 'Unassigned meters', observation: expect.objectContaining({ state: 'missing' }) })
    ]);
  });

  it('uses the completed calendar months and projects chosen display units and energy basis', () => {
    const { snapshot } = homeUtilityFixture('water');
    const plan = homeFacilityTotalPlan(snapshot, owner, '2025-03-15', {
      period: { kind: 'rolling', count: 12, unit: 'month', anchor: 'calendar', basis: 'calendar', includeIncomplete: false },
      displaySettings: { units: { energy: { kind: 'pinned', value: 'kWh' }, volume: { kind: 'pinned', value: 'kgal' } },
        energyTreatment: { kind: 'pinned', value: 'source' } }
    });
    expect(plan.range).toEqual({ start: '2024-03-01', end: '2025-02-28' });
    expect(plan.columns.find(column => column.kind === 'water')).toMatchObject({ unit: 'kgal', source: { settings: { unit: { value: 'kgal' } } } });
    expect(plan.columns[0].unit).toBe('kWh');
    expect(homeFacilityTotalPlan(snapshot, owner, '2025-03-15', { period: { kind: 'all-history' } }).period).toEqual({ kind: 'all-history' });
  });

  it.each([
    ['calendarYear', 0, false, '2024-01-01', '2024-12-31'],
    ['nonCalendarYear', 2, true, '2023-03-01', '2024-02-29'],
    ['nonCalendarYear', 6, false, '2024-07-01', '2025-06-30']
  ] as const)('resolves a %s fiscal year with month %s and end-year naming %s', (fiscalYear, fiscalYearMonth, fiscalYearCalendarEnd, start, end) => {
    const { snapshot } = homeUtilityFixture();
    const account = { ...snapshot.account, fiscalYear, fiscalYearMonth, fiscalYearCalendarEnd };
    const plan = homeFacilityTotalPlan({ ...snapshot, account }, owner, '2025-03-15', { period: { kind: 'fiscal-year', year: 2024 } });
    expect(plan.range).toEqual({ start, end });
    expect(plan.period).toEqual({ kind: 'fixed', basis: 'fiscal', start, end });
  });

  it('does not silently substitute a rolling window for an invalid fiscal calendar', () => {
    const { snapshot } = homeUtilityFixture();
    const account = { ...snapshot.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 12 };
    const plan = homeFacilityTotalPlan({ ...snapshot, account }, owner, '2025-03-15', { period: { kind: 'fiscal-year', year: 2024 } });
    expect(plan.period).toBeUndefined();
    expect(plan.periodIssue).toContain('fiscal calendar');
  });

  it('lists only fiscal years containing dated, owned data for a Home metric, including zero and cost-only readings', () => {
    const { snapshot } = homeUtilityFixture('water');
    const account = { ...snapshot.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
    const intake = snapshot.meterData[0];
    const discharge = snapshot.meterData.at(-1)!;
    const data = { ...snapshot, account, meterData: [
      { ...intake, year: 2024, month: 7, day: 1, totalVolume: 0, totalCost: undefined },
      { ...intake, year: 2025, month: 6, day: 30, totalCost: undefined },
      { ...discharge, year: 2021, totalCost: 0 },
      { ...discharge, year: 2022, totalCost: undefined },
      { ...intake, year: 2026, month: 2, day: 30 },
      { ...intake, year: 2027, facilityId: 'foreign' },
      { ...intake, year: 2028, totalVolume: undefined, totalCost: undefined }
    ] };
    expect(homeFiscalYears(data, owner)).toEqual({ state: 'ready', years: [2025, 2021] });
    expect(homeFiscalYears({ ...data, meterData: [] }, owner)).toEqual({ state: 'ready', years: [] });
  });
});
