export const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export const roles = {
  background: '배경', surface: '표면', 'surface-elevated': '높은 표면', 'text-primary': '기본 텍스트',
  'text-secondary': '보조 텍스트', border: '테두리', primary: '기본 색상', success: '성공', warning: '경고', error: '오류',
} as const;
export type Role = keyof typeof roles;
export type Mode = 'light' | 'dark';
export type Theme = Record<Role, string>;
export type Themes = Record<Mode, Theme>;
export type ColorGroup = { id: string; name: string; seed: string; scale: Record<number, string>; locks: Partial<Record<number, string>> };
export type ColorData = { groups: ColorGroup[]; lightOverrides: Partial<Theme>; darkOverrides: Partial<Theme> };
export type ColorChange =
  | { kind: 'generate'; id: string; input: string }
  | { kind: 'add'; name: string; input: string }
  | { kind: 'lock'; id: string; step: number; input: string | null }
  | { kind: 'semantic'; mode: Mode; role: Role; input: string | null };
export type ColorInfo = {
  hex: string; rgb: number[]; hsl: number[]; oklch: { l: number; c: number; h: number };
  whiteContrast: number; blackContrast: number;
};
export type Inspection = { info: ColorInfo; harmony: Array<{ name: string; colors: string[] }>;
  comparison: Array<{
    step: number; oklch: ColorInfo; rgb: ColorInfo; oklch_delta: number; rgb_delta: number; oklch_gamut_mapped: boolean;
  }>;
};
export type Candidate = { hex: string; ratio: number; delta: number; target: number };
export type Contrast = { foreground: ColorInfo; background: ColorInfo; ratio: number; candidates: Candidate[] };
export type ExportFormat = 'css' | 'json' | 'tailwind';
export type ExportOptions = { format: ExportFormat; primary: boolean; semantic: boolean; other: boolean };
export type CodeFile = { filename: string; content: string };
export type ColorExport = CodeFile & { count: number };
export type Destination = { id: string; exists: boolean };
export const defaultColor = '#5278FF';
export const hexColor = (input: string) => /^#[a-f\d]{6}$/i.test(input.trim());
export const formatRatio = (ratio: number) => `${ratio.toFixed(2)} : 1`;
export const tokenCount = (data: ColorData) => data.groups.length ? data.groups.length * steps.length + Object.keys(roles).length * 2 : 0;
