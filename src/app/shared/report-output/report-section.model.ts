export type ReportSectionType = 'text' | 'heading' | 'table' | 'chart' | 'image' | 'styledText';

export interface BaseSection {
    type: ReportSectionType;
    title?: string;
    pageBreakBefore?: boolean;
    pageBreakAfter?: boolean;
    tocInclude?: boolean;
    tocLabel?: string;
    bookmarkLevel?: number;
}

export interface TextSection extends BaseSection {
    type: 'text';
    content: string;
}

export interface HeadingSection extends BaseSection {
    type: 'heading';
}

export interface TableSection extends BaseSection {
    type: 'table';
    headers: Array<string | TableHeaderCell>;
    subHeaders?: Array<string | TableHeaderCell>;
    rows: string[][];
    /** Relative column widths, scaled to the available page width. */
    columnWidths?: number[];
    /** Keep columns together; rows may continue vertically. */
    fitColumns?: boolean;
    /** Zero-based source columns emphasized across every horizontal band. */
    shadedColumns?: readonly number[];
    /** Source row indexes that begin a new group, including across horizontal bands. */
    rowDividers?: readonly number[];
    /** Leading identifiers retained on each PDF column band; defaults to one. */
    repeatLeadingColumns?: number;
    equation?: ReportEquation;
}

export interface ReportEquation { readonly label: string; readonly expression: string; }

export interface ChartSection extends BaseSection {
    type: 'chart';
    imageDataProvider?: () => Promise<string>;
    caption?: string;
}

export interface ImageSection extends BaseSection {
    type: 'image';
    imageData?: string;
    imageDataProvider?: () => Promise<string>;
}

export type ReportSection = TextSection | HeadingSection | TableSection | ChartSection | ImageSection | StyledTextSection;

export interface TableHeaderCell {
    content: string;
    colSpan?: number;
    rowSpan?: number;
}

export interface StyledTextSection extends BaseSection {
    type: 'styledText';
    content: StyledText[];
    verticalCenter?: boolean;
}

export interface StyledText {
    text: string;
    fontSize?: number;
    color?: [number, number, number];
    bold?: boolean;
    align?: 'left' | 'center' | 'right';
    spaceAfter?: number;
}
