export type SourceLink = { folder: string; exclusions: string[]; scannedAt: number; fileCount: number };
export type SourceComponent = { name: string; line: number; uses: string[]; classes: string[]; props: string[] };
export type SourceFile = {
  path: string; imports: string[]; components: SourceComponent[]; partial: boolean;
  definitions: Array<{ name: string; value: string; line: number; mode: string }>;
  routes: Array<{ path: string; line: number }>;
  styles: Array<{ property: string; value: string; line: number; selector: string; media: string }>;
};
export type Finding = {
  kind: 'different' | 'unresolved' | 'missing' | 'undefined'; role: string; mode: string;
  path: string | null; line: number | null; actual: string | null; expected: string | null; affected: string[];
};
export type SourceReport = {
  fileCount: number; componentCount: number; variableCount: number; partialCount: number; skipped: number;
  truncated: boolean; stacks: string[]; files: SourceFile[]; dependencies: Array<{ from: string; to: string }>;
  findings: Finding[];
};
