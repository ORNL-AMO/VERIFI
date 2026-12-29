import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import Apple01Icon from '@hugeicons/core-free-icons/Apple01Icon';
import LayoutTable01Icon from '@hugeicons/core-free-icons/LayoutTable01Icon';
import MicroscopeIcon from '@hugeicons/core-free-icons/MicroscopeIcon';
import OrangeIcon from '@hugeicons/core-free-icons/OrangeIcon';
import SaveIcon from '@hugeicons/core-free-icons/SaveIcon';
import Upload03Icon from '@hugeicons/core-free-icons/Upload03Icon';
import { IconComponent } from './icon.component';
import { ICON_REGISTRY } from './icon-registry';
import { readFileSync } from 'fs';
import { join } from 'path';

@Component({
  template: `
    <app-ui-icon name="search"></app-ui-icon>
    <app-ui-icon name="download" [size]="20" [strokeWidth]="2" [decorative]="false" label="Download data"></app-ui-icon>
    <app-ui-icon name="loading" spin></app-ui-icon>
    <app-ui-icon name="uploadData"></app-ui-icon>
    <app-ui-icon name="dataVisualization" [size]="24" [strokeWidth]="2" [decorative]="false" label="Visualization"></app-ui-icon>
    <app-ui-icon name="betterPlantsReport" [size]="16" [decorative]="false" label="Better Plants report"></app-ui-icon>
    <app-ui-icon name="facilityAnalysisReport" [size]="24" [decorative]="false" label="Facility analysis report"></app-ui-icon>
    <app-ui-icon name="facilityAnalysisReport" [size]="20" [strokeWidth]="2" [decorative]="false" label="Facility analysis report override"></app-ui-icon>
    <app-ui-icon name="pump" [size]="16" [decorative]="false" label="Pump"></app-ui-icon>
    <app-ui-icon name="fan" [size]="24" [decorative]="false" label="Fan"></app-ui-icon>
    <app-ui-icon name="fan" [size]="32" [strokeWidth]="2" [decorative]="false" label="Fan override"></app-ui-icon>
    <app-ui-icon name="processHeating" [size]="16" [decorative]="false" label="Process heating"></app-ui-icon>
    <app-ui-icon name="processCooling" [size]="24" [decorative]="false" label="Process cooling"></app-ui-icon>
    <app-ui-icon name="processCooling" [size]="32" [strokeWidth]="2" [decorative]="false" label="Process cooling override"></app-ui-icon>
    <app-ui-icon name="steam" [size]="24" [decorative]="false" label="Steam"></app-ui-icon>
    <app-ui-icon name="steam" [size]="16" [strokeWidth]="2" [decorative]="false" label="Steam override"></app-ui-icon>
    <app-ui-icon name="compressedAir" [size]="24" [decorative]="false" label="Compressed air"></app-ui-icon>
    <app-ui-icon name="compressedAir" [size]="16" [strokeWidth]="2" [decorative]="false" label="Compressed air override"></app-ui-icon>
    <app-ui-icon name="energyUseGroup" [size]="24" [decorative]="false" label="Energy-use group"></app-ui-icon>
    <app-ui-icon name="energyUseGroup" [size]="16" [strokeWidth]="2" [decorative]="false" label="Energy-use group override"></app-ui-icon>
    <app-ui-icon name="motor" [size]="24" [decorative]="false" label="Motor"></app-ui-icon>
    <app-ui-icon name="motor" [size]="16" [strokeWidth]="2" [decorative]="false" label="Motor override"></app-ui-icon>
    <app-ui-icon name="groupEnergyFootprint" [size]="24" [decorative]="false" label="Group energy footprint"></app-ui-icon>
    <app-ui-icon name="groupEnergyFootprint" [size]="16" [strokeWidth]="2" [decorative]="false" label="Group energy footprint override"></app-ui-icon>
    <app-ui-icon name="facilityEnergyFootprint" [size]="24" [decorative]="false" label="Facility energy footprint"></app-ui-icon>
    <app-ui-icon name="facilityEnergyFootprint" [size]="16" [strokeWidth]="2" [decorative]="false" label="Facility energy footprint override"></app-ui-icon>
    <app-ui-icon name="heatmap" [size]="24" [decorative]="false" label="Heatmap"></app-ui-icon>
    <app-ui-icon name="heatmap" [size]="16" [strokeWidth]="2" [decorative]="false" label="Heatmap override"></app-ui-icon>
    <app-ui-icon name="treemap" [size]="24" [decorative]="false" label="Treemap"></app-ui-icon>
    <app-ui-icon name="treemap" [size]="16" [strokeWidth]="2" [decorative]="false" label="Treemap override"></app-ui-icon>
    <app-ui-icon name="sankey" [size]="24" [decorative]="false" label="Sankey"></app-ui-icon>
    <app-ui-icon name="sankey" [size]="16" [strokeWidth]="2" [decorative]="false" label="Sankey override"></app-ui-icon>
    <app-ui-icon name="sunburst" [size]="24" [decorative]="false" label="Sunburst"></app-ui-icon>
    <app-ui-icon name="sunburst" [size]="16" [strokeWidth]="2" [decorative]="false" label="Sunburst override"></app-ui-icon>
    <app-ui-icon name="sidePanelOpen" [size]="24" [decorative]="false" label="Open side panel"></app-ui-icon>
    <app-ui-icon name="sidePanelOpen" [size]="16" [strokeWidth]="2" [decorative]="false" label="Open side panel override"></app-ui-icon>
    <app-ui-icon name="sidePanelCollapse" [size]="24" [decorative]="false" label="Collapse side panel"></app-ui-icon>
    <app-ui-icon name="sidePanelCollapse" [size]="16" [strokeWidth]="2" [decorative]="false" label="Collapse side panel override"></app-ui-icon>
    <app-ui-icon name="modelingReport" [size]="24" [decorative]="false" label="Modeling report"></app-ui-icon>
    <app-ui-icon name="modelingReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Modeling report override"></app-ui-icon>
    <app-ui-icon name="emissionsFactorsReport" [size]="24" [decorative]="false" label="Emissions factors report"></app-ui-icon>
    <app-ui-icon name="emissionsFactorsReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Emissions factors report override"></app-ui-icon>
    <app-ui-icon name="emissionsReport" [size]="24" [decorative]="false" label="Emissions report"></app-ui-icon>
    <app-ui-icon name="emissionsReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Emissions report override"></app-ui-icon>
    <app-ui-icon name="savingsReport" [size]="24" [decorative]="false" label="Savings report"></app-ui-icon>
    <app-ui-icon name="savingsReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Savings report override"></app-ui-icon>
    <app-ui-icon name="dataQualityReport" [size]="24" [decorative]="false" label="Data quality report"></app-ui-icon>
    <app-ui-icon name="dataQualityReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Data quality report override"></app-ui-icon>
    <app-ui-icon name="costSavingsReport" [size]="24" [decorative]="false" label="Cost savings report"></app-ui-icon>
    <app-ui-icon name="costSavingsReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Cost savings report override"></app-ui-icon>
    <app-ui-icon name="performanceReport" [size]="24" [decorative]="false" label="Performance report"></app-ui-icon>
    <app-ui-icon name="performanceReport" [size]="16" [strokeWidth]="2" [decorative]="false" label="Performance report override"></app-ui-icon>
  `,
  imports: [IconComponent],
  standalone: true
})
class IconHostComponent { }

describe('IconComponent', () => {
  let fixture: ComponentFixture<IconHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IconHostComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(IconHostComponent);
    fixture.detectChanges();
  });

  it('renders Hugeicons icons with the v1 icon host class', () => {
    const icons = fixture.nativeElement.querySelectorAll('app-ui-icon hugeicons-icon');

    expect(icons.length).toBe(52);
    expect(fixture.nativeElement.querySelectorAll('app-ui-icon.v1-icon').length).toBe(52);
  });

  it('keeps decorative icons hidden from assistive technology by default', () => {
    const icon: HTMLElement = fixture.nativeElement.querySelector('app-ui-icon');

    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('role')).toBeNull();
    expect(icon.getAttribute('aria-label')).toBeNull();
  });

  it('supports labeled meaningful icons', () => {
    const icon: HTMLElement = fixture.nativeElement.querySelectorAll('app-ui-icon')[1];

    expect(icon.getAttribute('role')).toBe('img');
    expect(icon.getAttribute('aria-label')).toBe('Download data');
    expect(icon.getAttribute('aria-hidden')).toBeNull();
  });

  it('applies spin only to loading-style icons that request it', () => {
    const icons: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('app-ui-icon');

    expect(icons[0].classList.contains('v1-icon--spin')).toBe(false);
    expect(icons[2].classList.contains('v1-icon--spin')).toBe(true);
  });

  it('maps the spreadsheet upload icon to Upload03Icon', () => {
    expect(ICON_REGISTRY.uploadData).toBe(Upload03Icon);
  });

  it('retains the default stroke width for Hugeicons', () => {
    expect(fixture.nativeElement.querySelector('app-ui-icon path').getAttribute('stroke-width')).toBe('1.75');
  });

  it('renders the filled GitHub brand geometry from its design source', () => {
    const github = TestBed.createComponent(IconComponent);
    github.componentRef.setInput('name', 'github');
    github.componentRef.setInput('size', 20);
    github.componentRef.setInput('decorative', false);
    github.componentRef.setInput('label', 'GitHub');
    github.detectChanges();
    const source = new DOMParser().parseFromString(
      readFileSync(join(process.cwd(), 'src/assets/icons/github.svg'), 'utf8'), 'image/svg+xml'
    );
    const svg = github.nativeElement.querySelector('svg') as SVGElement;
    const path = svg.querySelector('path')!;
    expect(svg.getAttribute('width')).toBe('20');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(path.getAttribute('d')).toBe(source.querySelector('path')?.getAttribute('d'));
    expect(path.getAttribute('fill')).toBe('currentColor');
    expect(path.getAttribute('stroke')).toBe('none');
    expect(github.nativeElement.getAttribute('aria-label')).toBe('GitHub');
    expect(github.nativeElement.getAttribute('role')).toBe('img');
  });

  it.each([
    { file: 'verifi-chart.svg', index: 4, label: 'Visualization', size: '24', stroke: '2' },
    { file: 'better-plants-report.svg', index: 5, label: 'Better Plants report', size: '16', stroke: '1.75' },
    { file: 'facility-analysis-report.svg', index: 6, label: 'Facility analysis report', size: '24', stroke: undefined },
    { file: 'facility-analysis-report.svg', index: 7, label: 'Facility analysis report override', size: '20', stroke: '2' },
    { file: 'pump.svg', index: 8, label: 'Pump', size: '16', stroke: undefined },
    { file: 'fan.svg', index: 9, label: 'Fan', size: '24', stroke: undefined },
    { file: 'fan.svg', index: 10, label: 'Fan override', size: '32', stroke: '2' },
    { file: 'process-heating.svg', index: 11, label: 'Process heating', size: '16', stroke: undefined },
    { file: 'process-cooling.svg', index: 12, label: 'Process cooling', size: '24', stroke: undefined },
    { file: 'process-cooling.svg', index: 13, label: 'Process cooling override', size: '32', stroke: '2' },
    { file: 'steam.svg', index: 14, label: 'Steam', size: '24', stroke: undefined },
    { file: 'steam.svg', index: 15, label: 'Steam override', size: '16', stroke: '2' },
    { file: 'compressed-air.svg', index: 16, label: 'Compressed air', size: '24', stroke: undefined },
    { file: 'compressed-air.svg', index: 17, label: 'Compressed air override', size: '16', stroke: '2' },
    { file: 'energy-use-group.svg', index: 18, label: 'Energy-use group', size: '24', stroke: undefined },
    { file: 'energy-use-group.svg', index: 19, label: 'Energy-use group override', size: '16', stroke: '2' },
    { file: 'motor.svg', index: 20, label: 'Motor', size: '24', stroke: undefined },
    { file: 'motor.svg', index: 21, label: 'Motor override', size: '16', stroke: '2' },
    { file: 'group-energy-footprint.svg', index: 22, label: 'Group energy footprint', size: '24', stroke: undefined },
    { file: 'group-energy-footprint.svg', index: 23, label: 'Group energy footprint override', size: '16', stroke: '2' },
    { file: 'facility-energy-footprint.svg', index: 24, label: 'Facility energy footprint', size: '24', stroke: undefined },
    { file: 'facility-energy-footprint.svg', index: 25, label: 'Facility energy footprint override', size: '16', stroke: '2' },
    { file: 'heatmap.svg', index: 26, label: 'Heatmap', size: '24', stroke: undefined },
    { file: 'heatmap.svg', index: 27, label: 'Heatmap override', size: '16', stroke: '2' },
    { file: 'treemap.svg', index: 28, label: 'Treemap', size: '24', stroke: undefined },
    { file: 'treemap.svg', index: 29, label: 'Treemap override', size: '16', stroke: '2' },
    { file: 'sankey.svg', index: 30, label: 'Sankey', size: '24', stroke: undefined },
    { file: 'sankey.svg', index: 31, label: 'Sankey override', size: '16', stroke: '2' },
    { file: 'sunburst.svg', index: 32, label: 'Sunburst', size: '24', stroke: undefined },
    { file: 'sunburst.svg', index: 33, label: 'Sunburst override', size: '16', stroke: '2' },
    { file: 'sidepanel-open.svg', index: 34, label: 'Open side panel', size: '24', stroke: undefined },
    { file: 'sidepanel-open.svg', index: 35, label: 'Open side panel override', size: '16', stroke: '2' },
    { file: 'sidepanel-collapse.svg', index: 36, label: 'Collapse side panel', size: '24', stroke: undefined },
    { file: 'sidepanel-collapse.svg', index: 37, label: 'Collapse side panel override', size: '16', stroke: '2' },
    { file: 'modeling-report.svg', index: 38, label: 'Modeling report', size: '24', stroke: undefined },
    { file: 'modeling-report.svg', index: 39, label: 'Modeling report override', size: '16', stroke: '2' },
    { file: 'emissions-factors-report.svg', index: 40, label: 'Emissions factors report', size: '24', stroke: undefined },
    { file: 'emissions-factors-report.svg', index: 41, label: 'Emissions factors report override', size: '16', stroke: '2' },
    { file: 'emissions-report.svg', index: 42, label: 'Emissions report', size: '24', stroke: undefined },
    { file: 'emissions-report.svg', index: 43, label: 'Emissions report override', size: '16', stroke: '2' },
    { file: 'savings-report.svg', index: 44, label: 'Savings report', size: '24', stroke: undefined },
    { file: 'savings-report.svg', index: 45, label: 'Savings report override', size: '16', stroke: '2' },
    { file: 'data-quality-report.svg', index: 46, label: 'Data quality report', size: '24', stroke: undefined },
    { file: 'data-quality-report.svg', index: 47, label: 'Data quality report override', size: '16', stroke: '2' },
    { file: 'cost-savings-report.svg', index: 48, label: 'Cost savings report', size: '24', stroke: undefined },
    { file: 'cost-savings-report.svg', index: 49, label: 'Cost savings report override', size: '16', stroke: '2' },
    { file: 'performance-report.svg', index: 50, label: 'Performance report', size: '24', stroke: undefined },
    { file: 'performance-report.svg', index: 51, label: 'Performance report override', size: '16', stroke: '2' }
  ])('renders $file through the same themed, accessible icon API', ({ file, index, label, size, stroke }) => {
    const source = readFileSync(join(process.cwd(), 'src/assets/icons', file), 'utf8');
    const document = new DOMParser().parseFromString(source, 'image/svg+xml');
    const original = [...document.querySelectorAll('path')].map(path => path.getAttribute('d'));
    const host: HTMLElement = fixture.nativeElement.querySelectorAll('app-ui-icon')[index];
    expect([...host.querySelectorAll('path')].map(path => path.getAttribute('d'))).toEqual(original);
    expect(host.getAttribute('aria-label')).toBe(label);
    expect(host.getAttribute('role')).toBe('img');
    expect(host.querySelector('svg')?.getAttribute('width')).toBe(size);
    const sourcePaths = [...document.querySelectorAll('path')];
    const renderedPaths = [...host.querySelectorAll('path')];
    renderedPaths.forEach((path, index) => {
      const sourcePath = sourcePaths[index];
      expect(path.getAttribute('stroke')).toBe(sourcePath.getAttribute('stroke') ?? document.documentElement.getAttribute('stroke') ?? 'currentColor');
      expect(path.getAttribute('fill')).toBe(sourcePath.getAttribute('fill') ?? document.documentElement.getAttribute('fill') ?? 'none');
      expect(path.getAttribute('opacity')).toBe(sourcePath.getAttribute('opacity'));
    });
    expect([...host.querySelectorAll('path')].map(path => path.getAttribute('stroke-width')))
      .toEqual(sourcePaths.map(path => stroke ?? path.getAttribute('stroke-width') ?? document.documentElement.getAttribute('stroke-width')));
    expect(host.querySelector('path')?.getAttribute('stroke-linecap')).toBe('round');
    const sourceShapes = [...document.querySelectorAll('circle, rect, ellipse')];
    const renderedShapes = [...host.querySelectorAll('circle, rect, ellipse')];
    const geometryAttributes = ['cx', 'cy', 'r', 'x', 'y', 'width', 'height', 'rx', 'ry'];
    expect(renderedShapes.map(shape => [shape.tagName, ...geometryAttributes.map(attribute => shape.getAttribute(attribute))]))
      .toEqual(sourceShapes.map(shape => [shape.tagName, ...geometryAttributes.map(attribute => shape.getAttribute(attribute))]));
    expect(renderedShapes.map(shape => shape.getAttribute('stroke-width')))
      .toEqual(sourceShapes.map(shape => stroke ?? shape.getAttribute('stroke-width') ?? document.documentElement.getAttribute('stroke-width')));
    renderedShapes.forEach((shape, index) => {
      const sourceShape = sourceShapes[index];
      expect(shape.getAttribute('stroke')).toBe(sourceShape.getAttribute('stroke') ?? document.documentElement.getAttribute('stroke') ?? 'currentColor');
      expect(shape.getAttribute('fill')).toBe(sourceShape.getAttribute('fill') ?? document.documentElement.getAttribute('fill') ?? 'none');
      expect(shape.getAttribute('opacity')).toBe(sourceShape.getAttribute('opacity'));
    });
  });

  it('maps the spreadsheet columns icon to LayoutTable01Icon', () => {
    expect(ICON_REGISTRY.spreadsheetColumns).toBe(LayoutTable01Icon);
  });

  it('maps the save icon to SaveIcon', () => {
    expect(ICON_REGISTRY.save).toBe(SaveIcon);
  });

  it('maps the analysis icon to MicroscopeIcon', () => {
    expect(ICON_REGISTRY.analysis).toBe(MicroscopeIcon);
  });

  it('maps the comparison fruit icons to their Hugeicons', () => {
    expect(ICON_REGISTRY.apple).toBe(Apple01Icon);
    expect(ICON_REGISTRY.orange).toBe(OrangeIcon);
  });
});
