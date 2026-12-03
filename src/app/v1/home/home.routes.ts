import { Route } from '@angular/router';
import { protectedNavigationPreflightGuard } from '@app/v1/shared/navigation/unsaved-changes.guard';
import { HomeDashboardComponent } from './dashboard/dashboard.component';
import { homeLeaveGuard } from './home-navigation.guards';
import { HOME_SCREENS } from './home-screens';
import { HomeScreenPlaceholderComponent } from './screen-placeholder/screen-placeholder.component';

const navigation: Pick<Route, 'canActivate' | 'canDeactivate' | 'runGuardsAndResolvers'> = {
  canActivate: [protectedNavigationPreflightGuard],
  canDeactivate: [homeLeaveGuard],
  runGuardsAndResolvers: 'always'
};

export const HOME_ROUTE: Route = {
  path: 'home',
  children: HOME_SCREENS.map(screen => ({
    path: screen.path,
    pathMatch: 'full',
    component: screen.path === '' ? HomeDashboardComponent : HomeScreenPlaceholderComponent,
    ...navigation
  }))
};
