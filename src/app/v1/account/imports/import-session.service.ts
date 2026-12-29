import { Injectable, computed, signal } from '@angular/core';
import { ImportCommitSummary, ImportFileDraft, ImportOriginContext } from '@data/import/spreadsheet-import.models';
import type { UploadNavigationState } from './upload-navigation-state';

type ImportSessionOrigin = ImportOriginContext & Partial<UploadNavigationState>;

@Injectable({ providedIn: 'root' })
export class ImportSessionService {
  private accountGuid: string | undefined;
  private readonly draftsState = signal<ImportFileDraft[]>([]);
  private readonly startedDraftIds = new Set<string>();
  private readonly originState = signal<ImportSessionOrigin>({});
  private readonly pendingState = signal(false);
  private readonly summariesState = signal<Readonly<Record<string, ImportCommitSummary>>>({});

  readonly drafts = this.draftsState.asReadonly();
  readonly origin = this.originState.asReadonly();
  readonly uploadNavigationState = computed<UploadNavigationState | undefined>(() => {
    const uploadCancelUrl = this.origin().uploadCancelUrl;
    return uploadCancelUrl ? { uploadCancelUrl } : undefined;
  });
  readonly pending = this.pendingState.asReadonly();
  readonly recoveryDraft = computed(() => this.draftsState().find(draft =>
    draft.kind === 'energy-uses-template' && !!draft.energyUses.recoverySummary));
  readonly navigationBlocked = computed(() => this.pending() || !!this.recoveryDraft());
  readonly hasUnsavedChanges = computed(() => this.draftsState().some(draft => draft.status !== 'completed'));

  enterAccount(accountGuid: string): boolean {
    if (this.accountGuid === accountGuid) return true;
    if (this.navigationBlocked()) return false;
    this.clear();
    this.accountGuid = accountGuid;
    return true;
  }

  begin(origin: ImportSessionOrigin): void {
    if (!this.draftsState().some(draft => draft.status !== 'completed')) this.originState.set(origin);
  }

  addDrafts(drafts: ImportFileDraft[]): void {
    this.draftsState.update(current => [...current, ...drafts]);
  }

  reprocessCompletedDraft(
    id: string,
    createDraft: (file: ImportFileDraft['file'], workbook: ImportFileDraft['workbook']) => ImportFileDraft
  ): ImportFileDraft | undefined {
    const completed = this.draft(id);
    if (completed?.status !== 'completed' || this.navigationBlocked()) return undefined;
    const draft = createDraft(completed.file, completed.workbook);
    this.addDrafts([draft]);
    return draft;
  }

  draft(id: string): ImportFileDraft | undefined {
    return this.draftsState().find(draft => draft.id === id);
  }

  startDraft(id: string): boolean {
    if (this.startedDraftIds.has(id)) return false;
    this.startedDraftIds.add(id);
    return true;
  }

  /** Remove the queue entry only; imported records are never deleted here. */
  removeDraft(id: string): boolean {
    const draft = this.draft(id);
    if (!draft || this.navigationBlocked() || draft.status === 'importing') return false;
    this.startedDraftIds.delete(id);
    this.draftsState.update(drafts => drafts.filter(value => value.id !== id));
    this.summariesState.update(current => {
      const summaries = { ...current };
      delete summaries[id];
      return summaries;
    });
    return true;
  }

  updateDraft(id: string, update: (draft: ImportFileDraft) => void): void {
    this.draftsState.update(drafts => drafts.map(draft => {
      if (draft.id !== id) return draft;
      update(draft);
      return { ...draft };
    }));
  }

  summary(draftId: string): ImportCommitSummary | undefined {
    return this.summariesState()[draftId];
  }

  setPending(pending: boolean): void {
    this.pendingState.set(pending);
  }

  complete(draftId: string, summary: ImportCommitSummary): void {
    this.updateDraft(draftId, draft => {
      draft.status = 'completed';
      draft.dataSubmitted = true;
    });
    this.summariesState.update(summaries => ({ ...summaries, [draftId]: summary }));
  }

  nextReady(excludingId?: string): ImportFileDraft | undefined {
    return this.draftsState().find(draft => draft.id !== excludingId && draft.status === 'ready');
  }

  clear(): void {
    this.startedDraftIds.clear();
    this.draftsState.set([]);
    this.summariesState.set({});
    this.originState.set({});
  }
}
