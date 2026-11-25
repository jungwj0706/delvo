import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, CircleAlert, Code2, Clock3, Files as FilesIcon, Grid2X2, LayoutDashboard, PanelsTopLeft, Minus, Workflow, Palette as PaletteIcon, Settings, Square, X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { api } from './api';
import { Files } from './features/Files';
import { DevBridge } from './features/source/DevBridge';
import { LayoutEngine } from './features/layout/LayoutEngine';
import { ColorEngine } from './features/color/ColorEngine';
import { Overview, ProjectForm, ProjectList } from './features/Workspace';
import { platforms } from './model';
import type { Asset, Notify, OpenProject, Project, ProjectEntry, Run, View } from './model';
import { Button, Confirm, Modal, WorkspaceBoundary } from './ui';

const FlowEngine = lazy(() => import('./features/flow/FlowEngine').then(module => ({ default: module.FlowEngine })));

const viewTitles: Record<View, string> = {
  overview: '개요', palette: '컬러 엔진', theme: '컬러 엔진', contrast: '컬러 엔진', flow: '플로우 엔진', files: '프로젝트 파일', layout: '레이아웃 엔진', source: '개발 브리지',
};

export default function App() {
  const [entries, setEntries] = useState<ProjectEntry[]>([]);
  const [opened, setOpened] = useState<OpenProject>();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [view, setView] = useState<View>('overview');
  const [flowEntry, setFlowEntry] = useState<{ screen?: string; importing: boolean }>();
  const [recent, setRecent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'new' | 'edit' | 'settings'>();
  const [deleteTarget, setDeleteTarget] = useState<ProjectEntry>();
  const [backupPath, setBackupPath] = useState('');
  const [workspacePath, setWorkspacePath] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'info' | 'warn' }>();
  const [failure, setFailure] = useState<{ message: string; retry?: () => void }>();
  const locked = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify: Notify = (message, tone = 'success') => {
    setNotice({ message, tone });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNotice(undefined), 4000);
  };
  const run: Run = async (task, retryable = false) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setFailure(undefined);
    try {
      await task();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setFailure({ message, retry: retryable ? () => void run(task, true) : undefined });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };

  const refresh = async () => setEntries(await api.listProjects());
  useEffect(() => {
    let mounted = true;
    api.listProjects().then(data => { if (mounted) setEntries(data); })
      .catch((error: unknown) => { if (mounted) setFailure({ message: String(error), retry: () => void run(refresh, true) }); })
      .finally(() => { if (mounted) setLoading(false); });
    api.workspacePath().then(path => { if (mounted) setWorkspacePath(path); }).catch(() => {});
    return () => { mounted = false; window.clearTimeout(toastTimer.current); };
  }, []);

  const load = async (next: OpenProject) => {
    const files = await api.assets(next.project.id);
    setOpened(next);
    setAssets(files);
    setView('overview');
    setModal(undefined);
  };

  const onFolder = () => void run(async () => {
    const next = await api.openFolder();
    if (next) await load(next);
  });
  const back = (showRecent = false) => {
    setOpened(undefined);
    setRecent(showRecent);
    void run(refresh, true);
  };
  const update = (project: Project) => setOpened(current => current?.project.id === project.id ? { ...current, project } : current);
  const project = opened?.project;
  const navigate = (next: View, importing = false, screen?: string) => {
    setFlowEntry(next === 'flow' ? { importing, screen } : undefined);
    setView(next);
  };
  const navButton = (key: View, label: string, icon?: React.ReactNode) => <button type="button"
    className={`nav-button ${!icon ? 'nav-child' : ''} ${view === key ? 'nav-active' : ''}`} aria-current={view === key ? 'page' : undefined}
    onClick={() => navigate(key)}>{icon}{label}</button>;
  const windowAction = (action: 'minimize' | 'toggleMaximize' | 'close') => void run(() => getCurrentWindow()[action]());

  return <div className="app-shell">
    <header className="titlebar" data-tauri-drag-region onDoubleClick={event => {
      if ((event.target as HTMLElement).closest('button')) return;
      if (event.target === event.currentTarget) windowAction('toggleMaximize');
    }}>
      <button type="button" className="brand" onClick={() => back()} aria-label="DELVO 프로젝트 목록">
        <span>D</span> DELVO
      </button>
      <div className="title-context" data-tauri-drag-region>
        {project ? <>{project.name}<ChevronRight size={12} />{viewTitles[view]}</> : '로컬 프로젝트'}
      </div>
      <div className="window-controls">
        <button type="button" aria-label="최소화" onClick={() => windowAction('minimize')}><Minus size={15} /></button>
        <button type="button" aria-label="창 크기 전환" onClick={() => windowAction('toggleMaximize')}><Square size={13} /></button>
        <button type="button" className="window-close" aria-label="닫기" onClick={() => windowAction('close')}><X size={17} /></button>
      </div>
    </header>
    <aside className="sidebar">
      <p className="sidebar-label">작업 공간</p>
      <nav aria-label="작업 공간">
        {project ? <>
          <div className="sidebar-project"><strong>{project.name.slice(0, 1).toUpperCase()}</strong><div><b>{project.name}</b>
            <span>{platforms[project.platform]} · 로컬 프로젝트</span></div></div>
          {navButton('overview', '개요', <LayoutDashboard size={16} />)}
          <div className="nav-group">
            <button type="button" className="nav-button" onClick={() => setView('palette')}><PaletteIcon size={16} />컬러 엔진</button>
            {navButton('palette', '팔레트')}{navButton('theme', '테마')}{navButton('contrast', '대비 검사')}
          </div>
          <div className="nav-group">{navButton('flow', '플로우 엔진', <Workflow size={16} />)}</div>
          <div className="nav-group">{navButton('layout', '레이아웃 엔진', <PanelsTopLeft size={16} />)}</div>
          <div className="nav-group">{navButton('source', '개발 브리지', <Code2 size={16} />)}</div>
          <div className="nav-group">{navButton('files', '프로젝트 파일', <FilesIcon size={16} />)}</div>
        </> : <>
          <button type="button" className={`nav-button ${!recent ? 'nav-active' : ''}`} aria-current={!recent ? 'page' : undefined}
            onClick={() => setRecent(false)}><Grid2X2 size={16} />프로젝트</button>
          <button type="button" className={`nav-button ${recent ? 'nav-active' : ''}`} aria-current={recent ? 'page' : undefined}
            onClick={() => setRecent(true)}><Clock3 size={16} />최근 프로젝트</button>
        </>}
      </nav>
      <div className="sidebar-bottom">
        {project && <button type="button" className="nav-button muted" onClick={() => back()}><ArrowLeft size={15} /> 전체 프로젝트</button>}
        <button type="button" className="nav-button muted" onClick={() => { setBackupPath(''); setModal('settings'); }}><Settings size={15} /> 설정</button>
        <small>DELVO v0.1.0</small>
      </div>
    </aside>
    <main className="workspace">
      <WorkspaceBoundary key={`${project?.id ?? 'projects'}-${['palette', 'theme', 'contrast'].includes(view) ? 'color' : view}`} recover={() => back()}>
      <Suspense fallback={<p className="page muted" role="status">작업 공간을 준비하는 중…</p>}>
      {!project ? <ProjectList projects={entries} recent={recent} loading={loading} onNew={() => setModal('new')}
        onFolder={onFolder} onOpen={id => void run(async () => load(await api.openProject(id)))}
        onDelete={setDeleteTarget} /> :
        (view === 'palette' || view === 'theme' || view === 'contrast') ? <ColorEngine key={project.id} view={view}
          navigate={setView} project={project} assets={assets} update={update} updateAssets={setAssets} run={run} notify={notify} /> :
        view === 'flow' ? <FlowEngine key={project.id} project={project} assets={assets} update={update} updateAssets={setAssets}
          run={run} notify={notify} initialScreen={flowEntry?.screen} importOnOpen={flowEntry?.importing ?? false} busy={busy} /> :
        view === 'layout' ? <LayoutEngine key={project.id} project={project} assets={assets} update={update} updateAssets={setAssets}
          run={run} notify={notify} /> :
        view === 'source' ? <DevBridge key={project.id} project={project} assets={assets} update={update} updateAssets={setAssets}
          run={run} notify={notify} /> :
        view === 'files' ? <Files key={project.id} project={project} assets={assets} update={update} updateAssets={setAssets} run={run}
          notify={notify} openFlow={screen => navigate('flow', false, screen)} /> :
          <Overview project={project} assetCount={assets.length} onSettings={() => setModal('edit')} navigate={navigate} />}
      </Suspense>
      </WorkspaceBoundary>
    </main>
    <footer className="statusbar">
      <span><i /> 로컬 저장소 연결됨</span>
      <span className={failure ? 'text-danger' : ''}>{busy ? '작업을 처리하는 중…' : failure ? '작업을 완료할 수 없습니다.' :
        project ? '✓ 모든 변경 사항이 저장되었습니다' : 'SQLite · 내 컴퓨터'}</span>
      <span>Rust 엔진 준비됨</span>
    </footer>
    {notice && <div className={`toast toast-${notice.tone}`} role="status"><Check size={16} />{notice.message}
      <Button variant="quiet" className="icon-button" aria-label="알림 닫기" onClick={() => setNotice(undefined)}><X size={14} /></Button></div>}
    {failure && <Modal title="작업을 완료할 수 없습니다" description={failure.message} onClose={() => setFailure(undefined)}
      footer={<><Button onClick={() => setFailure(undefined)}><CircleAlert size={14} /> 닫기</Button>
        {failure.retry && <Button variant="primary" onClick={failure.retry}>다시 시도</Button>}</>} />}
    {modal === 'new' && <ProjectForm onClose={() => setModal(undefined)} onSubmit={details => run(async () => {
      await load(await api.create(details));
      notify('프로젝트를 만들었습니다.');
    })} />}
    {modal === 'edit' && project && <ProjectForm project={project} onClose={() => setModal(undefined)}
      onSubmit={details => run(async () => {
        update(await api.update(project.id, details));
        setModal(undefined);
        notify('프로젝트 정보를 저장했습니다.');
      })} />}
    {modal === 'settings' && <Modal title="설정" description="DELVO 로컬 저장소와 프로젝트 백업" onClose={() => setModal(undefined)}
      busy={busy} footer={<>
        <Button onClick={() => setModal(undefined)} disabled={busy}>닫기</Button>
        <Button disabled={busy} onClick={() => void run(async () => {
          const restored = await api.restore();
          if (restored) { await load(restored); notify('백업에서 프로젝트를 복원했습니다.'); }
        })}>백업 복원</Button>
        {project && <Button variant="primary" disabled={busy} onClick={() => void run(async () => {
          const path = await api.backup(project.id);
          if (path) setBackupPath(path);
        })}>프로젝트 백업</Button>}
      </>}>
      <dl className="settings-list"><dt>버전</dt><dd>0.1.0</dd>
        <dt>저장소 위치</dt><dd>{workspacePath || '불러오는 중…'}</dd>
        {opened && <><dt>프로젝트 폴더</dt><dd>{opened.path}</dd></>}
        {backupPath && <><dt>백업 완료</dt><dd role="status">{backupPath}</dd></>}
      </dl>
    </Modal>}
    {deleteTarget && <Confirm title="프로젝트를 삭제할까요?"
      description={`${deleteTarget.name}의 프로젝트 데이터와 복사한 에셋을 삭제합니다.\n가져오기 전의 원본 파일은 유지됩니다.`}
      action="프로젝트 삭제" onClose={() => setDeleteTarget(undefined)} onConfirm={() => run(async () => {
        await api.delete(deleteTarget.id);
        setEntries(current => current.filter(entry => entry.id !== deleteTarget.id));
        setDeleteTarget(undefined);
        notify(`${deleteTarget.name}을(를) 삭제했습니다.`);
      })} />}
  </div>;
}
