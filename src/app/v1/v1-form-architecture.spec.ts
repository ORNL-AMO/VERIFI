/**
 * Production-v1 form boundary guard.
 *
 * Form values belong to typed Angular controls or explicit typed component
 * commands. Browser Event objects must not become application payloads.
 */
import { readFileSync, readdirSync } from 'fs';
import { join, relative, sep } from 'path';

const V1_ROOT = __dirname;
const ANALYSIS_ROOT = join(V1_ROOT, 'analysis', 'facility');
const DATA_FORM_ROOTS = [
  join(V1_ROOT, 'shared', 'meter-settings'),
  join(V1_ROOT, 'shared', 'predictor-settings'),
  join(V1_ROOT, 'data', 'editing'),
  join(V1_ROOT, 'data', 'energy-uses'),
  join(V1_ROOT, 'data', 'meters', 'meter-workbench', 'readings', 'meter-reading-bill-slideout'),
  join(V1_ROOT, 'data', 'predictors', 'predictor-workbench', 'readings', 'predictor-reading-editor'),
  join(V1_ROOT, 'data', 'predictors', 'weather-predictor-workbench', 'setup'),
  join(V1_ROOT, 'data', 'predictors', 'weather-predictor-workbench', 'readings'),
  join(V1_ROOT, 'data', 'predictors', 'shared', 'weather-station-selector')
];
const TEMPLATE_DRIVEN_ALLOWLIST = new Set([
  'account/imports/import-wizard/steps/meters/import-meters-step.component.html',
  'account/imports/import-wizard/steps/predictors/import-predictors-step.component.html'
]);

interface SourceFile {
  path: string;
  content: string;
}

function collectFiles(directory: string, files: SourceFile[] = []): SourceFile[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collectFiles(path, files);
    else if ((entry.name.endsWith('.ts') || entry.name.endsWith('.html')) && !entry.name.endsWith('.spec.ts')) {
      files.push({ path, content: readFileSync(path, 'utf8') });
    }
  }
  return files;
}

function v1Path(path: string): string { return relative(V1_ROOT, path).replace(/\\/g, '/'); }
function violationMessage(files: readonly SourceFile[], rule: string): string {
  return files.length ? `${rule}:\n  ${files.map(file => v1Path(file.path)).join('\n  ')}` : '';
}

describe('production v1 form architecture', () => {
  let productionFiles: SourceFile[];
  let productionTypeScript: SourceFile[];
  let templates: SourceFile[];

  beforeAll(() => {
    // Snapshot source once so individual rules do no filesystem I/O.
    productionFiles = collectFiles(V1_ROOT);
    productionTypeScript = productionFiles.filter(file => file.path.endsWith('.ts'));
    templates = productionFiles.filter(file => file.path.endsWith('.html'));
  });

  it('does not read form values through DOM event targets', () => {
    const forbiddenTargetRead = /(?:\$any\s*\(\s*\$event\.target\s*\)|\$event\.target|\bevent\.target\b)/;
    const violators = productionFiles.filter(file => forbiddenTargetRead.test(file.content));
    expect(violators, violationMessage(violators, 'DOM target reads are not typed form boundaries')).toHaveLength(0);
  });

  it('does not expose raw DOM Events from component outputs', () => {
    const rawEventOutput = /@Output(?:\([^)]*\))?\s+[\w$]+\s*=\s*new\s+EventEmitter\s*<\s*Event\s*>/;
    const violators = productionTypeScript.filter(file => rawEventOutput.test(file.content));
    expect(violators, violationMessage(violators, 'Component outputs must expose typed application values')).toHaveLength(0);
  });

  it('does not accept DOM Events in facades or services', () => {
    const eventParameter = /\([^)]*\b\w+\s*:\s*Event\b[^)]*\)/;
    const violators = productionTypeScript
      .filter(file => /\.(?:facade|service)\.ts$/.test(file.path))
      .filter(file => eventParameter.test(file.content));
    expect(violators, violationMessage(violators, 'Facades and services must receive typed domain values')).toHaveLength(0);
  });

  it('keeps facility-analysis controls on reactive form bindings', () => {
    const analysisTemplates = templates.filter(file => file.path.startsWith(ANALYSIS_ROOT + sep));
    const manuallySynchronizedControl = /<(?:input|select|textarea)\b(?=[^>]*\[(?:value|checked|selected)\])(?=[^>]*\((?:input|change)\))[^>]*>/s;
    const violators = analysisTemplates.filter(file => manuallySynchronizedControl.test(file.content));
    expect(violators, violationMessage(violators, 'Facility analysis controls must use reactive forms')).toHaveLength(0);
  });

  it('keeps migrated Data editor controls on reactive form bindings', () => {
    const dataTemplates = DATA_FORM_ROOTS.flatMap(directory =>
      templates.filter(file => file.path.startsWith(directory + sep)));
    const manuallySynchronizedControl = /<(?:input|select|textarea)\b(?=[^>]*\[(?:value|checked|selected)\])(?=[^>]*\((?:input|change)\))[^>]*>/s;
    const violators = dataTemplates.filter(file => manuallySynchronizedControl.test(file.content));
    expect(violators, violationMessage(violators, 'Data editor controls must use reactive forms')).toHaveLength(0);
  });

  it('does not add template-driven forms outside the recorded debt allowlist', () => {
    const templateDriven = templates.filter(file => /\b(?:ngModel|ngModelChange)\b/.test(file.content));
    const unexpected = templateDriven.filter(file => !TEMPLATE_DRIVEN_ALLOWLIST.has(v1Path(file.path)));
    const missingRecordedDebt = [...TEMPLATE_DRIVEN_ALLOWLIST]
      .filter(path => !templateDriven.some(template => v1Path(template.path) === path));
    expect(unexpected, violationMessage(unexpected, 'New template-driven forms are not allowed in production v1')).toHaveLength(0);
    expect(missingRecordedDebt, `Remove resolved files from TEMPLATE_DRIVEN_ALLOWLIST:\n  ${missingRecordedDebt.join('\n  ')}`).toHaveLength(0);
  });
});
