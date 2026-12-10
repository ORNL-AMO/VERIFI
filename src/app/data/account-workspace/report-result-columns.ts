import { AnalysisTableColumns } from '@data/models/analysis';

export function mergeResultColumns(defaults: AnalysisTableColumns, saved: AnalysisTableColumns | undefined, changes: unknown,
  invalidSetting: () => never): AnalysisTableColumns {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) invalidSetting();
  const settings = { ...defaults, ...saved };
  for (const [column, selected] of Object.entries(changes)) {
    if (selected === undefined) continue;
    if (!Object.hasOwn(defaults, column)) invalidSetting();
    if (column === 'predictors') {
      if (!Array.isArray(selected) || selected.some(item => !item?.predictor || typeof item.predictor.id !== 'string'
        || typeof item.display !== 'boolean' || typeof item.usedInAnalysis !== 'boolean')) invalidSetting();
    } else if (column === 'predictorGroupId') {
      if (selected !== null && typeof selected !== 'string') invalidSetting();
    } else if (typeof selected !== 'boolean') invalidSetting();
    settings[column] = selected === null ? undefined : structuredClone(selected);
  }
  return settings;
}

