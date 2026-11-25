import { useEffect, useState } from 'react';
import { Code2, Download, FolderOpen, RefreshCw, Settings2 } from 'lucide-react';
import { api, sourceApi } from '../../api';
import { formatDate } from '../../model';
import type { ProjectActions } from '../../model';
import { Badge, Button, Field, Modal, PageHead } from '../../ui';
import { CodeExport } from '../CodeExport';
import type { CodeFile } from '../color/model';
import type { Finding, SourceReport } from './model';

const tabs = { findings: '토큰 비교', components: '컴포넌트', dependencies: '의존성 · 라우트', styles: '레이아웃 속성' } as const;
const findingLabels = { different: '값 불일치', unresolved: '값 비교 불가', missing: '코드 정의 없음', undefined: '정의 없는 참조' } as const;

export function DevBridge({ project, run, update, notify }: ProjectActions) {
  const [tab, setTab] = useState<keyof typeof tabs>('findings');
  const [scope, setScope] = useState(false);
  const [exclusions, setExclusions] = useState(project.source?.exclusions.join(', ') ?? '');
  const [reading, setReading] = useState<{ data?: SourceReport; error?: string }>();
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState<CodeFile>();
  const [finding, setFinding] = useState<Finding>();
  const { id, source } = project;
  useEffect(() => {
    if (!source) return;
    let active = true;
    sourceApi.report(id).then(data => { if (active) setReading({ data }); })
      .catch((error: unknown) => { if (active) setReading({ error: String(error) }); });
    return () => { active = false; };
  }, [id, source, project.colors]);
  const scan = (choose: boolean) => run(async () => {
    setScope(false);
    setRunning(true);
    try {
      const names = [...new Set(exclusions.split(',').map(name => name.trim()).filter(Boolean))];
      const saved = await sourceApi.scan(id, choose, names);
      if (!saved) return;
      update(saved);
      notify(saved.activities[0].message);
    } finally { setRunning(false); }
  });
  const report = reading?.data;
  return <div className="page">
    <PageHead title="개발 브리지" description="로컬 프로젝트에서 컴포넌트와 스타일을 읽고 디자인 토큰과 비교하세요."
      actions={<>
        {source && <Button disabled={running} onClick={() => void scan(false)}><RefreshCw size={14} /> 다시 분석</Button>}
        <Button variant="primary" disabled={running} onClick={() => void scan(true)}><FolderOpen size={15} /> {source ? '다른 폴더 선택' : '소스 폴더 연결'}</Button>
      </>} />
    {!source ? <section className="panel empty-state">
      <div className="empty-icon"><Code2 size={25} /></div><h2>분석할 소스 프로젝트를 선택하세요</h2>
      <p className="muted">React 컴포넌트와 CSS 변수, 스타일 속성, 정적 라우트를 폴더에서 찾습니다.</p>
      <div className="actions"><Button onClick={() => setScope(true)}><Settings2 size={14} /> 제외 폴더</Button>
        <Button variant="primary" disabled={running} onClick={() => void scan(true)}>소스 폴더 연결</Button></div>
    </section> : <>
      <div className="panel source-banner">
        <div className="min-w-0"><h2>연결된 소스 폴더</h2><p className="muted source-path">{source.folder}</p>
          <p className="muted text-xs">마지막 분석 {formatDate(source.scannedAt)}</p></div>
        <div className="actions">
          <Button onClick={() => setScope(true)}><Settings2 size={14} /> 제외 폴더</Button>
          <Button disabled={!report || running} onClick={() => void run(async () => setExporting(await sourceApi.export(id)))}>
            <Download size={14} /> 분석 내보내기
          </Button>
        </div>
      </div>
      {report && <>
        <div className="overview-metrics mb-5">{([
          ['분석한 파일', report.fileCount], ['React 컴포넌트', report.componentCount],
          ['CSS 변수', report.variableCount], ['검토 항목', report.findings.length],
        ] as const).map(([label, count]) => <div className="panel" key={label}><span className="muted">{label}</span><strong>{count}</strong></div>)}</div>
        <div className="actions source-badges">{report.stacks.map(stack => <Badge key={stack} tone="blue">{stack}</Badge>)}
          {!!report.partialCount && <Badge tone="warning">부분 파싱 {report.partialCount}개</Badge>}
          {!!report.skipped && <Badge tone="warning">건너뛴 항목 {report.skipped}개</Badge>}
          {report.truncated && <Badge tone="warning">분석 한도 도달</Badge>}</div>
        <nav className="engine-tabs" aria-label="개발 브리지 메뉴">
          {(Object.entries(tabs) as Array<[keyof typeof tabs, string]>).map(([key, label]) => <button type="button" key={key}
            className={tab === key ? 'engine-tab-active' : ''} aria-current={tab === key ? 'page' : undefined}
            onClick={() => setTab(key)}>{label}</button>)}
        </nav>
        {tab === 'findings' ? <Findings report={report} hasColors={!!project.colors.groups.length} review={setFinding} />
          : <SourceDetails key={tab} tab={tab} report={report} />}
      </>}
      {!report && <p className="muted p-4" role="status">{reading?.error || '코드 분석 결과를 계산하는 중…'}</p>}
    </>}
    {running && <Modal title="소스 폴더를 분석하고 있습니다" description="파일을 읽고 구문 트리에서 컴포넌트와 변수를 찾습니다." busy>
      <progress className="analysis-progress" aria-label="코드 분석 중" />
    </Modal>}
    {scope && <Modal title="분석에서 제외할 폴더" description="폴더 이름을 쉼표로 구분해 추가하세요. 숨김 폴더와 빌드 결과 폴더는 기본으로 제외됩니다."
      onClose={() => { setScope(false); setExclusions(source?.exclusions.join(', ') ?? ''); }}
      footer={<>
        <Button onClick={() => { setScope(false); setExclusions(source?.exclusions.join(', ') ?? ''); }}>취소</Button>
        <Button variant="primary" onClick={() => source ? void scan(false) : setScope(false)}>{source ? '다시 분석' : '확인'}</Button>
      </>}>
      <Field label="제외 폴더 이름"><textarea autoFocus value={exclusions} onChange={event => setExclusions(event.target.value)} placeholder="예: fixtures, legacy" /></Field>
    </Modal>}
    {finding && <Modal title="토큰 변경 제안" description={location(finding.path, finding.line) || '코드에 추가할 디자인 토큰을 확인하세요.'}
      onClose={() => setFinding(undefined)} width={620} footer={<>
        <Button onClick={() => setFinding(undefined)}>닫기</Button>
        <Button variant="primary" onClick={() => void run(async () => {
          await api.copy(`${finding.role}: ${finding.expected};`);
          notify('제안한 CSS 선언을 복사했습니다.');
          setFinding(undefined);
        })}>제안 코드 복사</Button>
      </>}>
      <div className="source-diff">
        <div><span>현재 코드</span><code>{finding.actual ? `${finding.role}: ${finding.actual};` : '정의 없음'}</code></div>
        <div><span>디자인 토큰</span><code>{finding.role}: {finding.expected};</code></div>
      </div>
      <h3 className="mt-5">영향을 받을 수 있는 컴포넌트</h3>
      <p className="muted mt-2">{finding.affected.join(' · ') || '직접 연결된 컴포넌트를 찾을 수 없습니다.'}</p>
    </Modal>}
    {exporting && <CodeExport title="디자인·코드 분석 내보내기" description="컴포넌트, 의존성과 토큰 비교 결과를 JSON으로 저장하세요."
      file={exporting} onClose={() => setExporting(undefined)} run={run} />}
  </div>;
}

function location(path: string | null, line: number | null) { return path ? `${path}${line !== null ? `:${line}` : ''}` : ''; }

function Findings({ report, hasColors, review }: { report: SourceReport; hasColors: boolean; review: (finding: Finding) => void }) {
  const [filter, setFilter] = useState('review');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(100);
  const visible = report.findings.filter(item => (filter === 'all' || (filter === 'review' ? item.kind !== 'missing' : filter === item.kind)) &&
    (item.role.toLowerCase().includes(query.toLowerCase()) || item.path?.toLowerCase().includes(query.toLowerCase())));
  return <section className="panel responsive-panel">
    <div className="section-line mb-4">
      <div><h2>디자인과 코드의 색상 토큰</h2><p className="muted mt-1">
        {hasColors ? '동일한 CSS 변수 이름과 테마를 비교합니다.' : '프로젝트에 팔레트를 추가하면 디자인 색상 토큰과 코드 값을 비교할 수 있습니다.'}
      </p></div>
      <div className="actions">
        <input type="search" aria-label="변수 이름 검색" placeholder="변수 이름 검색" value={query} onChange={event => { setQuery(event.target.value); setLimit(100); }} />
        <select aria-label="검토 항목 필터" value={filter} onChange={event => { setFilter(event.target.value); setLimit(100); }}>
          <option value="review">값 및 참조 검토</option><option value="all">전체 항목</option>
          {Object.entries(findingLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </div>
    </div>
    {visible.length ? <div className="table-scroll"><table className="data-table source-table"><thead><tr>
      <th>토큰</th><th>코드 값</th><th>디자인 값</th><th>검토 결과</th><th>제안</th>
    </tr></thead><tbody>{visible.slice(0, limit).map((finding, index) => <tr key={index}>
      <th scope="row"><code>{finding.role}</code><p className="muted">{[finding.mode === 'dark' ? '다크' : finding.mode === 'light' ? '라이트' : '', location(finding.path, finding.line)].filter(Boolean).join(' · ')}</p></th>
      <td><code>{finding.actual || '—'}</code></td><td><code>{finding.expected || '—'}</code></td>
      <td><Badge tone={finding.kind === 'different' ? 'warning' : 'neutral'}>{findingLabels[finding.kind]}</Badge></td>
      <td>{finding.expected ? <Button onClick={() => review(finding)}>변경 제안</Button> : <span className="muted">선언 위치 확인</span>}</td>
    </tr>)}</tbody></table></div> : <p className="muted my-6">이 조건에 해당하는 검토 항목이 없습니다.</p>}
    {visible.length > limit && <Button className="mt-4" onClick={() => setLimit(limit + 100)}>더 보기 · {limit} / {visible.length}</Button>}
  </section>;
}

function SourceDetails({ tab, report }: { tab: Exclude<keyof typeof tabs, 'findings'>; report: SourceReport }) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(100);
  const matches = (...inputs: string[]) => inputs.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const rows = tab === 'components' ? report.files.flatMap(file => file.components.filter(component => matches(file.path, component.name)).map(component => ({
    first: component.name,
    second: location(file.path, component.line),
    third: [component.uses.length ? `사용 ${component.uses.join(', ')}` : '', component.props.length ? `속성 ${component.props.join(', ')}` : '',
      component.classes.length ? `클래스 ${component.classes.join(', ')}` : ''].filter(Boolean).join(' · ') || '—',
  }))) : tab === 'dependencies' ? [
    ...report.files.flatMap(file => file.routes.filter(route => matches(file.path, route.path)).map(route => ({
      first: '라우트', second: location(file.path, route.line), third: route.path,
    }))),
    ...report.dependencies.filter(item => matches(item.from, item.to)).map(item => ({ first: '파일 참조', second: item.from, third: item.to })),
  ] : report.files.flatMap(file => file.styles.filter(style => matches(file.path, style.selector, style.property, style.value)).map(style => ({
    first: `${style.property}: ${style.value}`,
    second: location(file.path, style.line),
    third: [style.selector, style.media].filter(Boolean).join(' · ') || '—',
  })));
  return <section className="panel responsive-panel">
    <div className="section-line mb-4"><h2>{tabs[tab]}</h2>
      <input type="search" aria-label="결과 검색" placeholder="파일 또는 이름 검색" value={query}
        onChange={event => { setQuery(event.target.value); setLimit(100); }} />
    </div>
    {rows.length ? <div className="table-scroll"><table className="data-table source-table">
      <thead><tr><th>이름</th><th>파일 위치</th><th>세부 정보</th></tr></thead>
      <tbody>{rows.slice(0, limit).map((row, index) => <tr key={index}><th scope="row">{row.first}</th><td><code>{row.second}</code></td><td>{row.third}</td></tr>)}</tbody>
    </table></div> : <p className="muted my-6">이 조건에 해당하는 항목이 없습니다.</p>}
    {rows.length > limit && <Button className="mt-4" onClick={() => setLimit(limit + 100)}>더 보기 · {limit} / {rows.length}</Button>}
  </section>;
}
