import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { IconsModule } from '@app/v1/shared/icons/icons.module';
import { EmailListSignupComponent } from '@app/v1/shared/email-list-signup/email-list-signup.component';
import { AboutComponent } from './about/about.component';
import { AcknowledgmentsComponent } from './acknowledgments/acknowledgments.component';
import { FeedbackComponent } from './feedback/feedback.component';
import { PrivacyComponent } from './privacy/privacy.component';
import { InfoPageComponent } from './info-page/info-page.component';
import { InfoNavComponent } from './info-nav/info-nav.component';

@NgModule({
  declarations: [AboutComponent, AcknowledgmentsComponent, FeedbackComponent, PrivacyComponent, InfoPageComponent, InfoNavComponent],
  imports: [CommonModule, RouterModule, IconsModule, EmailListSignupComponent],
  exports: [InfoNavComponent]
})
export class InfoModule {}
