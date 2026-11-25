import { useEffect, useState } from 'react';
import { flowApi } from '../../api';
import type { Asset } from '../../model';
import { AssetImage, Button, Field } from '../../ui';
import { edgeKinds, screenKinds } from './model';
import type { Edge, Flow, Screen } from './model';

export function ScreenInspector({ flow, initial, assets, projectId, save, setStart, remove }: {
  flow: Flow; initial: Screen; assets: Asset[]; projectId: string; save: (screen: Screen) => void;
  setStart: () => void; remove: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [reaching, setReaching] = useState(false);
  const [reachable, setReachable] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const { id } = initial;
  const revision = flow.revision;
  useEffect(() => {
    if (!reaching) return;
    let active = true;
    flowApi.reach(projectId, id).then(ids => {
      if (active) { setReachable(ids); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, reaching, projectId, revision]);
  const name = (id: string) => flow.screens.find(screen => screen.id === id)?.name ?? '화면';
  const incoming = flow.edges.filter(edge => edge.target === id);
  const outgoing = flow.edges.filter(edge => edge.source === id);
  const changed = JSON.stringify(initial) !== JSON.stringify(draft);
  return <>
    <div className="inspector-heading"><h2>화면 속성</h2><p className="muted">선택한 화면을 수정하세요.</p></div>
    <div className="inspector-body">
      <AssetImage asset={assets.find(asset => asset.id === initial.assetId)} projectId={projectId} className="inspector-image" />
      <form className="grid gap-4 mt-4" onSubmit={event => { event.preventDefault(); if (changed) save(draft); }}>
        <Field label="화면 이름"><input required maxLength={100} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Field>
        <Field label="화면 유형"><select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as Screen['kind'] })}>
          {Object.entries(screenKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select></Field>
        <Field label="그룹"><input maxLength={32} value={draft.group} placeholder="예: 인증" onChange={event => setDraft({ ...draft, group: event.target.value })} /></Field>
        <Field label="화면 이미지"><select value={draft.assetId ?? ''} onChange={event => setDraft({ ...draft, assetId: event.target.value || null })}>
          <option value="">이미지 연결 없음</option>
          {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
        </select></Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.pinned}
          onChange={event => setDraft({ ...draft, pinned: event.target.checked })} /> 위치 고정</label>
        {changed && <Button type="submit" variant="primary" disabled={!draft.name.trim()}>화면 속성 저장</Button>}
      </form>
      <label className="start-switch"><span>시작 화면으로 지정</span>
        <input type="checkbox" role="switch" checked={flow.start === id} onChange={setStart} /></label>
      <dl className="inspector-connections">
        <dt>들어오는 연결</dt><dd>{incoming.map(edge => name(edge.source)).join(' · ') || '없음'}</dd>
        <dt>나가는 연결</dt><dd>{outgoing.map(edge => name(edge.target)).join(' · ') || (initial.kind === 'end' ? '없음 · 종료 화면' : '없음')}</dd>
      </dl>
      {flow.report?.unreachable.includes(id) && <p className="flow-warning">시작 화면에서 이 화면에 도달할 수 없습니다.</p>}
      <details className="mt-4" onToggle={event => setReaching(event.currentTarget.open)}>
        <summary className="font-semibold">이 화면에서 도달 가능한 화면</summary>
        <p className="muted mt-2">{failed ? '도달 가능한 화면을 확인할 수 없습니다.' : reachable.map(name).join(' · ') || '연결된 화면 없음'}</p>
      </details>
      <button type="button" className="danger-link" onClick={remove}>화면 삭제</button>
    </div>
  </>;
}

export function EdgeInspector({ initial, screens, save, remove }: {
  initial: Edge; screens: Screen[]; save: (edge: Edge) => void; remove: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const changed = JSON.stringify(initial) !== JSON.stringify(draft);
  return <>
    <div className="inspector-heading"><h2>연결 속성</h2><p className="muted">선택한 연결을 수정하세요.</p></div>
    <div className="inspector-body">
      <form className="grid gap-5" onSubmit={event => { event.preventDefault(); if (changed) save(draft); }}>
        {(['source', 'target'] as const).map(side => <Field key={side} label={side === 'source' ? '출발 화면' : '도착 화면'}>
          <select value={draft[side]} onChange={event => setDraft({ ...draft, [side]: event.target.value })}>
            {screens.map(screen => <option key={screen.id} value={screen.id}>{screen.name}</option>)}</select>
        </Field>)}
        <Field label="동작 이름"><input maxLength={80} value={draft.action} onChange={event => setDraft({ ...draft, action: event.target.value })} /></Field>
        <Field label="조건"><input maxLength={160} value={draft.condition} placeholder="항상" onChange={event => setDraft({ ...draft, condition: event.target.value })} /></Field>
        <Field label="이동 유형"><select value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as Edge['kind'] })}>
          {Object.entries(edgeKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select></Field>
        <Field label="이동 비용 (1–100)"><input type="number" min={1} max={100} required value={draft.cost || ''}
          onChange={event => setDraft({ ...draft, cost: Number(event.target.value) })} /></Field>
        <Button type="submit" variant="primary" disabled={!changed}>연결 편집 완료</Button>
      </form>
      <button type="button" className="danger-link" onClick={remove}>연결 삭제</button>
    </div>
  </>;
}

export function CanvasInfo({ flow }: { flow: Flow }) {
  return <>
    <div className="inspector-heading"><h2>캔버스 정보</h2></div>
    <div className="inspector-body">
      <dl className="canvas-counts"><dt>전체 화면</dt><dd>{flow.screens.length}개</dd><dt>전체 연결</dt><dd>{flow.edges.length}개</dd>
        <dt>시작 화면</dt><dd>{flow.screens.find(screen => screen.id === flow.start)?.name ?? '미지정'}</dd></dl>
      <p className="muted mt-7">화면이나 연결을 선택하면 속성을 확인할 수 있습니다.</p>
      {!flow.report && flow.screens.length > 0 && <p className="flow-warning mt-4">현재 구조의 분석 결과를 보려면 분석을 실행하세요.</p>}
      <h3 className="mt-9">단축키</h3>
      <dl className="canvas-counts muted mt-4"><dt>선택</dt><dd>V</dd><dt>연결</dt><dd>C</dd>
        <dt>실행 취소</dt><dd>{navigator.userAgent.includes('Mac') ? '⌘ Z' : 'Ctrl Z'}</dd>
        <dt>다시 실행</dt><dd>{navigator.userAgent.includes('Mac') ? '⇧ ⌘ Z' : 'Ctrl Shift Z'}</dd></dl>
    </div>
  </>;
}
