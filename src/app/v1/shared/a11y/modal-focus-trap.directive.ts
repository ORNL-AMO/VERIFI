import { DOCUMENT } from '@angular/common';
import { FocusTrap, FocusTrapFactory, InteractivityChecker } from '@angular/cdk/a11y';
import { DestroyRef, Directive, ElementRef, HostListener, afterEveryRender, afterNextRender, inject, input, output } from '@angular/core';
import { ModalFocusStackService } from './modal-focus-stack.service';

export type ModalFocusFallback = string | {
  readonly preferred?: string;
  readonly fallbacks: readonly string[];
};

/** CDK owns tabbing; this adapter owns the modal's focus and dismissal policy. */
@Directive({ selector: '[appModalFocusTrap]', standalone: true, host: { tabindex: '-1' } })
export class ModalFocusTrapDirective {
  /** Modeless sheets keep initial focus and Escape handling while allowing header navigation. */
  readonly modalFocusEnabled = input(true);
  readonly modalInitialFocus = input<string>();
  readonly modalFocusFallback = input<ModalFocusFallback>();
  readonly escapePressed = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly document = inject(DOCUMENT);
  private readonly checker = inject(InteractivityChecker);
  private readonly factory = inject(FocusTrapFactory);
  private readonly stack = inject(ModalFocusStackService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly opener = this.document.activeElement;
  private trap?: FocusTrap;
  private lastFocused?: HTMLElement;

  constructor() {
    afterNextRender(() => {
      if (this.destroyRef.destroyed || !this.host.isConnected) return;
      if (!this.modalFocusEnabled()) {
        if (!this.focus(this.host.querySelector('button'))) this.host.focus({ preventScroll: true });
        return;
      }
      this.trap = this.factory.create(this.host);
      this.stack.activate(this.trap);
      this.focusInitial();
    });
    afterEveryRender(() => {
      if (!this.trap || !this.stack.isActive(this.trap)) return;
      const active = this.document.activeElement;
      // Browsers may blur a disabled control to the body or retain it as active.
      // A normal blur/Tab transition can also briefly report the body. Recover
      // only when the previous modal control actually became unavailable.
      const lostUnavailableControl = active === this.document.body && this.lastFocused &&
        (!this.lastFocused.isConnected || !this.checker.isFocusable(this.lastFocused));
      if (lostUnavailableControl ||
          (active instanceof HTMLElement && this.host.contains(active) && !this.checker.isFocusable(active))) {
        this.focusInitial();
      }
    });
    this.destroyRef.onDestroy(() => {
      if (!this.trap) return;
      const active = this.stack.remove(this.trap);
      this.trap.destroy();
      if (!active) return;
      const fallback = this.modalFocusFallback();
      const preferred = typeof fallback === 'object' ? fallback.preferred : undefined;
      if (preferred && this.focus(this.document.querySelector<HTMLElement>(preferred))) return;
      if (this.focus(this.opener)) return;
      const selectors = typeof fallback === 'string' ? [fallback] : fallback?.fallbacks ?? [];
      for (const selector of selectors) {
        if (this.focus(this.document.querySelector<HTMLElement>(selector))) return;
      }
    });
  }

  @HostListener('focusin')
  onFocusIn(): void {
    const active = this.document.activeElement;
    if (this.trap && this.stack.isActive(this.trap) && active instanceof HTMLElement &&
        this.host.contains(active)) {
      this.lastFocused = active;
    }
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.modalFocusEnabled()) {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); this.escapePressed.emit();
      }
      return;
    }
    if (!this.trap || !this.stack.isActive(this.trap)) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); this.escapePressed.emit();
    } else if (event.key === 'Tab' && this.document.activeElement === this.host) {
      // The container is the fallback when a dialog has no enabled controls.
      event.preventDefault();
      if (event.shiftKey) this.trap.focusLastTabbableElement();
      else this.trap.focusFirstTabbableElement();
    }
  }

  private focusInitial(): void {
    const target = this.modalInitialFocus();
    if (target && this.focus(this.host.querySelector<HTMLElement>(target))) return;
    if (!this.trap?.focusInitialElement()) this.host.focus({ preventScroll: true });
  }

  private focus(element: Element | null): boolean {
    if (!(element instanceof HTMLElement) || !element.isConnected || element.closest('[inert], [aria-hidden="true"]') || !this.checker.isFocusable(element)) return false;
    element.focus({ preventScroll: true });
    return this.document.activeElement === element;
  }
}
