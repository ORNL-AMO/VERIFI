import type { HomeTemplateBlueprint } from '@data/home/home-template-graph';
import type { HomeOwner, HomeWidget } from '@domain/home/home-dashboard';
import type { CompleteHomeRecipe } from './home-template-catalog.service';

function buildHome(_accountGuid: string, owner: HomeOwner): HomeTemplateBlueprint {
  const categoryWidgets = (category: 'energy' | 'water'): readonly HomeWidget[] => {
    const label = category === 'energy' ? 'Energy' : 'Water';
    const visibility = category === 'water' ? 'water' : 'always';
    return [
      { id: `HOME.${category}-goal`, templateKey: `HOME.${category}-goal`, kind: 'goal', title: `${label} goal`, size: 'half', visibility,
        binding: { kind: 'reporting', owner: structuredClone(owner), category } },
      { id: `HOME.${category}-trend`, templateKey: `HOME.${category}-trend`, kind: 'built-in-chart', title: `${label} rolling improvement`, size: 'half', visibility,
        reference: { kind: 'built-in', recipe: `reporting-${category}-rolling`, version: 1, owner: structuredClone(owner) }, inherit: [], overrides: {} }
    ];
  };
  return { template: 'home', version: 1, charts: [], dashboard: {
    version: 1, name: 'Home', visibility: 'always', defaults: {}, widgets: [
      { id: 'HOME.actions', templateKey: 'HOME.actions', kind: 'actions', title: 'Prioritized actions', size: 'full', visibility: 'always', settings: { scope: 'owner' } },
      ...categoryWidgets('energy'), ...categoryWidgets('water')
    ]
  } };
}

/** Only complete compositions ship here. Builds never allocate saved records or share mutable configuration. */
export const HOME_RECIPES: readonly CompleteHomeRecipe[] = Object.freeze([
  Object.freeze({ template: 'home', label: 'Home', description: 'Prioritized actions, energy goals and reporting improvement, with water progress when applicable.',
    complete: true, build: buildHome } satisfies CompleteHomeRecipe)
]);
