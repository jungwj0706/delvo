import type { SourceReport } from './features/source/model';
import type { LayoutEvaluation, LayoutRules } from './features/layout/model';
import { invoke } from '@tauri-apps/api/core';
import type { FlowEdit, FlowLayout } from './features/flow/model';
import type { ColorChange, ColorExport, Contrast, Destination, ExportOptions, Inspection, Themes } from './features/color/model';
import type { Asset, ImportBatch, OpenProject, Project, ProjectDetails, ProjectEntry } from './model';

export const api = {
  listProjects: () => invoke<ProjectEntry[]>('list_projects'),
  openProject: (id: string) => invoke<OpenProject>('open_project', { id }),
  openFolder: () => invoke<OpenProject | null>('open_project_folder'),
  create: (details: ProjectDetails) => invoke<OpenProject>('create_project', { details }),
  update: (id: string, details: ProjectDetails) => invoke<Project>('update_project', { id, details }),
  delete: (id: string) => invoke<void>('delete_project', { id }),
  backup: (id: string) => invoke<string | null>('backup_project', { id }),
  restore: () => invoke<OpenProject | null>('restore_project'),
  workspacePath: () => invoke<string>('workspace_path'),
  assets: (projectId: string) => invoke<Asset[]>('list_assets', { projectId }),
  chooseImages: (folder = false) => invoke<ImportBatch | null>('choose_images', { folder }),
  importImages: (projectId: string, batchId: string, screens = false) =>
    invoke<[Project, Asset[]]>('import_images', { projectId, batchId, screens }),
  readAsset: (projectId: string, id: string, thumbnail: boolean) =>
    invoke<ArrayBuffer>('read_asset', { projectId, id, thumbnail }),
  deleteAsset: (projectId: string, id: string) => invoke<Project>('delete_asset', { projectId, id }),
  copy: (text: string) => invoke<void>('plugin:clipboard-manager|write_text', { text }),
};

export const colorApi = {
  inspect: (input: string) => invoke<Inspection>('inspect_color', { input }),
  contrast: (foreground: string, background: string) => invoke<Contrast>('check_contrast', { foreground, background }),
  change: (projectId: string, change: ColorChange) => invoke<Project>('change_colors', { projectId, change }),
  themes: (projectId: string) => invoke<Themes>('color_themes', { projectId }),
  issues: (projectId: string) => invoke<number>('color_issues', { projectId }),
  export: (projectId: string, options: ExportOptions) => invoke<ColorExport>('export_colors', { projectId, options }),
};

export const exportApi = {
  choose: (filename: string) => invoke<Destination | null>('choose_export_folder', { filename }),
  save: (destination: string, content: string, overwrite: boolean) =>
    invoke<'saved' | 'exists'>('save_export', { destination, content, overwrite }),
};


export const flowApi = {
  edit: (projectId: string, revision: number, edit: FlowEdit, activity?: string) =>
    invoke<Project>('edit_flow', { projectId, revision, edit, activity }),
  openAsset: (projectId: string, id: string) => invoke<[Project, string]>('open_asset_in_flow', { projectId, id }),
  analyze: (projectId: string, revision: number) => invoke<Project>('analyze_flow', { projectId, revision }),
  layout: (projectId: string, revision: number) => invoke<FlowLayout>('preview_flow_layout', { projectId, revision }),
  reach: (projectId: string, id: string) => invoke<string[]>('reachable_screens', { projectId, id }),
  export: (projectId: string) => invoke<ColorExport>('export_flow', { projectId }),
};

export const layoutApi = {
  evaluate: (rules: LayoutRules, viewport: number) => invoke<LayoutEvaluation>('evaluate_layout', { rules, viewport }),
  save: (projectId: string, rules: LayoutRules) => invoke<Project>('save_layout', { projectId, rules }),
  export: (rules: LayoutRules) => invoke<ColorExport>('export_layout', { rules }),
};

export const sourceApi = {
  scan: (projectId: string, choose: boolean, exclusions: string[]) => invoke<Project | null>('scan_source', { projectId, choose, exclusions }),
  report: (projectId: string) => invoke<SourceReport>('source_report', { projectId }),
  export: (projectId: string) => invoke<ColorExport>('export_source_report', { projectId }),
};
