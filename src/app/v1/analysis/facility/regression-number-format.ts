export { formatRegressionNumber } from '@app/v1/shared/analysis-results/number/regression-number-format';

export function formatModelRSquared(value: number | undefined): string {
  return value !== undefined && Number.isFinite(value) ? value.toFixed(3) : '—';
}

export function formatModelPValue(value: number | undefined, display: 'table' | 'review'): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (display === 'review') return value.toLocaleString(undefined, { useGrouping: false, maximumSignificantDigits: 21 });
  return value < 0.01 ? '<0.01' : value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 });
}
