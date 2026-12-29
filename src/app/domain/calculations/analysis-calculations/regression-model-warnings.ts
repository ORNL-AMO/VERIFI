import type { JStatRegressionModel } from '@data/models/analysis';

/** Present the saved model checks at their existing severity. */
export function regressionModelWarnings(model: JStatRegressionModel) {
  const critical = model.modelValidationNotes?.filter(note => !!note?.trim()) ?? [];
  const moderate = model.dataValidationNotes?.filter(note => !!note?.trim()) ?? [];
  const minor = model.modelNotes?.filter(note => !!note?.trim()) ?? [];
  if (!critical.length && model.isValid === false) critical.push('The model did not pass its validity checks.');
  if (!moderate.length && model.SEPValidationPass === false) moderate.push('The model did not pass its predictor data checks.');
  return [
    { severity: 'Critical', notes: critical },
    { severity: 'Moderate', notes: moderate },
    { severity: 'Minor', notes: minor }
  ].filter(group => group.notes.length > 0);
}
