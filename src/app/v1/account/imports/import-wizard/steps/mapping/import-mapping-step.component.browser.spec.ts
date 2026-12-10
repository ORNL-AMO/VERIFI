import { page, userEvent } from 'vitest/browser';
import { importMappingDropListId } from '../../import-mapping.models';
import { createImportWizardStateStub, renderImportStep } from '../import-step.test-support';
import { ImportMappingStepComponent } from './import-mapping-step.component';

describe('Facility mapping layout', () => {
  it.each(['meter', 'predictor'] as const)('scrolls Unmapped and Facilities independently for %s mapping', async type => {
    await page.viewport(1440, 900);
    const state = createImportWizardStateStub();
    const board = state.mappingBoard(type);
    const cards = Array.from({ length: 48 }, (_, index) => ({ id: `column-${index}`, label: `Column ${index + 1}`, index }));
    const unmappedLane = { ...board.unmappedLane, cards, totalCount: cards.length };
    const facilityLanes = Array.from({ length: 24 }, (_, index) => ({
      ...board.facilityLanes[0], id: `facility-${index}`, facilityId: `facility-${index}`, label: `Facility ${index + 1}`
    }));
    const lanes = [unmappedLane, ...facilityLanes];
    state.mappingBoard.mockReturnValue({
      ...board, unmappedLane, facilityLanes, lanes,
      destinations: lanes.map(({ id, facilityId, label }) => ({ id, facilityId, label })),
      connectedDropListIds: lanes.map(lane => importMappingDropListId(type, lane.id)),
      status: { ...board.status, totalCount: cards.length, unmappedCount: cards.length }
    });
    const { fixture } = renderImportStep(ImportMappingStepComponent, state, { mappingType: type });
    const root: HTMLElement = fixture.nativeElement;
    root.style.height = '400px';

    const unmapped = page.getByRole('region', { name: 'Unmapped columns', exact: true }).element() as HTMLElement;
    const facilities = page.getByRole('region', { name: 'Facilities', exact: true }).element() as HTMLElement;
    expect(unmapped.scrollHeight).toBeGreaterThan(unmapped.clientHeight);
    expect(facilities.scrollHeight).toBeGreaterThan(facilities.clientHeight);

    unmapped.focus();
    await userEvent.keyboard('{End}');
    await expect.poll(() => unmapped.scrollTop + unmapped.clientHeight).toBeCloseTo(unmapped.scrollHeight, 0);
    expect(facilities.scrollTop).toBe(0);

    facilities.focus();
    const unmappedPosition = unmapped.scrollTop;
    await userEvent.keyboard('{PageDown}');
    await expect.poll(() => facilities.scrollTop).toBeGreaterThan(0);
    expect(unmapped.scrollTop).toBe(unmappedPosition);

    await page.viewport(800, 900);
    expect(unmapped.scrollHeight).toBe(unmapped.clientHeight);
    expect(facilities.scrollHeight).toBe(facilities.clientHeight);
  });

  it.each(['meter', 'predictor'] as const)('filters and bulk-selects visible unmapped %s columns', async type => {
    await page.viewport(1440, 900);
    const state = createImportWizardStateStub();
    const board = state.mappingBoard(type);
    const cards = [
      { id: 'north-1', label: 'North line 1', index: 0 },
      { id: 'north-2', label: 'North line 2', index: 1 },
      { id: 'south-1', label: 'South line 1', index: 2 }
    ];
    state.mappingBoard.mockReturnValue({
      ...board,
      unmappedLane: { ...board.unmappedLane, cards, totalCount: cards.length },
      status: { ...board.status, totalCount: cards.length, unmappedCount: cards.length }
    });
    state.selectedMappingItemIds.set(['south-1', 'north-1']);
    state.setMappingItemsSelected.mockImplementation((itemIds: readonly string[], selected: boolean) => {
      state.selectedMappingItemIds.update(ids => selected
        ? [...new Set([...ids, ...itemIds])]
        : ids.filter(id => !itemIds.includes(id)));
    });
    renderImportStep(ImportMappingStepComponent, state, { mappingType: type });

    const filter = page.getByRole('searchbox', { name: 'Filter unmapped columns' });
    const selectAll = page.getByRole('checkbox', { name: 'Select all unmapped columns' });
    const moveHere = page.getByRole('button', { name: 'Move selected columns to Main Plant' });
    const south = page.getByRole('checkbox', { name: 'Select South line 1' });

    await userEvent.fill(filter, ' NORTH ');
    await expect.element(south).not.toBeInTheDocument();
    expect((selectAll.element() as HTMLInputElement).indeterminate).toBe(true);

    await selectAll.click();
    await expect.element(selectAll).toBeChecked();
    expect(state.setMappingItemsSelected).toHaveBeenLastCalledWith(['north-1', 'north-2'], true);
    await moveHere.click();
    expect(state.moveFacilityMappingItems).toHaveBeenLastCalledWith(type, ['north-1', 'north-2'], 'facility-1');

    await selectAll.click();
    await expect.element(moveHere).toBeDisabled();
    expect(state.setMappingItemsSelected).toHaveBeenLastCalledWith(['north-1', 'north-2'], false);

    await userEvent.fill(filter, 'no match');
    await expect.element(selectAll).toBeDisabled();
    await expect.element(page.getByText('No matching columns.')).toBeVisible();

    await userEvent.clear(filter);
    await expect.element(south).toBeChecked();
    await expect.element(moveHere).toBeEnabled();
  });
});
