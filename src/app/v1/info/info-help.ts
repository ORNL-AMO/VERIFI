import { infoPageId, type InfoPageId } from './info-pages';

const INFO_PAGE_HELP = {
  about: [
    'Learn what VERIFI is designed to do and who it is for. The **VERIFI** section covers **intended users**, local **data storage**, **analytics**, and the **open-source project**.',
    'Use **Desktop Application** to find the desktop download. When using the desktop app, **Web Application** links to the online version instead.',
    'Use the workspace navigation to return to your data, analyses, or reports. Your account and facility context remain selected while you read these pages.'
  ],
  feedback: [
    'Use **Stay Up to Date!** to subscribe to release news, webinars, and training events. Enter your email, select **Subscribe to Updates**, and follow the opt-in link in the confirmation email.',
    'Use the help-desk email link in **Bug Reporting** to report a bug or send feedback. Include your operating system, a screenshot, and a download of your current data set. Mention if you use an international version.',
    'If the automatic updater cannot download an update, use **GitHub Page** under **Updating Issues**. The latest release lists downloadable installers under **Assets**.'
  ],
  acknowledgments: [
    'Read about the organizations that developed and funded **VERIFI** and the **ORNL** contract supporting the work.',
    'The **staff list** identifies contributors and their roles. For assistance or bug reports, open **Feedback** and use the help-desk email link.'
  ],
  privacy: [
    'Read the privacy notice to understand what information is collected when the site is used and how the summary statistics are used.',
    'The **ORNL Security & Privacy Notice** link opens the full notice on the ORNL website.',
    'For information about where your VERIFI account data is stored, open **About** and read **Data Storage**.'
  ]
} as const satisfies Record<InfoPageId, readonly string[]>;

export function infoPageHelp(page: string): readonly string[] {
  return INFO_PAGE_HELP[infoPageId(page)];
}
