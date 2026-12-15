import type { HomeContext } from '../context/home-context.service';
import { homeScreenRoute } from '@app/v1/routing/workspace-route';

export function homeScreenLinks(home: Pick<HomeContext, 'owner' | 'availableScreens' | 'context'>) {
  const owner = home.owner();
  if (!owner) return [];
  const activeScreen = home.context.routeState().homeScreen;
  return home.availableScreens().map(screen => ({
    ...screen, route: homeScreenRoute(owner, screen.path), active: screen.path === activeScreen
  }));
}
