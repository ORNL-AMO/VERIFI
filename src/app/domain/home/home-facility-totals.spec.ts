import { homeFacilityTotalPlan, homeFacilityTotals, twelveUtilityMonthsThrough } from './home-facility-totals';
import { homeUtilityScope } from './home-utilities';
import { homeUtilityFixture } from './testing/home-utility-fixtures';
import { resolveCalendarizedUtility } from '../visualizations/utility/utility-calendarized';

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
    const empty = homeFacilityTotalPlan(withoutIntake, owner);
    expect(empty.columns.map(column => column.kind)).toEqual(['energy']);
    expect(empty.range).toBeUndefined();
    const zero = { ...snapshot.meterData[0], totalCost: 0 };
    const tracked = { ...snapshot, meterData: [zero, { ...snapshot.meterData.at(-1)!, facilityId: 'unowned' }] };
    const { columns, range } = homeFacilityTotalPlan(tracked, owner);
    expect(range?.end).toBe('2024-02-29');
    expect(columns.map(column => column.kind)).toEqual(['energy', 'water', 'cost']);
    const intakeGuid = snapshot.meters[0].guid;
    expect(columns[1].source?.selection).toEqual({ kind: 'fixed', resource: 'meter', guids: [intakeGuid] });
    expect(columns[2].source?.selection).toEqual({ kind: 'fixed', resource: 'meter', guids: [intakeGuid] });
  });

  it.each([
    { reportingThrough: undefined, end: '2025-02-28', value: 15 },
    { reportingThrough: '2025-01-15', end: '2025-01-31', value: 120 }
  ])('sums canonical facility observations through $end with partial coverage', ({ reportingThrough, end, value }) => {
    const { snapshot, canonical } = homeUtilityFixture();
    const plan = homeFacilityTotalPlan(snapshot, owner, reportingThrough);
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
    expect(homeFacilityTotals(result).get(snapshot.facilities[0].guid)).toMatchObject({
      value, partial: true
    });
  });
});
