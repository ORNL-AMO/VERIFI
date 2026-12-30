import type { IconName } from '@app/v1/shared/icons/icon-registry';

export const INFO_PAGES = [
  { id: 'about', label: 'About', icon: 'file' },
  { id: 'feedback', label: 'Feedback', icon: 'feedback' },
  { id: 'acknowledgments', label: 'Acknowledgments', icon: 'acknowledgments' },
  { id: 'privacy', label: 'Privacy', icon: 'privacy' }
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type InfoPageId = typeof INFO_PAGES[number]['id'];

export function infoPageId(value: string | undefined): InfoPageId {
  return INFO_PAGES.find(page => page.id === value)?.id ?? 'about';
}
