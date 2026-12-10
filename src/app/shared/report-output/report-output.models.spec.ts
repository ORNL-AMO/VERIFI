import { reportArtifact } from './report-output.models';

describe('report download filenames', () => {
  it.each(['pdf', 'pptx'] as const)('prefixes the current owner and sanitizes both names for %s', format => {
    const artifact = reportArtifact(new Blob(['report']), 'Saved: report?', format, 'Account: East/West');
    expect(artifact.fileName).toBe(`Account- East-West - Saved- report-.${format}`);
  });

  it('keeps Unicode owner names and avoids duplicate extensions', () => {
    expect(reportArtifact(new Blob(), 'Savings.pdf', 'pdf', 'Planta Norte – São Paulo').fileName)
      .toBe('Planta Norte – São Paulo - Savings.pdf');
  });

  it('preserves existing names when an owner prefix is not requested', () => {
    expect(reportArtifact(new Blob(), 'Executive_Summary_VERIFI', 'xlsx').fileName).toBe('Executive_Summary_VERIFI.xlsx');
    expect(reportArtifact(new Blob(), 'Legacy report', 'pdf').fileName).toBe('Legacy report.pdf');
  });
});
