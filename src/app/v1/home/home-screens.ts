export const HOME_SCREENS = [
  { path: '', label: 'Home', visibility: 'always' },
  { path: 'energy-consumption', label: 'Energy Consumption', visibility: 'always' },
  { path: 'water-consumption', label: 'Water Consumption', visibility: 'water' },
  { path: 'energy-footprint', label: 'Energy Footprint', visibility: 'always' },
  { path: 'cost-overview', label: 'Cost Overview', visibility: 'always' },
  { path: 'emissions-overview', label: 'Emissions Overview', visibility: 'emissions' }
] as const;

export type HomeScreenPath = typeof HOME_SCREENS[number]['path'];

export function homeScreenForPath(path: string) {
  return HOME_SCREENS.find(screen => screen.path === path);
}
