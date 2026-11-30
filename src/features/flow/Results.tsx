import { useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import type { Asset } from '../../model';
import { Badge, Button } from '../../ui';
import { canvasNodes, GraphCanvas } from './Canvas';
import { shortestPath } from './model';
import type { Flow, FlowLayout, Metrics } from './model';

export function Results({ flow, select, setPath, expanded, setExpanded }: {
  flow: Flow; select: (id: string) => void; setPath: (connections: string[]) => void;
  expanded: boolean; setExpanded: (value: boolean) => void;
}) {
  const [destination, setDestination] = useState('');
  const [weighted, setWeighted] = useState(false);
  const report = flow.report!;
  const name = (id: string) => flow.screens.find(screen => screen.id === id)?.name ?? '화면';
  const target = flow.screens.find(screen => screen.id === destination)?.id ??
    report.routes.filter(route => route.steps !== null).sort((a, b) => (b.steps ?? 0) - (a.steps ?? 0))[0]?.screen ?? '';
  const route = report.routes.find(route => route.screen === target);
  const path = shortestPath(report, flow.edges, target, weighted);
  return <section className="flow-results" aria-label="플로우 분석 결과">
    <div className="section-line results-title">
      <div className="actions"><h2>분석 결과</h2><Badge tone="success">분석 완료</Badge></div>
      <Button variant="quiet" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        BFS · DFS · Dijkstra · SCC · {report.elapsedMs.toFixed(1)}ms {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
      </Button>
    </div>
    {expanded && <div className="results-scroll">
      <div className="flow-counters">
        {([['전체 화면', flow.screens.length], ['전체 연결', flow.edges.length], ['도달 불가', flow.start ? report.unreachable.length : '—'],
          ['막다른 화면', report.deadEnds.length], ['연결선 교차', report.metrics.crossings], ['순환 그룹', report.cycles.length]] as const).map(([label, count]) =>
          <div key={label}><span>{label}</span><strong className={count && (label === '도달 불가' || label === '막다른 화면') && count !== '—' ? 'metric-alert' : ''}>{count}</strong></div>)}
      </div>
      <div className="result-details">
        <section><h3>도달성 검사 · BFS / DFS</h3>
          {!flow.start && <p className="flow-warning mt-2">시작 화면을 지정하면 도달성을 검사할 수 있습니다.</p>}
          {flow.start && (report.unreachable.length ? <div className="grid gap-2 mt-2">
            {report.unreachable.map(id => <button type="button" key={id} className="issue-button" onClick={() => select(id)}>
              <b>{name(id)}</b><span>시작 화면에서 이어지는 경로가 없습니다.</span><ArrowRight size={14} /></button>)}
          </div> : <p className="muted mt-2">시작 화면에서 모든 화면에 도달할 수 있습니다.</p>)}
          {report.deadEnds.length > 0 && <p className="muted mt-2">막다른 화면 · {report.deadEnds.map(id =>
            <button className="text-accent underline mr-2" key={id} type="button" onClick={() => select(id)}>{name(id)}</button>)}</p>}
          {report.cycles.map(group => <p className="muted mt-2" key={group.join()}>
            순환 그룹 · {group.map(id => <button className="text-accent underline mr-2" key={id} type="button" onClick={() => select(id)}>{name(id)}</button>)}
          </p>)}
        </section>
        <section><h3>최단 경로 · {weighted ? 'Dijkstra' : 'BFS'}</h3>
          <div className="actions mt-2">
            <select aria-label="도착 화면" disabled={!flow.start} value={target} onChange={event => {
              const next = event.target.value;
              setDestination(next); setPath(shortestPath(report, flow.edges, next, weighted).connections);
            }}>
              {!target && <option value="">도착 화면</option>}
              {flow.screens.map(screen => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
            </select>
            <select aria-label="경로 기준" value={weighted ? 'cost' : 'steps'} onChange={event => {
              const next = event.target.value === 'cost';
              setWeighted(next); setPath(shortestPath(report, flow.edges, target, next).connections);
            }}><option value="steps">최소 전환</option><option value="cost">최소 비용</option></select>
          </div>
          <button type="button" className="route-button" disabled={!path.screens.length}
            onClick={() => setPath(path.connections)}>{path.screens.length ? path.screens.map(name).join(' → ') : '선택한 화면까지 이어지는 경로가 없습니다.'}</button>
          {route && path.screens.length > 0 && <Badge tone="blue">{weighted ? `비용 ${route.cost}` : `${route.steps}회 전환`}</Badge>}
        </section>
      </div>
      <details className="mt-3"><summary className="font-semibold">화면별 연결과 경로 지표</summary>
        <div className="table-scroll"><table className="data-table mt-2"><thead><tr><th>화면</th><th>유입</th><th>유출</th>
          <th>도달 가능</th><th>최소 전환</th><th>최소 비용</th></tr></thead><tbody>{report.routes.map(route =>
            <tr key={route.screen}><th scope="row"><button type="button" className="text-accent underline" onClick={() => select(route.screen)}>{name(route.screen)}</button></th>
              <td>{route.incoming}</td><td>{route.outgoing}</td><td>{route.reaches}</td><td>{route.steps ?? '—'}</td><td>{route.cost ?? '—'}</td></tr>)}</tbody></table></div>
      </details>
    </div>}
  </section>;
}

const metricLabels: Record<keyof Metrics, string> = { crossings: '연결선 교차', overlaps: '노드 겹침', edgeNodeHits: '연결선과 노드 겹침', area: '그래프 면적', length: '연결선 전체 길이', layerSpread: '레이어별 노드 수 편차' };
function metricValue(key: keyof Metrics, value: number) {
  if (key === 'area') return `${Math.round(value).toLocaleString('ko-KR')} px²`;
  if (key === 'length') return `${Math.round(value).toLocaleString('ko-KR')} px`;
  return `${value}${key === 'crossings' ? '회' : '개'}`;
}

export function LayoutPreview({ flow, preview, assets, projectId, onClose, onApply }: {
  flow: Flow; preview: FlowLayout; assets: Asset[]; projectId: string; onClose: () => void; onApply: () => void;
}) {
  return <section className="page layout-preview">
    <div className="section-line mb-5"><p className="muted">왼쪽에서 오른쪽으로 화면을 배치한 결과를 검토하세요.</p><Badge tone="blue">검토 후 적용</Badge></div>
    <div className="layout-graphs">
      {([{ label: '정렬 전', graph: flow }, { label: '정렬 후', graph: { ...flow, screens: preview.screens } }]).map(({ label, graph }) =>
        <article key={label} className="panel layout-graph"><div className="section-line px-2 pb-3"><h2>{label}</h2>
          <Badge tone={label === '정렬 전' ? 'neutral' : 'blue'}>{label === '정렬 전' ? '현재 배치' : '계층형 · 좌 → 우'}</Badge></div>
          <div className="layout-graph-canvas">
            <ReactFlowProvider><GraphCanvas compact flow={graph} nodes={canvasNodes(graph, assets, projectId, flow.report, true)} /></ReactFlowProvider>
          </div>
        </article>)}
    </div>
    <div className="panel mt-5"><table className="data-table">
      <thead><tr><th>지표</th><th>정렬 전</th><th>정렬 후</th><th>변화</th></tr></thead>
      <tbody>{(Object.keys(metricLabels) as Array<keyof Metrics>).map(metric => {
        const before = preview.before[metric], after = preview.after[metric], delta = after - before;
        const difference = metric === 'length' || metric === 'area' ?
          (before > 0 ? `${(Math.abs(delta) / before * 100).toFixed(1)}%` : metricValue(metric, Math.abs(delta))) : metricValue(metric, Math.abs(delta));
        return <tr key={metric}><th scope="row">{metricLabels[metric]}</th><td>{metricValue(metric, before)}</td>
          <td><b>{metricValue(metric, after)}</b></td><td><Badge tone={delta < -0.05 ? 'success' : delta > 0.05 ? 'warning' : 'neutral'}>
            {Math.abs(delta) < .05 ? '변화 없음' : `${difference} ${delta < 0 ? '감소' : '증가'}`}</Badge></td></tr>;
      })}</tbody>
    </table></div>
    <p className="muted my-5">연결 관계, 시작 화면, 고정한 위치를 유지한 상태에서 배치합니다.</p>
    <div className="actions justify-end"><Button onClick={onClose}>취소</Button><Button variant="primary" onClick={onApply}>레이아웃 적용</Button></div>
  </section>;
}
