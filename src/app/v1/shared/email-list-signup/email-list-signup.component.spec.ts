import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EmailListSubscribeService } from '@shared/email-list-subscribe/email-list-subscribe.service';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { EmailListSignupComponent } from './email-list-signup.component';

describe('EmailListSignupComponent', () => {
  let fixture: ComponentFixture<EmailListSignupComponent>;
  let submittedStatus: BehaviorSubject<'error' | 'success' | 'sending' | undefined>;
  let checkEmailValid: ReturnType<typeof vi.fn>;
  let submitSubscriberEmail: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    submittedStatus = new BehaviorSubject<'error' | 'success' | 'sending' | undefined>(undefined);
    checkEmailValid = vi.fn(email => email?.includes('@') ? undefined : 'Please enter a valid email address.');
    submitSubscriberEmail = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      imports: [EmailListSignupComponent],
      providers: [
        { provide: EmailListSubscribeService, useValue: { submittedStatus, checkEmailValid, submitSubscriberEmail } }
      ]
    });
    fixture = TestBed.createComponent(EmailListSignupComponent);
    fixture.detectChanges();
  });

  it('validates email before submitting', () => {
    const component = fixture.componentInstance;
    component.email.setValue('bad-email');

    component.submitSubscriber();

    expect(submitSubscriberEmail).not.toHaveBeenCalled();
    expect(component.invalidEmailMessage).toContain('valid email');
  });

  it('submits the typed email through the rendered form', () => {
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = 'person@example.com';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(submitSubscriberEmail).toHaveBeenCalledWith('person@example.com');
  });

  it('keeps the Feedback signup labeled and announces sending and opt-in confirmation', () => {
    fixture.componentRef.setInput('context', 'feedback');
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(fixture.nativeElement.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Email address');
    expect(fixture.nativeElement.querySelector('button')?.textContent).toBe('Subscribe to Updates');

    input.value = 'feedback@example.com';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(submitSubscriberEmail).toHaveBeenCalledWith('feedback@example.com');

    submittedStatus.next('sending');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Sending subscription request');

    submittedStatus.next('success');
    fixture.detectChanges();
    const confirmation = fixture.nativeElement.querySelector('[role="status"]')?.textContent;
    expect(confirmation).toContain('feedback@example.com');
    expect(confirmation).toContain('opt-in link');
  });

  it('submits valid email and renders success and error states', () => {
    const component = fixture.componentInstance;
    component.email.setValue('person@example.com');

    component.submitSubscriber();
    expect(submitSubscriberEmail).toHaveBeenCalledWith('person@example.com');

    submittedStatus.next('success');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('confirmation email');

    submittedStatus.next('error');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('network connection');
  });

  it('keeps service errors contained in the component', () => {
    submitSubscriberEmail.mockReturnValueOnce(throwError(() => new Error('network')));
    fixture.componentInstance.email.setValue('person@example.com');

    expect(() => fixture.componentInstance.submitSubscriber()).not.toThrow();
  });
});
