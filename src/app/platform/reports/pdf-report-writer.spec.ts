import { PdfReportWriter } from './pdf-report-writer';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { inflateSync } from 'node:zlib';
import { ReportDocument } from '@shared/report-output/report-document.model';
import { TextSection, ReportSection } from '@shared/report-output/report-section.model';

describe('PdfReportWriter', () => {
  it('keeps explicitly fitted columns on one page with all values and weighted widths', async () => {
    const headers = Array.from({ length: 12 }, (_, index) => 'Metric ' + index);
    const table: ReportSection = { type: 'table', title: 'Incremental improvement', headers,
      rows: [headers.map((_, index) => 'value-' + index)], fitColumns: true, columnWidths: headers.map((_, index) => index ? 1 : .75) };
    const blob = await new PdfReportWriter().build({ metadata: { title: 'Savings', dateGenerated: '', skipPage: true }, sections: [table] }, { strictAssets: true });
    const pages = await pageStreams(blob);
    expect(pages).toHaveLength(1);
    for (let index = 0; index < headers.length; index++) expect(pages[0]).toContain('(value-' + index + ')');
  });
  it('repeats both name and utility on every wide-table column band', async () => {
    const document: ReportDocument = { metadata: { title: 'Groups', dateGenerated: '', skipPage: true }, sections: [
      { type: 'table', headers: ['Name', 'Utility', ...Array.from({ length: 12 }, (_, index) => `Year ${index}`)],
        rows: [['Plant A', 'Heating', ...Array.from({ length: 12 }, (_, index) => String(index))]], repeatLeadingColumns: 2 }
    ] as ReportSection[] };
    const blob = await new PdfReportWriter().build(document, { strictAssets: true, orientation: 'landscape' });
    const content = await blobText(blob);
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const raw = Buffer.from(bytes).toString('latin1');
    const text = [...raw.matchAll(/<<([^]*?)>>\s*stream\r?\n([^]*?)\r?\nendstream/g)]
      .map(match => match[1].includes('/FlateDecode') ? inflateSync(Buffer.from(match[2], 'latin1')).toString('latin1') : match[2]).join('\n');
    await saveArtifact(blob, 'group-wide-identifiers.pdf');
    const pages = (content.match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThan(1);
    expect((text.match(/\(Utility\) Tj/g) ?? []).length).toBe(pages);
    expect((text.match(/\(Heating\) Tj/g) ?? []).length).toBe(pages);
  });
  it('generates a PDF with wide tables and multi-page notes without downloading', async () => {
    const writer = new PdfReportWriter();
    const document: ReportDocument = { metadata: { title: 'Facility report', dateGenerated: '2026-01-01', skipPage: true }, sections: [
      { type: 'table', title: 'Annual results', headers: Array.from({ length: 15 }, (_, index) => `Column ${index}`),
        rows: Array.from({ length: 30 }, (_, row) => Array.from({ length: 15 }, (_, column) => `${row}-${column}`)) },
      { type: 'text', title: 'Notes', content: 'A complete narrative with no discarded content. '.repeat(900) }
    ] as ReportSection[] };
    const progress = vi.fn();
    const blob = await writer.build(document, { strictAssets: true, onProgress: progress });
    const content = await blobText(blob);
    await saveArtifact(blob, 'facility-layout.pdf');
    expect(blob.type).toBe('application/pdf');
    expect(content.startsWith('%PDF-')).toBe(true);
    expect((content.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(5);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
  });

  it('fails required missing charts instead of returning a partial report', async () => {
    const document: ReportDocument = { metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections: [
      { type: 'chart', title: 'Annual use', imageDataProvider: async () => '' }
    ] as ReportSection[] };
    await expect(new PdfReportWriter().build(document, { strictAssets: true })).rejects.toThrow('Annual use');
    expect((await new PdfReportWriter().build(document)).size).toBeGreaterThan(0);
  });

  it('cancels between asynchronous providers and never resolves the next chart', async () => {
    const abort = new AbortController(), second = vi.fn(async () => '');
    const document: ReportDocument = { metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections: [
      { type: 'chart', imageDataProvider: async () => { abort.abort(); return ''; } },
      { type: 'chart', imageDataProvider: second }
    ] as ReportSection[] };
    await expect(new PdfReportWriter().build(document, { strictAssets: true, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(second).not.toHaveBeenCalled();
  });

  it('keeps concurrent document settings independent while providers await', async () => {
    let resume!: () => void;
    const hold = new Promise<void>(resolve => resume = resolve);
    const first: ReportDocument = { metadata: { title: 'First', dateGenerated: '', moduleColor: [255, 0, 0], skipPage: true },
      sections: [{ type: 'chart', imageDataProvider: async () => { await hold; return ''; } },
        { type: 'text', content: 'Red document' } as TextSection] as ReportSection[] };
    const second: ReportDocument = { metadata: { title: 'Second', dateGenerated: '', moduleColor: [0, 0, 255], skipPage: true },
      sections: [{ type: 'text', content: 'Blue document' } as TextSection] };
    const writer = new PdfReportWriter();
    const firstResult = writer.build(first);
    const blue = await writer.build(second);
    resume();
    const red = await firstResult;
    expect(await blobText(red)).toContain('/Title (First)');
    expect(await blobText(blue)).toContain('/Title (Second)');
  });

  it.each([false, true])('links a chart bookmark to the page chosen by image pagination (strict: %s)', async strictAssets => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
    const sections: ReportSection[] = [
      { type: 'text', content: Array.from({ length: 15 }, () => 'Report summary line').join('\n') },
      { type: 'chart', title: 'Annual chart', tocInclude: true, tocLabel: 'Annual chart', imageDataProvider: async () => image }
    ];
    const blob = await new PdfReportWriter().build({ metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections }, { strictAssets });
    const content = await blobText(blob);
    expect((content.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
    expect(bookmarkPage(content, 'Annual chart')).toBe(2);
  });

  it.each([false, true])('keeps a wrapped chart caption on the graph page after pagination (strict: %s)', async strictAssets => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
    const caption = 'Emissions reductions calculated using Location-Based Scope 2 Emissions.';
    const sections: ReportSection[] = [
      { type: 'text', content: 'Report summary line\n'.repeat(15) },
      { type: 'chart', title: 'Annual chart', imageDataProvider: async () => image,
        caption: `${caption}\n${'Additional context about the report basis. '.repeat(30)}` }
    ];
    const blob = await new PdfReportWriter().build({
      metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections
    }, { strictAssets });
    const pages = await pageStreams(blob);
    expect(pages).toHaveLength(2);
    const chartPage = pages.findIndex(page => /\/I\d+ Do/.test(page));
    const captionPage = pages.findIndex(page => page.includes(caption));
    expect(chartPage).toBe(1);
    expect(captionPage).toBe(chartPage);
    expect(pages[captionPage]).toContain('Additional context about the report basis.');
  });

  it.each(['text', 'table'] as const)('keeps a multi-page %s bookmark on its first page', async type => {
    const section: ReportSection = type === 'text'
      ? { type, content: 'Narrative line\n'.repeat(140), tocInclude: true, tocLabel: 'Details' }
      : { type, headers: ['Year', 'Value'], rows: Array.from({ length: 100 }, (_, index) => [String(index), '0']), tocInclude: true, tocLabel: 'Details' };
    const blob = await new PdfReportWriter().build({ metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections: [section] });
    const content = await blobText(blob);
    expect((content.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
    expect(bookmarkPage(content, 'Details')).toBe(1);
  });

  async function pageStreams(blob: Blob): Promise<string[]> {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const raw = Buffer.from(bytes).toString('latin1');
    const objects = new Map([...raw.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)].map(match => [match[1], match[2]]));
    return [...objects.values()].filter(object => /\/Type \/Page\b/.test(object)).map(page => {
      const content = objects.get(/\/Contents (\d+) 0 R/.exec(page)![1])!;
      const stream = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(content)![1];
      return /\/FlateDecode/.test(content) ? inflateSync(Buffer.from(stream, 'latin1')).toString('latin1') : stream;
    });
  }

  it('records an untitled table bookmark after automatic header pagination', async () => {
    const sections: ReportSection[] = [
      { type: 'text', content: 'Summary line\n'.repeat(15) },
      { type: 'table', headers: ['Tall header\n'.repeat(36)], rows: [['First row']], tocInclude: true, tocLabel: 'Table' }
    ];
    const content = await blobText(await new PdfReportWriter().build({ metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections }));
    expect((content.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
    expect(bookmarkPage(content, 'Table')).toBe(2);
  });

  it('respects an explicit page break when linking a section bookmark', async () => {
    const sections: ReportSection[] = [
      { type: 'text', content: 'Summary' },
      { type: 'text', content: 'Details', pageBreakBefore: true, tocInclude: true, tocLabel: 'Details' }
    ];
    const content = await blobText(await new PdfReportWriter().build({ metadata: { title: 'Report', dateGenerated: '', skipPage: true }, sections }));
    expect(bookmarkPage(content, 'Details')).toBe(2);
  });
});

/** Page dictionaries and outline destinations remain uncompressed in the generated PDF. */
function bookmarkPage(content: string, title: string): number {
  const pages = [...content.matchAll(/(\d+) 0 obj\s*<<\s*\/Type \/Page\b/g)].map(match => match[1]);
  const bookmark = [...content.matchAll(/\/Title \(([^)]*)\)[\s\S]*?\/Dest \[(\d+) 0 R/g)].find(match => match[1] === title);
  expect(bookmark, `Missing bookmark: ${title}`).toBeDefined();
  const page = pages.indexOf(bookmark![2]) + 1;
  expect(page, `Invalid page reference for: ${title}`).toBeGreaterThan(0);
  return page;
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

async function saveArtifact(blob: Blob, name: string): Promise<void> {
  const directory = process.env['VERIFI_EXPORT_ARTIFACT_DIR'];
  if (!directory) return;
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), new Uint8Array(bytes));
}
