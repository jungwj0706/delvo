import { invoke } from '@tauri-apps/api/core';
import type { ColorChange, ColorExport, Contrast, Destination, ExportOptions, Inspection, Themes } from './features/color/model';
import type { Asset, ImportBatch, OpenProject, Project, ProjectDetails, ProjectEntry } from './model';

export const api = {
  listProjects: () => invoke<ProjectEntry[]>('list_projects'),
  openProject: (id: string) => invoke<OpenProject>('open_project', { id }),
  openFolder: () => invoke<OpenProject | null>('open_project_folder'),
  create: (details: ProjectDetails) => invoke<OpenProject>('create_project', { details }),
  update: (id: string, details: ProjectDetails) => invoke<Project>('update_project', { id, details }),
  delete: (id: string) => invoke<void>('delete_project', { id }),
  workspacePath: () => invoke<string>('workspace_path'),
  assets: (projectId: string) => invoke<Asset[]>('list_assets', { projectId }),
  chooseImages: (folder = false) => invoke<ImportBatch | null>('choose_images', { folder }),
  importImages: (projectId: string, batchId: string) =>
    invoke<[Project, Asset[]]>('import_images', { projectId, batchId }),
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
