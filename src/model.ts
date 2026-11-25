import type { SourceLink } from './features/source/model';
import type { LayoutRules } from './features/layout/model';
import type { Flow } from './features/flow/model';
import type { ColorData } from './features/color/model';

export const platforms = { web: '웹', mobile: '모바일', desktop: '데스크톱', multi: '멀티 플랫폼' } as const;
export type Platform = keyof typeof platforms;
export type ProjectDetails = { name: string; description: string; platform: Platform; sample: boolean };
export type Activity = { message: string; time: number };
export type Project = ProjectDetails & { id: string; updatedAt: number; activities: Activity[]; colors: ColorData; flow: Flow; layout: LayoutRules; source: SourceLink | null };
export type ProjectEntry = ProjectDetails & { id: string; path: string; openedAt: number; available: boolean; tokenCount: number; screenCount: number };
export type OpenProject = { project: Project; path: string };
export type Asset = { id: string; name: string; mime: string; size: number; width: number; height: number };
export type ImportBatch = { id: string; files: Array<{ name: string; size: number }>; truncated: boolean };
export type View = 'overview' | 'palette' | 'theme' | 'contrast' | 'flow' | 'files' | 'layout' | 'source';
export type Run = (task: () => Promise<void>, retryable?: boolean) => Promise<void>;
export type Notify = (message: string, tone?: 'success' | 'info' | 'warn') => void;
export type ProjectActions = {
  project: Project;
  assets: Asset[];
  update: (project: Project) => void;
  updateAssets: (update: (assets: Asset[]) => Asset[]) => void;
  run: Run;
  notify: Notify;
};

export function formatDate(value: number) {
  const date = new Date(value);
  const options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  if (date.toDateString() !== new Date().toDateString()) return date.toLocaleString('ko-KR', { ...options, month: 'short', day: 'numeric' });
  return `오늘 ${date.toLocaleTimeString('ko-KR', options)}`;
}

export function formatSize(bytes: number) {
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toLocaleString('ko-KR', { maximumFractionDigits: 1 })} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024).toLocaleString('ko-KR')} KB`;
  return `${bytes} B`;
}

export function imageFormat(mime: string) {
  return mime === 'image/jpeg' ? 'JPG' : mime.split('/')[1].toUpperCase();
}
