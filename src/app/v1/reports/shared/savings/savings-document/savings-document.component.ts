import { Component, computed, input } from '@angular/core';
import { SavingsDocument, savingsEntryGroups } from '../savings-document';

@Component({ selector: 'app-savings-document', standalone: false, templateUrl: './savings-document.component.html',
  styleUrls: ['./savings-document.component.css'] })
export class SavingsDocumentComponent {
  readonly document = input.required<SavingsDocument>();
  readonly sections = computed(() => this.document().sections.map(section => ({ ...section, groups: savingsEntryGroups(section) })));
}
