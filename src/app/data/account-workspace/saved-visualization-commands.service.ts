import type { IdbHomeDashboard } from '@data/models/idbModels/homeDashboard';
import { homeChartDependencies, homeChartUsage } from '@data/home/home-references';
import { Injectable } from '@angular/core';
import { getNewIdbSavedVisualization, IdbSavedVisualization } from '@data/models/idbModels/savedVisualization';
import { readSavedVisualization, SavedVisualizationReadResult } from '@data/visualizations/saved-visualization-record';
import { VisualizationDefinition } from '@domain/visualizations/visualization-definition';
import { AccountWorkspaceStore } from './account-workspace.store';
import { WorkspaceCommandBoundary } from './workspace-command-boundary.service';
import { WorkspaceWriteError } from './workspace-commands.models';
import { CreateVisualizationCommand, DeleteVisualizationCommand, DuplicateVisualizationCommand, VisualizationCommand, VisualizationCommandOutcome, VisualizationConflictError } from './visualization-commands.models';
import { VisualizationCommandHandler } from './handlers/visualization-command-handler.service';
import { inspectVisualizationReferences } from './visualization-reference-inspection';
import type { VisualizationCaptureSource, VisualizationCaptureOrigin } from '../visualizations/visualization-capture-origin';

@Injectable({ providedIn: 'root' })
export class SavedVisualizationCommands {
  private readonly running = new Map<string, Promise<VisualizationCommandOutcome>>();
  private readonly unpublished = new Map<string, VisualizationCommandOutcome>();
  constructor(private readonly boundary: WorkspaceCommandBoundary, private readonly handler: VisualizationCommandHandler,
    private readonly workspace: AccountWorkspaceStore) { }

  dependencies(guid: string) { return homeChartDependencies(this.workspace.homeDashboards(), guid); }
  prepareDelete(record: Readonly<IdbSavedVisualization>): DeleteVisualizationCommand {
    const homeUsage = homeChartUsage(this.workspace.homeDashboards().filter(dashboard => dashboard.accountId === record.accountId), record.guid);
    return { kind: 'delete', accountGuid: record.accountId, guid: record.guid, expectedRevision: record.revision,
      ...(homeUsage.length ? { homeUsage } : {}) };
  }

  async deleteSelected(accountGuid: string, commands: readonly DeleteVisualizationCommand[]): Promise<void> {
    const reviewed = structuredClone(commands);
    await this.boundary.execute({ entityKind: 'savedVisualization', changeKind: 'bulk',
      label: 'Deleting selected visualizations', notification: { successTitle: 'Selected visualizations deleted' },
      publication: { mode: 'reload' }
    }, () => {
      if (this.workspace.account()?.guid !== accountGuid)
        throw new WorkspaceWriteError('stale-workspace', 'The owning account changed before deleting the selected visualizations.');
      return this.handler.deleteSelected(reviewed, accountGuid);
    });
  }

  refreshDeletion(accountGuid: string): Promise<void> {
    return this.boundary.recoverCommittedPublication(accountGuid, true);
  }

  /** Keep this command in the live editor until acknowledged or explicitly discarded. */
  prepareCreate(definition: VisualizationDefinition, captureSource?: VisualizationCaptureSource, retainedCaptureOrigin?: VisualizationCaptureOrigin): CreateVisualizationCommand {
    const record = getNewIdbSavedVisualization(definition);
    return { kind: 'create', accountGuid: record.accountId, guid: record.guid,
      definition: structuredClone(definition), createdDate: record.createdDate.toISOString(), ...(captureSource ? { captureSource: structuredClone(captureSource) } : {}),
      ...(retainedCaptureOrigin ? { retainedCaptureOrigin: structuredClone(retainedCaptureOrigin) } : {}) };
  }

  prepareDuplicate(record: Readonly<IdbSavedVisualization>, name?: string): DuplicateVisualizationCommand {
    const decoded = readSavedVisualization(record);
    if (decoded.state !== 'valid' && decoded.state !== 'setup-required') throw new WorkspaceWriteError('validation-failed', 'Repair this visualization before duplicating it.');
    const proposal = this.prepareCreate({ ...decoded.definition, name: name ?? `${decoded.definition.name} (Copy)` });
    return { ...proposal, kind: 'duplicate', sourceGuid: record.guid, expectedRevision: record.revision };
  }

  submit(command: VisualizationCommand): Promise<VisualizationCommandOutcome> {
    let submitted: VisualizationCommand;
    let key: string;
    try { submitted = structuredClone(command); key = JSON.stringify(submitted); }
    catch (error) { return Promise.resolve({ state: 'failed', command, error }); }
    const unfinished = this.unpublished.get(key);
    if (unfinished) return Promise.resolve(unfinished);
    const pending = this.running.get(key);
    if (pending) return pending;
    const operation = this.execute(submitted).then(result => {
      if (result.state === 'refresh-required') this.unpublished.set(key, result);
      return result;
    }).finally(() => this.running.delete(key));
    this.running.set(key, operation);
    return operation;
  }

  private async execute(submitted: VisualizationCommand): Promise<VisualizationCommandOutcome> {
    let committed: IdbSavedVisualization | undefined;
    let persistenceFinished = false;
    let homeChanges: readonly IdbHomeDashboard[] = [];
    try {
      if (this.workspace.account()?.guid !== submitted.accountGuid) throw new WorkspaceWriteError('cross-account-entity', 'Select the owning account before saving this visualization.');
      const result = await this.boundary.execute({ entityKind: 'savedVisualization', entityGuid: submitted.guid,
        changeKind: submitted.kind === 'delete' ? 'delete' : submitted.kind === 'update' || submitted.kind === 'retarget' ? 'update' : 'add',
        label: submitted.kind === 'delete' ? 'Deleting visualization' : 'Saving visualization', notification: { suppressSuccessToast: true },
        ...(submitted.kind === 'update' || submitted.kind === 'retarget' ? { publication: { mode: 'patch' as const, buildPatch: (value: IdbSavedVisualization | undefined) => {
          if (!value) throw new WorkspaceWriteError('validation-failed', 'The committed visualization is unavailable for publication.');
          return { collections: [{ collection: 'savedVisualizations' as const, upsert: [value] },
            ...(homeChanges.length ? [{ collection: 'homeDashboards' as const, upsert: homeChanges }] : [])] };
        } } } : {}) }, async () => {
          if (submitted.kind === 'update' || submitted.kind === 'retarget') {
            const graph = submitted.kind === 'update' ? await this.handler.updateGraph(submitted, submitted.accountGuid) : await this.handler.retargetGraph(submitted, submitted.accountGuid);
            committed = graph.value; homeChanges = graph.homeDashboards;
          } else committed = submitted.kind === 'create' ? await this.handler.create(submitted, submitted.accountGuid)
            : submitted.kind === 'duplicate' ? await this.handler.duplicate(submitted, submitted.accountGuid)

            : (await this.handler.delete(submitted, submitted.accountGuid), undefined);
          persistenceFinished = true;
          return committed;
        });
      // Availability uses only the committed snapshot. It cannot turn a successful save into another write failure.
      const decoded = result.value ? readSavedVisualization(result.value) : undefined;
      const snapshot = this.workspace.snapshot();
      const referenceIssues = decoded && (decoded.state === 'valid' || decoded.state === 'setup-required') && snapshot
        ? inspectVisualizationReferences(decoded.definition, snapshot, result.value.preservation?.references)
        : result.value?.preservation?.references ?? [];
      return { state: 'committed', command: submitted, value: result.value, referenceIssues };
    } catch (error) {
      if (error instanceof VisualizationConflictError) return { state: 'conflict', command: submitted, current: error.current, error };
      return { state: persistenceFinished || error instanceof WorkspaceWriteError && error.persistenceCommitted ? 'refresh-required' : 'failed', command: submitted, error };
    }
  }

  async recover(accountGuid: string, guid: string): Promise<SavedVisualizationReadResult | undefined> {
    if (!this.workspace.isReady() || this.workspace.account()?.guid !== accountGuid)
      throw new WorkspaceWriteError('stale-workspace', 'Select the ready owning account before visualization recovery.');
    await this.boundary.recoverCommittedPublication(accountGuid, true);
    if (!this.workspace.isReady() || this.workspace.account()?.guid !== accountGuid)
      throw new WorkspaceWriteError('stale-workspace', 'The account changed before visualization recovery.');
    const record = this.workspace.savedVisualizations().find(item => item.guid === guid);
    for (const [key, result] of this.unpublished) {
      if (result.command.accountGuid === accountGuid && result.command.guid === guid) this.unpublished.delete(key);
    }
    return record ? readSavedVisualization(record) : undefined;
  }
}
