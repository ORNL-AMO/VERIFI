import { TestBed } from '@angular/core/testing';
import { homeAccountOwner, homeDefinition } from '@domain/home/testing/home-fixtures';
import { HomeTemplateCatalog, HOME_COMPLETE_RECIPES } from './home-template-catalog.service';
import { decodeHomeDashboard } from '@domain/home/home-validation';
import { buildHomeChart } from '@domain/home/home-chart-recipes';

describe('complete Home recipe catalog', () => {
  it.each([homeAccountOwner, { kind: 'facility' as const, guid: 'facility-a' }])('ships the complete owner-bound Home independently of other templates for $kind', owner => {
    const catalog = TestBed.inject(HomeTemplateCatalog);
    expect(catalog.choices.map(choice => choice.template)).toEqual(['blank', 'home']);
    const blueprint = catalog.build('home', 'account-a', owner);
    expect(blueprint.charts).toEqual([]);
    expect(blueprint.version).toBe(1);
    expect(decodeHomeDashboard(blueprint.dashboard).state).toBe('valid');
    expect(blueprint.dashboard.widgets.map(widget => [widget.id, widget.templateKey, widget.kind, widget.size, widget.visibility])).toEqual([
      ['HOME.actions', 'HOME.actions', 'actions', 'full', 'always'],
      ['HOME.energy-goal', 'HOME.energy-goal', 'goal', 'half', 'always'],
      ['HOME.energy-trend', 'HOME.energy-trend', 'built-in-chart', 'half', 'always'],
      ['HOME.water-goal', 'HOME.water-goal', 'goal', 'half', 'water'],
      ['HOME.water-trend', 'HOME.water-trend', 'built-in-chart', 'half', 'water']
    ]);
    for (const widget of blueprint.dashboard.widgets) {
      if (widget.kind === 'goal') expect(widget.binding).toEqual({ kind: 'reporting', owner, category: widget.id.includes('water') ? 'water' : 'energy' });
      if (widget.kind === 'built-in-chart') {
        expect(widget.reference.owner).toEqual(owner);
        expect(widget.inherit).toEqual([]);
        const chart = buildHomeChart(widget.reference, 'account-a');
        expect(chart.state).toBe('ready');
        if (chart.state === 'ready') {
          expect(chart.definition.period).toEqual({ kind: 'all-history' });
          expect(chart.definition.sources[0]).toMatchObject({ measure: 'rolling-improvement', reporting: { kind: 'reporting', owner } });
        }
      }
    }
    expect(catalog.builtInViews('account-a', owner).map(view => view.reference)).toEqual([{ kind: 'built-in', template: 'home', version: 1 }]);
    expect(catalog.starterBlueprints('account-a', owner)).toBeUndefined();
    expect(() => catalog.build('goal-progress', 'account-a', owner)).toThrow('not available');
  });
  it('builds independent configurations and preserves an unavailable requested version', () => {
    const catalog = TestBed.inject(HomeTemplateCatalog), first = catalog.build('home', 'account-a', homeAccountOwner);
    const second = catalog.build('home', 'account-a', homeAccountOwner);
    expect(second).toEqual(first); expect(second.dashboard.widgets[1]).not.toBe(first.dashboard.widgets[1]);
    const goal = first.dashboard.widgets[1];
    if (goal.kind !== 'goal' || goal.binding.kind !== 'reporting') throw new Error('Expected shipped goal');
    (goal.binding.owner as { guid: string }).guid = 'changed';
    expect(catalog.build('home', 'account-a', homeAccountOwner)).toEqual(second);
    expect(homeAccountOwner.guid).toBe('account-a');
    expect(() => catalog.buildBuiltIn({ kind: 'built-in', template: 'home', version: 99 }, 'account-a', homeAccountOwner)).toThrow('unavailable');
  });
  it('exposes only Blank until complete recipes are provided and leaves starter initialization unavailable', () => {
    TestBed.configureTestingModule({ providers: [{ provide: HOME_COMPLETE_RECIPES, useValue: [] }] });
    const catalog = TestBed.inject(HomeTemplateCatalog);
    expect(catalog.choices.map(choice => choice.template)).toEqual(['blank']);
    expect(catalog.build('blank', 'account-a', homeAccountOwner).charts).toEqual([]);
    expect(catalog.starterBlueprints('account-a', homeAccountOwner)).toBeUndefined();
    expect(() => catalog.build('home', 'account-a', homeAccountOwner)).toThrow('not available');
  });
  it('consumes a complete provider recipe without advertising missing starter compositions', () => {
    TestBed.configureTestingModule({ providers: [{ provide: HOME_COMPLETE_RECIPES, useValue: [{ template: 'home', label: 'Complete test recipe', description: 'Provider boundary fixture', complete: true,
      build: () => ({ template: 'home', version: 3, dashboard: homeDefinition(), charts: [] }) }] }] });
    const catalog = TestBed.inject(HomeTemplateCatalog);
    expect(catalog.build('home', 'account-a', homeAccountOwner)).toMatchObject({ template: 'home', version: 3 });
    expect(catalog.starterBlueprints('account-a', homeAccountOwner)).toBeUndefined();
  });
});
