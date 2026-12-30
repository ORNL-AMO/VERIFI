import { Routes } from '@angular/router';
import { AboutComponent } from './about/about.component';
import { AcknowledgmentsComponent } from './acknowledgments/acknowledgments.component';
import { FeedbackComponent } from './feedback/feedback.component';
import { PrivacyComponent } from './privacy/privacy.component';
import { InfoPageComponent } from './info-page/info-page.component';
import { INFO_PAGES, InfoPageId } from './info-pages';

const PAGE_COMPONENTS = { about: AboutComponent, feedback: FeedbackComponent,
  acknowledgments: AcknowledgmentsComponent, privacy: PrivacyComponent } satisfies Record<InfoPageId, unknown>;

export const INFO_ROUTE = {
  path: 'info', component: InfoPageComponent, children: [
    { path: '', pathMatch: 'full', redirectTo: 'about' },
    ...INFO_PAGES.map(page => ({ path: page.id, component: PAGE_COMPONENTS[page.id] })),
    { path: '**', redirectTo: 'about' }
  ]
} satisfies Routes[number];
