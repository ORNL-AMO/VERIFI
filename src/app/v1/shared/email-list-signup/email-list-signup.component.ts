import { Component, inject, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { EmailListSubscribeService } from '@shared/email-list-subscribe/email-list-subscribe.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';

@Component({
  selector: 'app-email-list-signup',
  templateUrl: './email-list-signup.component.html',
  styleUrls: ['./email-list-signup.component.css'],
  imports: [ReactiveFormsModule, IconComponent],
  standalone: true
})
export class EmailListSignupComponent {
  readonly context = input<'welcome' | 'feedback'>('welcome');
  private readonly emailSubscribeService = inject(EmailListSubscribeService);

  readonly email = new FormControl('', { nonNullable: true });
  readonly form = new FormGroup({ email: this.email });
  readonly submittedStatus = toSignal(this.emailSubscribeService.submittedStatus, { initialValue: undefined });
  invalidEmailMessage = '';

  setEmail(): void {
    this.checkValid();
  }

  checkValid(): void {
    this.invalidEmailMessage = this.emailSubscribeService.checkEmailValid(this.email.value.trim()) || '';
  }

  submitSubscriber(): void {
    const email = this.email.value.trim();
    this.invalidEmailMessage = this.emailSubscribeService.checkEmailValid(email) || '';

    if (!email || this.invalidEmailMessage) {
      return;
    }

    this.emailSubscribeService.submitSubscriberEmail(email).subscribe({ error: () => undefined });
  }
}
