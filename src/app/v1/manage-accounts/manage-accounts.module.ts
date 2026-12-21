import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { ConfirmationDialogComponent } from '@app/v1/shared/a11y/confirmation-dialog.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { NotificationsModule } from '@app/v1/shared/notifications/notifications.module';
import { CreateAccountComponent } from '@app/v1/welcome/create-account/create-account.component';
import { ImportAccountBackupComponent } from '@app/v1/welcome/import-account-backup/import-account-backup.component';
import { ManageAccountsComponent } from './manage-accounts.component';

@NgModule({
  declarations: [ManageAccountsComponent],
  imports: [CommonModule, PortalModule, ConfirmationDialogComponent, IconComponent, NotificationsModule,
    CreateAccountComponent, ImportAccountBackupComponent],
  exports: [ManageAccountsComponent]
})
export class ManageAccountsModule { }
