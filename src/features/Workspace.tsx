import { tokenCount } from './color/model';
import { colorApi } from '../api';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, FolderOpen, MoreHorizontal, Plus, Search, SquareStack } from 'lucide-react';
import { Badge, Button, Field, Modal, PageHead } from '../ui';
import { formatDate, platforms } from '../model';
import type { Project, ProjectDetails, ProjectEntry, View } from '../model';

export function ProjectForm({ project, onClose, onSubmit }: {
  project?: Project; onClose: () => void; onSubmit: (details: ProjectDetails) => Promise<void>;
}) {
  const [details, setDetails] = useState<ProjectDetails>(() => project ?? {
    name: '', description: '', platform: 'web', sample: false,
  });
  const [busy, setBusy] = useState(false);
  return <Modal title={project ? '프로젝트 설정' : '새 프로젝트'}
    description={project ? '프로젝트의 기본 정보를 관리하세요.' : '분석할 제품의 작업 공간을 만드세요.'}
    onClose={onClose} busy={busy} footer={<>
      <Button onClick={onClose} disabled={busy}>취소</Button>
      <Button variant="primary" form="project-form" type="submit" disabled={!details.name.trim() || busy}>
        {busy ? '저장 중…' : project ? '변경 사항 저장' : '프로젝트 만들기'}
      </Button>
    </>}>
    <form id="project-form" className="grid gap-5" onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      try {
        await onSubmit(details);
      } finally {
        setBusy(false);
      }
    }}>
      <Field label="프로젝트 이름"><input autoFocus required maxLength={80} value={details.name}
        placeholder="예: FinFlow" onChange={e => setDetails({ ...details, name: e.target.value })} /></Field>
      <Field label="설명"><textarea maxLength={500} value={details.description} placeholder="어떤 제품을 분석하나요?"
        onChange={e => setDetails({ ...details, description: e.target.value })} /></Field>
      <fieldset><legend className="mb-2 font-semibold">플랫폼</legend><div className="grid grid-cols-4 gap-2">
        {Object.entries(platforms).map(([key, label]) => <Button key={key} aria-pressed={details.platform === key}
          className={details.platform === key ? 'option-active' : ''} onClick={() => setDetails({ ...details, platform: key as ProjectDetails['platform'] })}>{label}</Button>)}
      </div></fieldset>
      {!project && <label className="flex items-center gap-2 muted">
        <input type="checkbox" checked={details.sample} onChange={e => setDetails({ ...details, sample: e.target.checked })} />
        샘플 데이터로 시작
      </label>}
    </form>
  </Modal>;
}

export function ProjectThumbnail({ name, color = '#4e6fff', detail }: { name: string; color?: string; detail?: string }) {
  return <div className="project-thumbnail" style={{ background: `color-mix(in srgb, ${color} 9%, #f8f9fb)` }}>
    <div className="mini-product">
      <strong>{name}</strong>
      <div style={{ background: color }}>{detail || '프로젝트 미리보기'}</div>
      <span /><span /><span />
    </div>
  </div>;
}

export function ProjectList({ projects, recent, loading, onNew, onFolder, onOpen, onDelete }: {
  projects: ProjectEntry[]; recent: boolean; loading: boolean; onNew: () => void; onFolder: () => void;
  onOpen: (id: string) => void; onDelete: (project: ProjectEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const search = useRef<HTMLInputElement>(null);
  const filtered = projects.filter(project => project.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  if (sort === 'name' && !recent) filtered.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const displayed = recent ? filtered.slice(0, 12) : filtered;
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  return <div className="page">
    <PageHead title={recent ? '최근 프로젝트' : '프로젝트'} description="내 컴퓨터에 저장된 작업을 이어가세요."
      actions={<><Button onClick={onFolder}><FolderOpen size={15} /> 폴더에서 열기</Button>
        <Button variant="primary" onClick={onNew}><Plus size={15} /> 새 프로젝트</Button></>} />
    <div className="search-field"><Search size={15} />
      <input ref={search} type="search" aria-label="프로젝트 검색" placeholder="프로젝트 이름으로 검색" value={query} onChange={e => setQuery(e.target.value)} />
      <kbd>{navigator.userAgent.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
    </div>
    {loading ? <div className="empty-state" role="status">프로젝트를 불러오는 중…</div> :
      displayed.length === 0 ? <div className="empty-state">
        <div className="empty-icon"><SquareStack size={24} /></div>
        <h2>{query ? '검색 결과가 없습니다' : '아직 프로젝트가 없습니다'}</h2>
        <p className="muted">{query ? '다른 프로젝트 이름으로 검색해 보세요.' : '새 프로젝트를 만들거나 기존 프로젝트 폴더를 열어보세요.'}</p>
        {!query && <div className="actions mt-2"><Button variant="primary" onClick={onNew}>프로젝트 만들기</Button>
          <Button onClick={onFolder}>프로젝트 열기</Button></div>}
      </div> :
      <section className="mt-8" aria-label="프로젝트 목록">
        <div className="section-line mb-4"><h2>최근 프로젝트</h2>
          {!recent && <label className="relative muted flex items-center gap-1">
            <select className="bare-select" aria-label="프로젝트 정렬" value={sort}
              onChange={e => setSort(e.target.value as typeof sort)}>
              <option value="recent">최근 연 순</option><option value="name">이름 순</option>
            </select><ChevronDown size={12} className="pointer-events-none absolute right-1" />
          </label>}
        </div>
        <div className="project-grid">{displayed.map((project, index) => <article key={project.id} className="panel project-card">
          <button className="project-open" type="button" disabled={!project.available} onClick={() => onOpen(project.id)}>
            <ProjectThumbnail name={project.name} color={['#4e6fff', '#397553', '#7558a6'][index % 3]}
              detail={project.sample ? '디자인 시스템과 화면 흐름' : undefined} />
            <div className="project-card-body">
              <h3>{project.name}</h3><p className="muted line-clamp-2">{project.description || '설명 없음'}</p>
              <Badge>{platforms[project.platform]}</Badge>
              <div className="project-meta">
                <span>{project.available ? (`화면 ${project.screenCount}개 · 색상 토큰 ${project.tokenCount}개`) : '프로젝트 파일을 찾을 수 없음'}</span>
                <span>{formatDate(project.openedAt)}에 열었음</span>
              </div>
            </div>
          </button>
          <details className="card-menu"><summary aria-label={`${project.name} 메뉴`}><MoreHorizontal size={19} /></summary>
            <div><button type="button" onClick={e => {
              e.currentTarget.closest('details')?.removeAttribute('open');
              onDelete(project);
            }}>프로젝트 삭제</button></div>
          </details>
        </article>)}</div>
        <p className="muted mt-9">프로젝트 데이터는 내 컴퓨터에 저장됩니다.</p>
      </section>}
  </div>;
}

export function Overview({ project, onSettings, navigate, assetCount }: {
  project: Project; onSettings: () => void; navigate: (view: View, importScreens?: boolean) => void; assetCount: number;
}) {
  const [contrast, setContrast] = useState(0);
  useEffect(() => {
    let active = true;
    colorApi.issues(project.id).then(value => { if (active) setContrast(value); }).catch(() => {});
    return () => { active = false; };
  }, [project.id, project.updatedAt]);
  const { screens, edges, report } = project.flow;
  const tokens = tokenCount(project.colors);
  const blank = !tokens && !screens.length;
  const flowIssues = (report?.unreachable.length ?? 0) + (report?.deadEnds.length ?? 0);
  const problems = contrast + flowIssues;
  return <div className="page">
    <PageHead title="프로젝트 개요" description="디자인 시스템과 사용자 흐름을 한눈에 확인하세요."
      actions={<Button onClick={onSettings}>프로젝트 설정</Button>} />
    {blank ? <div className="overview-start"><h2>첫 분석을 준비해 보세요</h2>
      <p className="muted mt-2">색상 토큰과 화면을 추가하면 분석 결과가 여기에 표시됩니다.</p></div> : <>
      <section className="panel overview-banner">
        <div><h2 className="text-xl">{project.name}</h2><p className="muted mt-1">{project.description || '설명 없음'}</p></div>
        <Badge>{platforms[project.platform]}</Badge><p className="muted">마지막 수정 {formatDate(project.updatedAt)}</p>
      </section>
      <div className="overview-metrics">{([
        ['전체 화면', screens.length], ['색상 토큰', tokens], ['화면 연결', edges.length], ['발견된 문제', problems],
      ] as const).map(([label, value]) => <div className="panel" key={label}><span className="muted">{label}</span>
        <strong className={label === '발견된 문제' && value ? 'metric-alert' : ''}>{value}</strong></div>)}</div>
    </>}
    <section className="overview-cards mt-8">
      {!blank && <h2>핵심 작업 공간</h2>}
      <div className="engine-grid">
        <article className="panel engine-card">
          <h3>컬러 엔진</h3>
          <p className="muted">{tokens ? '일관된 색상 시스템을 만들고 검증하세요.' : '색상 토큰이 없습니다. 브랜드 색상부터 시작하세요.'}</p>
          {!!tokens && <p>색상 토큰 {tokens}개 · 팔레트 생성 완료</p>}
          <div className="section-line mt-2">
            {!!contrast && <Badge tone="warning">대비 문제 {contrast}개</Badge>}
            <Button className={tokens ? 'ml-auto' : ''} variant="primary" onClick={() => navigate('palette')}>{tokens ? '컬러 엔진 열기' : '브랜드 색상 추가'} <ArrowRight size={14} /></Button>
          </div>
        </article>
        <article className="panel engine-card">
          <h3>플로우 엔진</h3>
          <p className="muted">{screens.length ? '화면 관계를 분석하고 사용자 흐름을 개선하세요.' : '등록된 화면이 없습니다. 화면 이미지를 가져오세요.'}</p>
          {screens.length > 0 && <p>등록 화면 {screens.length}개 · 연결 {edges.length}개</p>}
          <div className="section-line mt-2">
            {flowIssues > 0 && <Badge tone="warning">검토할 문제 {flowIssues}개</Badge>}
            <Button className={screens.length ? 'ml-auto' : ''} variant={blank ? 'primary' : 'default'}
              onClick={() => navigate('flow', !screens.length)}>{screens.length ? '플로우 엔진 열기' : '화면 가져오기'} <ArrowRight size={14} /></Button>
          </div>
        </article>
      </div>
    </section>
    {blank && <section className="mt-9"><h2>분석 결과 없음</h2>
      <p className="muted mt-2">색상 또는 플로우 분석을 실행하면 문제와 개선 지표를 확인할 수 있습니다.</p></section>}
    <section className="panel workspace-secondary">
      <div><h3>반응형 레이아웃</h3><p className="muted">{project.layout.optimized ? '제약 기반 규칙 사용 중' : '기기별 규칙과 레이아웃 지표 확인'}</p></div>
      <Button onClick={() => navigate('layout')}>레이아웃 엔진 <ArrowRight size={13} /></Button>
      <div><h3>디자인·코드 비교</h3><p className="muted">{project.source ? `소스 파일 ${project.source.fileCount}개 분석됨` : '로컬 소스에서 토큰과 컴포넌트 분석'}</p></div>
      <Button onClick={() => navigate('source')}>개발 브리지 <ArrowRight size={13} /></Button>
    </section>
    <div className="overview-bottom">
      <section><h2>최근 활동</h2>
        <ul className="activities mt-3">{project.activities.slice(0, 6).map((activity, index) =>
          <li key={`${activity.time}-${index}`}><span>{activity.message}</span><time>{formatDate(activity.time)}</time></li>)}</ul>
      </section>
      <section className="panel overview-issues"><h3>검토가 필요한 문제</h3>
        {problems === 0 && <p className="muted mt-2">{blank || !report ? '저장된 문제가 없습니다.' : '검토할 문제가 없습니다.'}</p>}
        {contrast > 0 && <Button variant="quiet" onClick={() => navigate('theme')}>색상 대비 {contrast}개 <ArrowRight size={13} /></Button>}
        {!!report?.unreachable.length && <Button variant="quiet" onClick={() => navigate('flow')}>도달할 수 없는 화면 {report.unreachable.length}개 <ArrowRight size={13} /></Button>}
        {!!report?.deadEnds.length && <Button variant="quiet" onClick={() => navigate('flow')}>막다른 화면 {report.deadEnds.length}개 <ArrowRight size={13} /></Button>}
        <Button variant="quiet" onClick={() => navigate('files')}>프로젝트 파일 {assetCount}개 <ArrowRight size={13} /></Button>
      </section>
    </div>
  </div>;
}
