mod assets;
mod color;
mod export;
mod flow;
mod responsive;
mod source;
mod workspace;

use std::path::PathBuf;
use tauri::{ipc::Response, AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, FilePath};
use uuid::Uuid;
use workspace::{error, OpenProject, Project, ProjectDetails, ProjectEntry, Workspace};

type CommandResult<T> = Result<T, String>;

async fn worker<T: Send + 'static>(
    operation: impl FnOnce() -> workspace::Result<T> + Send + 'static,
) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(operation)
        .await
        .map_err(|failure| failure.to_string())?
        .map_err(|failure| failure.to_string())
}

fn path(file: FilePath) -> workspace::Result<PathBuf> {
    file.into_path()
        .map_err(|_| error("로컬 파일 경로를 읽을 수 없습니다."))
}

#[tauri::command]
async fn list_projects(app: AppHandle) -> CommandResult<Vec<ProjectEntry>> {
    worker(move || app.state::<Workspace>().list()).await
}

#[tauri::command]
async fn create_project(app: AppHandle, details: ProjectDetails) -> CommandResult<OpenProject> {
    worker(move || app.state::<Workspace>().create(details)).await
}

#[tauri::command]
async fn open_project(app: AppHandle, id: Uuid) -> CommandResult<OpenProject> {
    worker(move || app.state::<Workspace>().open(id)).await
}

#[tauri::command]
async fn open_project_folder(app: AppHandle) -> CommandResult<Option<OpenProject>> {
    worker(move || {
        let Some(folder) = app
            .dialog()
            .file()
            .set_title("DELVO 프로젝트 폴더 열기")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        app.state::<Workspace>()
            .open_folder(path(folder)?)
            .map(Some)
    })
    .await
}

#[tauri::command]
async fn update_project(
    app: AppHandle,
    id: Uuid,
    details: ProjectDetails,
) -> CommandResult<Project> {
    worker(move || app.state::<Workspace>().update(id, details)).await
}

#[tauri::command]
async fn delete_project(app: AppHandle, id: Uuid) -> CommandResult<()> {
    worker(move || app.state::<Workspace>().delete(id)).await
}

#[tauri::command]
fn workspace_path(app: AppHandle) -> String {
    app.state::<Workspace>()
        .root()
        .to_string_lossy()
        .into_owned()
}

#[tauri::command]
async fn list_assets(app: AppHandle, project_id: Uuid) -> CommandResult<Vec<assets::Asset>> {
    worker(move || {
        app.state::<Workspace>()
            .read(project_id, |connection, _| assets::list(connection))
    })
    .await
}

#[tauri::command]
async fn choose_images(app: AppHandle, folder: bool) -> CommandResult<Option<assets::ImportBatch>> {
    worker(move || {
        let picker = app.dialog().file().set_title("화면 이미지 가져오기");
        let files = if folder {
            picker.blocking_pick_folder().map(|file| vec![file])
        } else {
            picker
                .add_filter("이미지", &["png", "jpg", "jpeg", "webp"])
                .blocking_pick_files()
        };
        let Some(files) = files else { return Ok(None) };
        let paths = files
            .into_iter()
            .map(path)
            .collect::<workspace::Result<Vec<_>>>()?;
        app.state::<assets::Imports>()
            .prepare(paths, folder)
            .map(Some)
    })
    .await
}

#[tauri::command]
async fn import_images(
    app: AppHandle,
    project_id: Uuid,
    batch_id: Uuid,
    screens: bool,
) -> CommandResult<(Project, Vec<assets::Asset>)> {
    worker(move || {
        let paths = app.state::<assets::Imports>().take(batch_id)?;
        assets::import(&app.state::<Workspace>(), project_id, paths, screens)
    })
    .await
}

#[tauri::command]
async fn read_asset(
    app: AppHandle,
    project_id: Uuid,
    id: Uuid,
    thumbnail: bool,
) -> CommandResult<Response> {
    worker(move || {
        app.state::<Workspace>().read(project_id, |connection, _| {
            assets::read(connection, id, thumbnail).map(|(_, bytes)| Response::new(bytes))
        })
    })
    .await
}

#[tauri::command]
async fn delete_asset(app: AppHandle, project_id: Uuid, id: Uuid) -> CommandResult<Project> {
    worker(move || assets::delete(&app.state::<Workspace>(), project_id, id)).await
}

#[tauri::command]
async fn inspect_color(input: String) -> CommandResult<color::Inspection> {
    worker(move || color::inspect(&input)).await
}

#[tauri::command]
async fn check_contrast(foreground: String, background: String) -> CommandResult<color::Contrast> {
    worker(move || color::contrast(&foreground, &background)).await
}

#[tauri::command]
async fn change_colors(
    app: AppHandle,
    project_id: Uuid,
    change: color::Change,
) -> CommandResult<Project> {
    worker(move || {
        app.state::<Workspace>()
            .change(project_id, |_, project| {
                let message = project.colors.change(change)?;
                project.record(message);
                Ok(())
            })
            .map(|(project, ())| project)
    })
    .await
}

#[tauri::command]
async fn color_themes(app: AppHandle, project_id: Uuid) -> CommandResult<color::Themes> {
    worker(move || {
        app.state::<Workspace>()
            .read(project_id, |_, project| Ok(project.colors.themes()))
    })
    .await
}

#[tauri::command]
async fn color_issues(app: AppHandle, project_id: Uuid) -> CommandResult<usize> {
    worker(move || {
        app.state::<Workspace>()
            .read(project_id, |_, project| Ok(project.colors.issues()))
    })
    .await
}

#[tauri::command]
async fn export_colors(
    app: AppHandle,
    project_id: Uuid,
    options: color::ExportOptions,
) -> CommandResult<color::Export> {
    worker(move || {
        app.state::<Workspace>().read(project_id, |_, project| {
            color::export(&project.colors, options)
        })
    })
    .await
}

#[tauri::command]
async fn choose_export_folder(
    app: AppHandle,
    filename: String,
) -> CommandResult<Option<export::Destination>> {
    worker(move || {
        let Some(folder) = app
            .dialog()
            .file()
            .set_title("내보내기 폴더 선택")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        app.state::<export::Exports>()
            .prepare(path(folder)?, &filename)
            .map(Some)
    })
    .await
}

#[tauri::command]
async fn save_export(
    app: AppHandle,
    destination: Uuid,
    content: String,
    overwrite: bool,
) -> CommandResult<export::SaveOutcome> {
    worker(move || {
        app.state::<export::Exports>()
            .save(destination, &content, overwrite)
    })
    .await
}

#[tauri::command]
async fn edit_flow(
    app: AppHandle,
    project_id: Uuid,
    revision: u64,
    edit: flow::Edit,
    activity: Option<String>,
) -> CommandResult<Project> {
    worker(move || {
        app.state::<Workspace>()
            .change(project_id, |connection, project| {
                project.flow.check_revision(revision)?;
                project.flow.replace(connection, edit)?;
                project.record(
                    activity
                        .as_deref()
                        .filter(|text| text.chars().count() <= 180)
                        .unwrap_or("플로우를 편집했습니다."),
                );
                Ok(())
            })
            .map(|(project, ())| project)
    })
    .await
}

#[tauri::command]
async fn open_asset_in_flow(
    app: AppHandle,
    project_id: Uuid,
    id: Uuid,
) -> CommandResult<(Project, Uuid)> {
    worker(move || {
        app.state::<Workspace>()
            .change(project_id, |connection, project| {
                let revision = project.flow.revision;
                let screen = flow::add_existing(connection, &mut project.flow, id)?;
                if project.flow.revision != revision {
                    project.record("에셋을 플로우 화면으로 추가했습니다.");
                }
                Ok(screen)
            })
    })
    .await
}

#[tauri::command]
async fn analyze_flow(app: AppHandle, project_id: Uuid, revision: u64) -> CommandResult<Project> {
    worker(move || {
        app.state::<Workspace>()
            .change(project_id, |_, project| {
                project.flow.check_revision(revision)?;
                project.flow.report = Some(flow::analyze(&project.flow));
                project.record("플로우 분석을 완료했습니다.");
                Ok(())
            })
            .map(|(project, ())| project)
    })
    .await
}

#[tauri::command]
async fn preview_flow_layout(
    app: AppHandle,
    project_id: Uuid,
    revision: u64,
) -> CommandResult<flow::Layout> {
    worker(move || {
        app.state::<Workspace>().read(project_id, |_, project| {
            project.flow.check_revision(revision)?;
            Ok(flow::arrange(&project.flow))
        })
    })
    .await
}

#[tauri::command]
async fn reachable_screens(app: AppHandle, project_id: Uuid, id: Uuid) -> CommandResult<Vec<Uuid>> {
    worker(move || {
        app.state::<Workspace>().read(project_id, |_, project| {
            Ok(flow::reach_from(&project.flow, id))
        })
    })
    .await
}

#[tauri::command]
async fn export_flow(app: AppHandle, project_id: Uuid) -> CommandResult<color::Export> {
    worker(move || {
        app.state::<Workspace>().read(project_id, |_, project| {
            Ok(color::Export {
                filename: "flow.json".into(),
                content: format!("{}\n", serde_json::to_string_pretty(&project.flow)?),
                count: project.flow.screens.len(),
            })
        })
    })
    .await
}

#[tauri::command]
async fn evaluate_layout(
    rules: responsive::Rules,
    viewport: u32,
) -> CommandResult<responsive::Evaluation> {
    worker(move || responsive::evaluate(&rules, viewport)).await
}

#[tauri::command]
async fn save_layout(
    app: AppHandle,
    project_id: Uuid,
    rules: responsive::Rules,
) -> CommandResult<Project> {
    worker(move || {
        app.state::<Workspace>()
            .change(project_id, |_, project| {
                rules.validate()?;
                let activity = if rules.optimized {
                    "최적화한 반응형 레이아웃 규칙을 저장했습니다."
                } else {
                    "반응형 레이아웃 규칙을 저장했습니다."
                };
                project.layout = rules;
                project.record(activity);
                Ok(())
            })
            .map(|(project, ())| project)
    })
    .await
}

#[tauri::command]
async fn export_layout(rules: responsive::Rules) -> CommandResult<color::Export> {
    worker(move || responsive::export(&rules)).await
}

#[tauri::command]
async fn scan_source(
    app: AppHandle,
    project_id: Uuid,
    choose: bool,
    exclusions: Vec<String>,
) -> CommandResult<Option<Project>> {
    worker(move || {
        let workspace = app.state::<Workspace>();
        let folder = if choose {
            let Some(folder) = app
                .dialog()
                .file()
                .set_title("분석할 소스 코드 폴더 선택")
                .blocking_pick_folder()
            else {
                return Ok(None);
            };
            path(folder)?.canonicalize()?
        } else {
            let folder = workspace.source_folder(project_id)?;
            if folder.canonicalize()? != folder {
                return Err(error(
                    "소스 코드 경로가 변경되었습니다. 폴더를 다시 선택하세요.",
                ));
            }
            folder
        };
        let (link, data) = source::scan(&folder, exclusions)?;
        if choose {
            workspace.authorize_source(project_id, &folder)?;
        }
        workspace
            .change(project_id, |transaction, project| {
                source::store(transaction, &data)?;
                project.record(format!(
                    "소스 코드 파일 {}개를 분석했습니다.",
                    link.file_count
                ));
                project.source = Some(link);
                Ok(())
            })
            .map(|(project, ())| Some(project))
    })
    .await
}

#[tauri::command]
async fn source_report(app: AppHandle, project_id: Uuid) -> CommandResult<source::Report> {
    worker(move || {
        app.state::<Workspace>()
            .read(project_id, |connection, project| {
                Ok(source::report(source::load(connection)?, &project.colors))
            })
    })
    .await
}

#[tauri::command]
async fn export_source_report(app: AppHandle, project_id: Uuid) -> CommandResult<color::Export> {
    worker(move || {
        app.state::<Workspace>()
            .read(project_id, |connection, project| {
                let report = source::report(source::load(connection)?, &project.colors);
                Ok(color::Export {
                    filename: "design-code-report.json".into(),
                    content: format!("{}\n", serde_json::to_string_pretty(&report)?),
                    count: project.source.as_ref().map_or(0, |link| link.file_count),
                })
            })
    })
    .await
}

#[tauri::command]
async fn backup_project(app: AppHandle, id: Uuid) -> CommandResult<Option<PathBuf>> {
    worker(move || {
        let Some(folder) = app
            .dialog()
            .file()
            .set_title("백업을 만들 폴더 선택")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        app.state::<Workspace>().backup(id, path(folder)?).map(Some)
    })
    .await
}

#[tauri::command]
async fn restore_project(app: AppHandle) -> CommandResult<Option<OpenProject>> {
    worker(move || {
        let Some(folder) = app
            .dialog()
            .file()
            .set_title("복원할 DELVO 백업 폴더 선택")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        app.state::<Workspace>().restore(path(folder)?).map(Some)
    })
    .await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            app.manage(Workspace::new(app.path().app_local_data_dir()?)?);
            app.manage(assets::Imports::default());
            app.manage(export::Exports::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            create_project,
            open_project,
            open_project_folder,
            update_project,
            delete_project,
            workspace_path,
            list_assets,
            choose_images,
            import_images,
            read_asset,
            delete_asset,
            inspect_color,
            check_contrast,
            change_colors,
            color_themes,
            color_issues,
            export_colors,
            choose_export_folder,
            save_export,
            edit_flow,
            open_asset_in_flow,
            analyze_flow,
            preview_flow_layout,
            reachable_screens,
            export_flow,
            evaluate_layout,
            save_layout,
            export_layout,
            scan_source,
            source_report,
            export_source_report,
            backup_project,
            restore_project,
        ])
        .run(tauri::generate_context!())
        .expect("DELVO 실행 실패");
}
