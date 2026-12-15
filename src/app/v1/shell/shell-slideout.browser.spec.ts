import { ComponentPortal } from '@angular/cdk/portal';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppearanceService } from '@app/v1/appearance/appearance.service';
import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { page } from 'vitest/browser';
import { ModalPortalService } from './modal-portal.service';
import { ShellComponent } from './shell.component';
import { ShellTestModule } from './shell.testing';
import { WorkspaceLayoutService } from './workspace-layout.service';
import { WorkspaceNavigationService } from './workspace-navigation.service';

describe('Workspace slideouts at the shell portal in Chromium', () => {
  it('tracks panel resize previews and collapse while keeping narrow layouts clear of undocked panels', async () => {
    await page.viewport(1600, 900);
    TestBed.configureTestingModule({
      imports: [ShellTestModule],
      providers: [
        provideRouter([]),
        { provide: AppearanceService, useValue: { settings: () => ({}) } },
        { provide: ManualBackupDownloadService, useValue: {} },
        { provide: WorkspaceNavigationService, useValue: {
          isWorkspaceRoute: () => false, scopeNotice: () => '', contextNavigationError: () => ''
        } }
      ]
    });
    const fixture = TestBed.createComponent(ShellComponent);
    const layout = TestBed.inject(WorkspaceLayoutService);
    const portal = TestBed.inject(ModalPortalService);
    try {
      layout.updateGeometry({ width: 1600, viewport: 1600, rem: 16, rail: 80, supportOpen: true });
      portal.show(new ComponentPortal(WorkspaceSlideoutComponent));
      fixture.detectChanges();

      const root = fixture.nativeElement as HTMLElement;
      const layer = root.querySelector<HTMLElement>('.v1-workspace-slideout-layer')!;
      const panel = root.querySelector<HTMLElement>('.v1-workspace-slideout')!;
      expect(layer.closest('.v1-route-stage')).toBeNull();
      const bounds = () => layer.getBoundingClientRect();
      const initialLeft = bounds().left;
      const initialRight = bounds().right;
      expect(initialRight).toBeCloseTo(window.innerWidth - 352, 0);
      expect(panel.getBoundingClientRect().right).toBeCloseTo(initialRight, 0);

      layout.begin('support');
      layout.preview('support', 432);
      fixture.detectChanges();
      expect(bounds().right).toBeCloseTo(initialRight - 80, 0);
      expect(panel.getBoundingClientRect().right).toBeCloseTo(bounds().right, 0);
      expect(bounds().left).toBeCloseTo(initialLeft, 0);
      layout.commit('support');
      layout.setWidth('navigation', 312);
      fixture.detectChanges();
      expect(bounds().left).toBeCloseTo(initialLeft + 40, 0);

      layout.setSupportOpen(false);
      layout.setWidth('navigation', 0);
      fixture.detectChanges();
      expect(bounds().right).toBeCloseTo(window.innerWidth, 0);
      expect(bounds().left).toBeCloseTo(initialLeft - 272, 0);

      await page.viewport(1000, 900);
      layout.updateGeometry({ width: 1000, viewport: 1000, rem: 16, rail: 80, supportOpen: true });
      fixture.detectChanges();
      expect(bounds().right).toBeCloseTo(window.innerWidth, 0);

      await page.viewport(800, 900);
      layout.updateGeometry({ width: 800, viewport: 800, rem: 16, rail: 0, supportOpen: true });
      fixture.detectChanges();
      expect(bounds().left).toBe(0);
      expect(bounds().right).toBeCloseTo(window.innerWidth, 0);
    } finally {
      portal.hide();
      fixture.destroy();
      await page.viewport(1200, 800);
    }
  });
});
