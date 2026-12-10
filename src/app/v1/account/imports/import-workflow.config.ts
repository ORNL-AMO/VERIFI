import { ImportFileDraft } from '@data/import/spreadsheet-import.models';
import { importWorkflowForKind } from '@data/import/spreadsheet-import-format.registry';

export interface ImportStepDefinition {
  readonly id: string;
  readonly label: string;
}

const TEMPLATE_STEPS: ImportStepDefinition[] = [
  { id: 'facilities', label: 'Facilities' },
  { id: 'meters', label: 'Meters' },
  { id: 'meter-readings', label: 'Meter readings' },
  { id: 'predictors', label: 'Predictors' },
  { id: 'predictor-readings', label: 'Predictor readings' },
  { id: 'review', label: 'Review' }
];

const GENERAL_STEPS: ImportStepDefinition[] = [
  { id: 'worksheet', label: 'Worksheet' },
  { id: 'columns', label: 'Identify columns' },
  { id: 'map-meters', label: 'Map meters' },
  { id: 'meters', label: 'Review meters' },
  { id: 'meter-readings', label: 'Meter readings' },
  { id: 'map-predictors', label: 'Map predictors' },
  { id: 'predictors', label: 'Review predictors' },
  { id: 'predictor-readings', label: 'Predictor readings' },
  { id: 'review', label: 'Review' }
];

const FOOTPRINT_STEPS: ImportStepDefinition[] = [
  { id: 'facility', label: 'Select facility' },
  { id: 'equipment', label: 'Map equipment' },
  { id: 'review', label: 'Review' }
];

const ENERGY_USES_STEPS: ImportStepDefinition[] = [
  { id: 'review', label: 'Import Energy Uses' }
];

export function stepsForDraft(draft: ImportFileDraft): ImportStepDefinition[] {
  const workflow = importWorkflowForKind(draft.kind);
  if (workflow === 'general-workbook') return GENERAL_STEPS;
  if (workflow === 'energy-uses') return ENERGY_USES_STEPS;
  if (workflow === 'footprint') return FOOTPRINT_STEPS;
  return TEMPLATE_STEPS;
}
