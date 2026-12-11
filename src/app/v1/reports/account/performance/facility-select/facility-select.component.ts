import { Component, computed, effect, ElementRef, HostListener, inject, Injectable, input, OnDestroy, signal, ViewChild } from '@angular/core';
import { FormControl } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { FullscreenOverlayContainer, Overlay, OverlayContainer } from '@angular/cdk/overlay';

export interface FacilityChoice { readonly id: string; readonly label: string; }

/** Keep this picker inside the presentation's fullscreen surface and focus boundary. */
@Injectable()
class FacilitySelectOverlayContainer extends FullscreenOverlayContainer {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  override getContainerElement(): HTMLElement {
    const container = super.getContainerElement();
    const presentation = this.element.nativeElement.closest('.report-presentation');
    if (presentation && container.parentElement !== presentation) presentation.appendChild(container);
    return container;
  }
}

@Component({ selector: 'app-performance-facility-select', standalone: false,
  providers: [Overlay, { provide: OverlayContainer, useClass: FacilitySelectOverlayContainer }],
  templateUrl: './facility-select.component.html', styleUrls: ['./facility-select.component.css'] })
export class FacilitySelectComponent implements OnDestroy {
  readonly options = input.required<readonly FacilityChoice[]>();
  readonly control = input.required<FormControl<string>>();
  readonly query = new FormControl('', { nonNullable: true });
  private readonly queryValue = toSignal(this.query.valueChanges, { initialValue: '' });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly open = signal(false);
  readonly theme = signal('v1-root');
  readonly disabled = signal(false);
  private readonly selectedId = signal('');
  readonly selectedLabel = computed(() => this.options().find(option => option.id === this.selectedId())?.label ?? 'All facilities');
  private themeObserver?: MutationObserver;
  menuWidth = 260;
  @ViewChild('trigger') trigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('menu') menu?: ElementRef<HTMLElement>;
  @ViewChild('searchInput') set searchInput(input: ElementRef<HTMLInputElement> | undefined) { input?.nativeElement.focus(); }
  readonly choices = computed(() => {
    const query = this.queryValue().trim().toLocaleLowerCase();
    return this.options().filter(option => option.label.toLocaleLowerCase().includes(query))
      .slice().sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  });
  constructor() {
    effect(onCleanup => {
      const control = this.control();
      this.selectedId.set(control.value);
      this.disabled.set(control.disabled);
      const subscription = control.events.subscribe(() => {
        this.selectedId.set(control.value); this.disabled.set(control.disabled);
        if (control.disabled) this.close(false);
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }
  toggle(): void {
    if (this.open()) { this.close(); return; }
    this.query.setValue('');
    this.menuWidth = this.trigger?.nativeElement.getBoundingClientRect().width || 260;
    const root = this.host.nativeElement.closest('.v1-root');
    const syncTheme = () => this.theme.set(['v1-root', ...[...(root?.classList ?? [])]
      .filter(name => /^v1-(palette|theme|corners|contrast)-/.test(name))].join(' '));
    syncTheme();
    if (root && typeof MutationObserver !== 'undefined') {
      this.themeObserver = new MutationObserver(syncTheme);
      this.themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] });
    }
    this.open.set(true);
  }
  select(id: string): void { this.control().setValue(id); this.close(); }
  close(restoreFocus = true): void {
    this.open.set(false); this.themeObserver?.disconnect();
    if (restoreFocus) this.trigger?.nativeElement.focus();
  }
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); return; }
    const fromSearch = event.target === this.menu?.nativeElement.querySelector('input');
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || fromSearch && ['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...(this.menu?.nativeElement.querySelectorAll<HTMLButtonElement>('.facility-option') ?? [])];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : event.key === 'ArrowDown' ? (current + 1) % buttons.length : current <= 0 ? buttons.length - 1 : current - 1;
    buttons[index].focus();
  }
  @HostListener('document:focusin', ['$event']) onFocus(event: FocusEvent): void {
    if (this.open() && event.target instanceof Node && !this.host.nativeElement.contains(event.target)
      && !this.menu?.nativeElement.contains(event.target)) this.close(false);
  }
  ngOnDestroy(): void { this.themeObserver?.disconnect(); }
}
