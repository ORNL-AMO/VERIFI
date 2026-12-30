import { homeFacilityTotalColumns, homeFacilityTotals } from './home-facility-totals';
import { homeFiscalYears, homeMeasuredRange } from './home-measured-period';
import { homeUtilityScope } from './home-utilities';
import { homeUtilityFixture } from './testing/home-utility-fixtures';
import { observedCalendarizedUtilityMonths, resolveCalendarizedUtility } from '../visualizations/utility/utility-calendarized';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { civilMonthIndex } from '../visualizations/visualization-periods';

const owner = { kind: 'account' as const, guid: 'account-a' };

describe('Home facility totals', () => {
  it.each([
    ['2026-12-02', '2026-01-01', '2026-12-31'],
    ['2024-02-01', '2023-03-01', '2024-02-29'],
    ['2025-01-28', '2024-02-01', '2025-01-31']
  ])('includes the entire month containing the latest usable observation %s', (day, start, end) => {
    expect(homeMeasuredRange(undefined, [civilMonthIndex(day)], day).range).toEqual({ start, end });
  });

  it('recognizes intake and recorded zero costs only for owned meters', () => {
    const { snapshot } = homeUtilityFixture('water');
    const withoutIntake = { ...snapshot, meters: snapshot.meters.slice(1), meterData: [] };
    expect(homeFacilityTotalColumns(withoutIntake, owner).map(column => column.kind)).toEqual(['energy']);
    const zero = { ...snapshot.meterData[0], totalCost: 0 };
    const tracked = { ...snapshot, meterData: [zero, { ...snapshot.meterData.at(-1)!, facilityId: 'unowned' }] };
    const columns = homeFacilityTotalColumns(tracked, owner);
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
    const source = homeFacilityTotalColumns(snapshot, owner)[0].source!;
    const scope = homeUtilityScope(owner, snapshot);
    const months = observedCalendarizedUtilityMonths(snapshot, scope, [source], canonical);
    const range = homeMeasuredRange(snapshot.account, months, '2025-03-01', fixed
      ? { kind: 'fixed', basis: 'calendar', start: '2024-02-01', end } : undefined).range!;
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
    const totals = homeFacilityTotals(snapshot, source, scope, result);
    expect(totals?.total).toMatchObject({ value, partial: true });
    expect(totals?.facilities.get(facilityGuid)).toMatchObject({ value, partial: true });
    expect(totals?.groupTotals.get(facilityGuid)).toEqual([
      expect.objectContaining({ name: 'Production', observation: expect.objectContaining({ value, partial: true }) })
    ]);
  });

  it('keeps eligible meter groups visible and unavailable when there are no saved readings', () => {
    const { snapshot: initial } = homeUtilityFixture('water');
    const snapshot = { ...initial, meterData: [] };
    const source = homeFacilityTotalColumns(snapshot, owner).find(column => column.kind === 'water')?.source;
    expect(source).toBeDefined();
    const totals = homeFacilityTotals(snapshot, source!, homeUtilityScope(owner, snapshot));
    expect(totals?.total).toBeUndefined();
    expect(totals?.groupTotals.get(snapshot.facilities[0].guid)).toEqual([
      expect.objectContaining({ name: 'Unassigned meters', observation: expect.objectContaining({ state: 'missing' }) })
    ]);
  });

  it('uses the completed calendar months and projects chosen display units and energy basis', () => {
    const { snapshot } = homeUtilityFixture('water');
    const period = { kind: 'rolling', count: 12, unit: 'month', anchor: 'calendar', basis: 'calendar', includeIncomplete: false } as const;
    const columns = homeFacilityTotalColumns(snapshot, owner, {
      displaySettings: { units: { energy: { kind: 'pinned', value: 'kWh' }, volume: { kind: 'pinned', value: 'kgal' } },
        energyTreatment: { kind: 'pinned', value: 'source' } }
    });
    expect(homeMeasuredRange(snapshot.account, [], '2025-03-15', period).range).toEqual({ start: '2024-03-01', end: '2025-02-28' });
    expect(columns.find(column => column.kind === 'water')).toMatchObject({ unit: 'kgal', source: { settings: { unit: { value: 'kgal' } } } });
    expect(columns[0].unit).toBe('kWh');
  });

  it.each([
    ['calendarYear', 0, false, '2024-01-01', '2024-12-31'],
    ['nonCalendarYear', 2, true, '2023-03-01', '2024-02-29'],
    ['nonCalendarYear', 6, false, '2024-07-01', '2025-06-30']
  ] as const)('resolves a %s fiscal year with month %s and end-year naming %s', (fiscalYear, fiscalYearMonth, fiscalYearCalendarEnd, start, end) => {
    const { snapshot } = homeUtilityFixture();
    const account = { ...snapshot.account, fiscalYear, fiscalYearMonth, fiscalYearCalendarEnd };
    const plan = homeMeasuredRange(account, [], '2025-07-01', { kind: 'fiscal-year', year: 2024 });
    expect(plan.range).toEqual({ start, end });
    expect(plan.inProgress).toBe(false);
  });

  it('does not silently substitute a rolling window for an invalid fiscal calendar', () => {
    const { snapshot } = homeUtilityFixture();
    const account = { ...snapshot.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 12 };
    const plan = homeMeasuredRange(account, [], '2025-03-15', { kind: 'fiscal-year', year: 2024 });
    expect(plan.range).toBeUndefined();
    expect(plan.periodIssue).toContain('fiscal calendar');
  });

  it('lists fiscal years represented by usable calendarized months', () => {
    const calendar = { fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
    expect(homeFiscalYears(calendar, ['2021-06-01', '2024-07-01', '2025-06-01'].map(civilMonthIndex)))
      .toEqual({ state: 'ready', years: [2025, 2021] });
    expect(homeFiscalYears(calendar, [])).toEqual({ state: 'ready', years: [] });
  });

  it('does not expect a month before any part of the fiscal year has usable or elapsed coverage', () => {
    const calendar = { fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
    const period = { kind: 'fiscal-year', year: 2026 } as const;
    const future = civilMonthIndex('2025-08-01');
    expect(homeMeasuredRange(calendar, [future], '2025-07-10', period)).toEqual({ fiscalYear: 2026, inProgress: true, range: undefined });
  });
});
