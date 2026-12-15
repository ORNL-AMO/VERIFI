import { Component, input } from '@angular/core';
import { SavingsDocument } from '../savings-document';

@Component({ selector: 'app-savings-document', standalone: false, templateUrl: './savings-document.component.html',
  styleUrls: ['./savings-document.component.css'] })
export class SavingsDocumentComponent {
  readonly document = input.required<SavingsDocument>();
}
