import type { Type } from '@angular/core';
import { Route } from '@angular/router';
import { protectedNavigationPreflightGuard } from '@app/v1/shared/navigation/unsaved-changes.guard';
import { HomeDashboardComponent } from './dashboard/dashboard.component';
import { homeLeaveGuard } from './navigation/home-navigation.guards';
import { HOME_SCREENS, type HomeScreenPath } from './home-screens';
import { HomeScreenPlaceholderComponent } from './screens/screen-placeholder/screen-placeholder.component';

const navigation: Pick<Route, 'canActivate' | 'canDeactivate' | 'runGuardsAndResolvers'> = {
  canActivate: [protectedNavigationPreflightGuard],
  canDeactivate: [homeLeaveGuard],
  runGuardsAndResolvers: 'always'
};

const screenComponents: Readonly<Partial<Record<HomeScreenPath, Type<unknown>>>> = {
  '': HomeDashboardComponent,
  'energy-consumption': HomeDashboardComponent
};

export const HOME_ROUTE: Route = {
  path: 'home',
  children: HOME_SCREENS.map(screen => ({
    path: screen.path,
    pathMatch: 'full',
    component: screenComponents[screen.path] ?? HomeScreenPlaceholderComponent,
    ...navigation
  }))
};
