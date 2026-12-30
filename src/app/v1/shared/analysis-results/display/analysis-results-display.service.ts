import { Injectable, WritableSignal, signal } from '@angular/core';
import { AnalysisGroupPredictorVariable, AnalysisTableColumns } from '@data/models/analysis';
import { LocalStorageService } from 'ngx-webstorage';
import { ANALYSIS_RESULT_COLUMNS, AnalysisResultColumnId, analysisResultColumnsForPeriod } from '../columns/analysis-result-columns';

export const ANALYSIS_TABLE_COLUMNS_STORAGE_KEY = 'v1AnalysisTableColumns';
const RESULT_TABLE_PREFERENCES_STORAGE_KEY = 'v1AnalysisResultTablePreferences';
export type AnalysisResultTablePeriod = 'annual' | 'monthly';

export interface AnalysisResultTableProfile {
  readonly id: string;
  readonly period: AnalysisResultTablePeriod;
  readonly defaultMetrics: readonly AnalysisResultColumnId[];
  readonly legacySource?: 'account';
  readonly predictors: readonly AnalysisGroupPredictorVariable[];
  readonly defaultPredictors: ReadonlySet<string>;
  readonly predictorScopeId: string;
}

type MetricVisibility = Partial<Record<AnalysisResultColumnId, boolean>>;
type PredictorVisibility = Readonly<Record<string, boolean>>;
interface ResultTablePreferences {
  readonly metrics: MetricVisibility;
  readonly predictors: Readonly<Record<string, PredictorVisibility>>;
}
interface StoredResultTablePreferences {
  readonly legacy: StoredAnalysisTableColumns;
  readonly tables: Partial<Record<string, ResultTablePreferences>>;
}

interface StoredAnalysisTableColumns {
  readonly annual: Partial<AnalysisTableColumns>;
  readonly monthly: Partial<AnalysisTableColumns>;
}

export const DEFAULT_ANALYSIS_TABLE_COLUMNS: AnalysisTableColumns = {
  incrementalImprovement: false,
  SEnPI: false,
  savings: false,
  percentSavingsComparedToBaseline: false,
  yearToDateSavings: false,
  yearToDatePercentSavings: false,
  rollingSavings: false,
  rolling12MonthImprovement: false,
  productionVariables: true,
  energy: true,
  actualEnergy: true,
  modeledEnergy: true,
  adjusted: true,
  baselineAdjustmentForNormalization: true,
  baselineAdjustmentForOther: true,
  baselineAdjustment: true,
  totalSavingsPercentImprovement: true,
  annualSavingsPercentImprovement: true,
  cummulativeSavings: true,
  newSavings: true,
  predictors: [],
  predictorGroupId: undefined,
  bankedSavings: false,
  savingsUnbanked: false
};

@Injectable()
export class AnalysisResultsDisplayService {
  private readonly annualColumnsValue = signal<AnalysisTableColumns>(structuredClone(DEFAULT_ANALYSIS_TABLE_COLUMNS));
  private readonly monthlyColumnsValue = signal<AnalysisTableColumns>(structuredClone(DEFAULT_ANALYSIS_TABLE_COLUMNS));
  private readonly tablePreferences: WritableSignal<StoredResultTablePreferences>;
  readonly annualColumns = this.annualColumnsValue.asReadonly();
  readonly monthlyColumns = this.monthlyColumnsValue.asReadonly();

  constructor(private readonly localStorage: LocalStorageService) {
    const stored = (localStorage.retrieve(ANALYSIS_TABLE_COLUMNS_STORAGE_KEY) ?? {}) as Partial<AnalysisTableColumns> | StoredAnalysisTableColumns;
    const legacy = isPeriodScopedColumns(stored) ? stored : { annual: stored, monthly: stored };
    this.tablePreferences = signal(this.readTablePreferences() ?? { legacy, tables: {} });
    this.annualColumnsValue.set(structuredClone({ ...DEFAULT_ANALYSIS_TABLE_COLUMNS, ...legacy.annual, productionVariables: true }));
    this.monthlyColumnsValue.set(structuredClone({ ...DEFAULT_ANALYSIS_TABLE_COLUMNS, ...legacy.monthly, productionVariables: true }));
  }

  tableColumns(profile: AnalysisResultTableProfile): AnalysisTableColumns {
    const stored = this.tablePreferences();
    const saved = stored.tables[profile.id];
    const legacy = this.legacySelections(this.legacyColumnsForProfile(stored, profile), profile);
    const metrics = saved?.metrics ?? legacy.metrics;
    const predictorOverrides = saved?.predictors[profile.predictorScopeId] ?? legacy.predictors;
    return {
      ...DEFAULT_ANALYSIS_TABLE_COLUMNS,
      ...Object.fromEntries(ANALYSIS_RESULT_COLUMNS.map(({ id }) => [id, metrics[id] ?? profile.defaultMetrics.includes(id)])),
      predictorGroupId: profile.predictorScopeId,
      predictors: profile.predictors.map(predictor => ({
        predictor,
        display: predictorOverrides[predictor.id] ?? profile.defaultPredictors.has(predictor.id),
        usedInAnalysis: profile.defaultPredictors.has(predictor.id)
      }))
    };
  }

  applyTableColumns(profile: AnalysisResultTableProfile, selectedMetrics: MetricVisibility,
    predictorChanges: Readonly<Record<string, boolean | null>>): void {
    const stored = this.readTablePreferences() ?? this.tablePreferences();
    const current = stored.tables[profile.id];
    const legacy = this.legacySelections(this.legacyColumnsForProfile(stored, profile), profile);
    const metrics = { ...(current?.metrics ?? legacy.metrics) };
    for (const { id } of ANALYSIS_RESULT_COLUMNS) {
      const visible = selectedMetrics[id];
      if (visible === undefined) continue;
      if (visible === profile.defaultMetrics.includes(id)) delete metrics[id];
      else metrics[id] = visible;
    }
    const predictors = { ...current?.predictors };
    if (profile.predictorScopeId) {
      const overrides = { ...(predictors[profile.predictorScopeId] ?? legacy.predictors) };
      for (const [id, visible] of Object.entries(predictorChanges)) {
        if (visible === null) delete overrides[id];
        else overrides[id] = visible;
      }
      predictors[profile.predictorScopeId] = overrides;
    }
    const updated = { ...stored, tables: { ...stored.tables, [profile.id]: { metrics, predictors } } };
    this.localStorage.store(RESULT_TABLE_PREFERENCES_STORAGE_KEY, updated);
    this.tablePreferences.set(updated);
  }

  private readTablePreferences(): StoredResultTablePreferences | undefined {
    return this.localStorage.retrieve(RESULT_TABLE_PREFERENCES_STORAGE_KEY) ?? undefined;
  }

  private legacyColumnsForProfile(stored: StoredResultTablePreferences, profile: AnalysisResultTableProfile): Partial<AnalysisTableColumns> {
    return profile.legacySource === 'account' ? this.columns(profile.period) : stored.legacy[profile.period] ?? {};
  }

  // Older versions saved a full copy of the old defaults, even on opening the chooser.
  private legacySelections(legacy: Partial<AnalysisTableColumns>, profile: AnalysisResultTableProfile):
    { metrics: MetricVisibility; predictors: PredictorVisibility } {
    // Banking and Modeled could be unavailable in the old chooser, even after a bulk selection.
    const common = analysisResultColumnsForPeriod(profile.period, false).filter(({ id }) => id !== 'modeledEnergy');
    const bulkSelection = common.every(({ id }) => legacy[id] === true) ? true
      : common.every(({ id }) => legacy[id] === false) ? false : undefined;
    const metrics = Object.fromEntries(ANALYSIS_RESULT_COLUMNS.flatMap(column => {
      const { id } = column;
      const explicit = legacy[id] !== DEFAULT_ANALYSIS_TABLE_COLUMNS[id] || (bulkSelection !== undefined && common.includes(column));
      return typeof legacy[id] === 'boolean' && explicit ? [[id, legacy[id]]] : [];
    }));
    const matchingPredictors = legacy.predictorGroupId === profile.predictorScopeId ? legacy.predictors ?? [] : [];
    // The old Account chooser could change the shared metrics while leaving predictor choices alone.
    const predictors = Object.fromEntries(matchingPredictors
      .filter(item => item.display === bulkSelection || item.display !== item.usedInAnalysis)
      .map(item => [item.predictor.id, item.display]));
    return { metrics, predictors };
  }

  columns(period: AnalysisResultTablePeriod): AnalysisTableColumns {
    return this.columnsValue(period)();
  }

  setColumn(period: AnalysisResultTablePeriod, column: keyof AnalysisTableColumns, visible: boolean): void {
    if (column === 'productionVariables') return;
    const value = this.columns(period)[column];
    if (typeof value !== 'boolean') return;
    this.setColumnsValue(period, { ...this.columns(period), [column]: visible });
    this.persist();
  }

  setColumns(period: AnalysisResultTablePeriod, columns: Readonly<Partial<AnalysisTableColumns>>): void {
    const updated = { ...this.columns(period) };
    for (const [column, visible] of Object.entries(columns)) {
      const columnId = column as keyof AnalysisTableColumns;
      if (columnId !== 'productionVariables' && typeof updated[columnId] === 'boolean' && typeof visible === 'boolean') {
        Object.assign(updated, { [columnId]: visible });
      }
    }
    this.setColumnsValue(period, updated);
    this.persist();
  }

  syncPredictors(period: AnalysisResultTablePeriod, scopeId: string, predictors: readonly AnalysisGroupPredictorVariable[]): void {
    const current = this.columns(period);
    const existing = current.predictorGroupId === scopeId
      ? new Map(current.predictors.map(item => [item.predictor.id, item]))
      : new Map();
    const selections = predictors.map(predictor => {
      const previous = existing.get(predictor.id);
      return {
        predictor: { ...predictor },
        display: previous?.display ?? predictor.productionInAnalysis,
        usedInAnalysis: predictor.productionInAnalysis
      };
    });
    const unchanged = current.predictorGroupId === scopeId
      && current.predictors.length === selections.length
      && selections.every((selection, index) => {
        const previous = current.predictors[index];
        return previous?.predictor.id === selection.predictor.id
          && previous.display === selection.display
          && previous.usedInAnalysis === selection.usedInAnalysis
          && previous.predictor.name === selection.predictor.name
          && previous.predictor.unit === selection.predictor.unit;
      });
    if (unchanged) return;
    this.setColumnsValue(period, { ...current, predictors: selections, predictorGroupId: scopeId });
    this.persist();
  }

  setPredictorVisibility(period: AnalysisResultTablePeriod, scopeId: string, visibility: Readonly<Record<string, boolean>>): void {
    const current = this.columns(period);
    if (current.predictorGroupId !== scopeId) return;
    this.setColumnsValue(period, {
      ...current,
      predictors: current.predictors.map(item => ({
        ...item,
        display: visibility[item.predictor.id] ?? item.display
      }))
    });
    this.persist();
  }

  private columnsValue(period: AnalysisResultTablePeriod) {
    return period === 'annual' ? this.annualColumnsValue : this.monthlyColumnsValue;
  }

  private setColumnsValue(period: AnalysisResultTablePeriod, value: AnalysisTableColumns): void {
    this.columnsValue(period).set(value);
  }

  private persist(): void {
    // Freeze pre-upgrade preferences before the first Account Analysis change writes the old key.
    if (!this.readTablePreferences()) this.localStorage.store(RESULT_TABLE_PREFERENCES_STORAGE_KEY, this.tablePreferences());
    this.localStorage.store(ANALYSIS_TABLE_COLUMNS_STORAGE_KEY, {
      annual: this.annualColumns(),
      monthly: this.monthlyColumns()
    } satisfies StoredAnalysisTableColumns);
  }
}

function isPeriodScopedColumns(value: Partial<AnalysisTableColumns> | StoredAnalysisTableColumns): value is StoredAnalysisTableColumns {
  return 'annual' in value && 'monthly' in value;
}
