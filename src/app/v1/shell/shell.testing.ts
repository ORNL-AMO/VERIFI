import { PortalModule } from '@angular/cdk/portal';
import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule } from '@angular/router';
import { LocalStorageService } from 'ngx-webstorage';
import { ShellHeaderTestModule } from './header/shell-header.testing';
import { ShellComponent } from './shell.component';

@NgModule({
  imports: [CommonModule, PortalModule, RouterModule, ShellHeaderTestModule, NoopAnimationsModule],
  declarations: [ShellComponent],
  exports: [ShellComponent],
  providers: [{ provide: LocalStorageService, useValue: { retrieve: () => undefined, store: () => undefined } }]
})
export class ShellTestModule {}
