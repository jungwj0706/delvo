import { invoke } from '@tauri-apps/api/core';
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
