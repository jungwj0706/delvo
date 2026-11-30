import { useEffect, useMemo, useState } from 'react';
import { applyNodeChanges, MiniMap, ReactFlowProvider, useReactFlow, useViewport } from '@xyflow/react';
import type { Connection, NodeChange } from '@xyflow/react';
import { Activity, ArrowUpRight, Download, FolderOpen, ImagePlus, Minus, MousePointer2, Plus, Redo2, Scan, Search, Undo2 } from 'lucide-react';
import { api, flowApi } from '../../api';
import type { ImportBatch, ProjectActions } from '../../model';
import { AssetImage, Badge, Button, Confirm, Modal } from '../../ui';
import { CodeExport } from '../CodeExport';
import { ImageImport } from '../Files';
import type { CodeFile } from '../color/model';
import { canvasNodes, GraphCanvas } from './Canvas';
import type { CanvasNode } from './Canvas';
import { CanvasInfo, EdgeInspector, ScreenInspector } from './Inspector';
import { screenKinds } from './model';
import type { Edge, FlowEdit, FlowLayout } from './model';
import { LayoutPreview, Results } from './Results';
import '@xyflow/react/dist/style.css';

type Props = ProjectActions & { initialScreen?: string; importOnOpen: boolean; busy: boolean };
type Selection = { type: 'screen' | 'edge'; id: string };
type History = { undo: FlowEdit[]; redo: FlowEdit[]; revision: number };

export function FlowEngine(props: Props) {
  return <ReactFlowProvider><FlowEditor {...props} /></ReactFlowProvider>;
}

function FlowEditor({ project, assets, update, updateAssets, run, notify, initialScreen, importOnOpen, busy }: Props) {
  const flow = project.flow;
  const { id } = project;
  const [selected, setSelected] = useState<Selection | undefined>(() => {
    const screen = initialScreen ?? (project.sample ? flow.screens.find(screen => screen.kind === 'main')?.id : undefined);
    return screen ? { type: 'screen', id: screen } : undefined;
  });
  const [draft, setDraft] = useState<{ revision: number; nodes: CanvasNode[] }>();
  const [tool, setTool] = useState<'select' | 'connect'>('select');
  const [origin, setOrigin] = useState<string>();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [hiddenGroups, setHiddenGroups] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [batch, setBatch] = useState<ImportBatch>();
  const [preview, setPreview] = useState<FlowLayout>();
  const [deleting, setDeleting] = useState<Selection>();
  const [exporting, setExporting] = useState<CodeFile>();
  const [history, setHistory] = useState<History>({ undo: [], redo: [], revision: flow.revision });
  const rf = useReactFlow<CanvasNode>();
  const { zoom } = useViewport();
  const canUndo = history.revision === flow.revision && history.undo.length > 0;
  const canRedo = history.revision === flow.revision && history.redo.length > 0;
  const visibleGroups = Array.from(new Set(flow.screens.map(screen => screen.group).filter(Boolean)));
  const selectedScreen = selected?.type === 'screen' ? flow.screens.find(screen => screen.id === selected.id) : undefined;
  const selectedEdge = selected?.type === 'edge' ? flow.edges.find(edge => edge.id === selected.id) : undefined;
  const baseNodes = useMemo(() => canvasNodes(flow, assets, id, flow.report), [flow, assets, id]);
  const visibleFlow = useMemo(() => {
    const hidden = new Set(baseNodes.filter(node => hiddenGroups.includes(node.data.screen.group)).map(node => node.id));
    return { ...flow, edges: flow.edges.filter(edge => !hidden.has(edge.source) && !hidden.has(edge.target)) };
  }, [flow, baseNodes, hiddenGroups]);
  const nodes = useMemo(() => {
    const current = new Map(draft?.revision === flow.revision ? draft.nodes.map(node => [node.id, node]) : []);
    return baseNodes.map(node => {
      const pending = current.get(node.id);
      return {
        ...node, position: pending?.position ?? node.position, measured: pending?.measured, dragging: pending?.dragging,
        hidden: hiddenGroups.includes(node.data.screen.group),
        selected: selectedScreen?.id === node.id || (selected?.type === 'screen' && pending?.selected),
      };
    });
  }, [draft, flow.revision, baseNodes, hiddenGroups, selected, selectedScreen?.id]);

  const choose = (folder: boolean) => run(async () => {
    const result = await api.chooseImages(folder);
    if (result) setBatch(result);
  });
  useEffect(() => {
    if (importOnOpen) void choose(false);
  }, [importOnOpen]);

  const snapshot = (): FlowEdit => ({ screens: flow.screens, edges: flow.edges, start: flow.start });
  const save = (edit: FlowEdit, message: string, options: {
    expected?: number; after?: () => void; history?: 'undo' | 'redo';
  } = {}) => run(async () => {
    const expected = options.expected ?? flow.revision;
    const saved = await flowApi.edit(id, expected, edit, message).catch((error: unknown) => {
      setDraft(undefined);
      throw error;
    });
    update(saved);
    setDraft(undefined);
    setHighlight([]);
    setHistory(previous => {
      const revision = saved.flow.revision;
      if (options.history === 'undo') {
        return { undo: previous.undo.slice(0, -1), redo: [...previous.redo, snapshot()], revision };
      }
      if (options.history === 'redo') {
        return { undo: [...previous.undo, snapshot()], redo: previous.redo.slice(0, -1), revision };
      }
      const undo = previous.revision === expected ? previous.undo.slice(-39) : [];
      return { undo: [...undo, snapshot()], redo: [], revision };
    });
    options.after?.();
  }, true);
  function undo() {
    if (canUndo) void save(history.undo.at(-1)!, '플로우 편집을 실행 취소했습니다.', { history: 'undo' });
  }
  function redo() {
    if (canRedo) void save(history.redo.at(-1)!, '플로우 편집을 다시 실행했습니다.', { history: 'redo' });
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]') || (event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]')) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'z') {
        event.preventDefault(); if (event.shiftKey) redo(); else undo();
      } else if (!event.metaKey && !event.ctrlKey && !event.altKey) {
        if (key === 'v') { setTool('select'); setOrigin(undefined); }
        if (key === 'c') { setTool('connect'); setOrigin(undefined); }
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

  function focusScreen(screenId: string) {
    const node = baseNodes.find(node => node.id === screenId);
    if (!node) return;
    setHiddenGroups(groups => groups.filter(group => group !== node.data.screen.group));
    setSelected({ type: 'screen', id: screenId });
    void rf.setCenter(node.position.x + 78, node.position.y + 71, { zoom: Math.max(.65, zoom), duration: 260 });
  }
  function addEdge(connection: Connection) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const value = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const uuid = [value.slice(0, 8), value.slice(8, 12), value.slice(12, 16), value.slice(16, 20), value.slice(20)].join('-');
    const edge: Edge = { id: uuid, source: connection.source, target: connection.target,
      action: '', condition: '', kind: 'navigate', cost: 1 };
    void save({ ...snapshot(), edges: [...flow.edges, edge] }, '화면 연결을 추가했습니다.', { after: () => {
      setSelected({ type: 'edge', id: edge.id });
      setOrigin(undefined);
      setTool('select');
    } });
  }
  function chooseEndpoint(screen: string) {
    if (!origin) {
      setOrigin(screen);
      setSelected({ type: 'screen', id: screen });
    } else {
      addEdge({ source: origin, target: screen, sourceHandle: null, targetHandle: null });
    }
  }
  function nodesChange(changes: NodeChange<CanvasNode>[]) {
    if (!changes.length) return;
    setDraft(previous => ({
      revision: flow.revision,
      nodes: applyNodeChanges(changes, previous?.revision === flow.revision ? previous.nodes : nodes),
    }));
  }
  const analyze = () => run(async () => {
    setAnalysis(true);
    try {
      const saved = await flowApi.analyze(id, flow.revision);
      update(saved);
      setShowResults(true);
      setHighlight([]);
    } finally { setAnalysis(false); }
  });
  const fit = () => void rf.fitView({ padding: .09, maxZoom: 1, duration: 200 });
  return <div className="flow-page">
    <header className="flow-head">
      <div><p className="muted text-xs truncate">{project.name} / 플로우 엔진</p><h1>{preview ? '자동 정렬 미리보기' : '플로우 엔진'}</h1></div>
      <div className="actions">
        <Button onClick={() => void choose(true)} disabled={busy || !!preview} title="이미지 폴더에서 화면 가져오기"><FolderOpen size={15} /> 폴더</Button>
        <Button onClick={() => void choose(false)} disabled={busy || !!preview}>화면 가져오기</Button>
        <Button variant="primary" disabled={!flow.screens.length || busy || !!preview} onClick={() => void analyze()}><Activity size={14} /> 분석 실행</Button>
      </div>
    </header>
    {preview ? <LayoutPreview preview={preview} flow={flow} assets={assets} projectId={id}
      onClose={() => setPreview(undefined)} onApply={() => void save(
        { ...snapshot(), screens: preview.screens }, '자동 정렬 레이아웃을 적용했습니다.',
        { expected: preview.revision, after: () => {
          setPreview(undefined);
          notify(`새 레이아웃을 적용했습니다. 연결선 교차 ${preview.before.crossings} → ${preview.after.crossings}`);
        } },
      )} /> :
      <div className="flow-workbench">
        <aside className="flow-list">
          <div className="section-line mb-3"><h2>화면</h2><Badge>{flow.screens.length}</Badge></div>
          <div className="search-field flow-search"><Search size={13} />
            <input aria-label="화면 검색" placeholder="화면 검색" type="search" value={query} onChange={event => setQuery(event.target.value)} /></div>
          <Button className="w-full justify-start mt-2" disabled={busy} onClick={() => void choose(false)}><Plus size={14} /> 화면 가져오기</Button>
          {!!visibleGroups.length && <div className="mt-3 grid gap-2">
            <select aria-label="화면 그룹 필터" value={group} onChange={event => setGroup(event.target.value)}>
              <option value="">모든 그룹</option>{visibleGroups.map(group => <option key={group}>{group}</option>)}
            </select>
            {group && <Button variant="quiet" aria-pressed={hiddenGroups.includes(group)} onClick={() => setHiddenGroups(groups =>
              groups.includes(group) ? groups.filter(item => item !== group) : [...groups, group]
            )}>{hiddenGroups.includes(group) ? '캔버스에서 그룹 펼치기' : '캔버스에서 그룹 접기'}</Button>}
          </div>}
          <div className="flow-screen-list">
            {flow.screens.filter(screen => (!group || screen.group === group) && screen.name.toLowerCase().includes(query.trim().toLowerCase())).map(screen =>
              <button type="button" key={screen.id} className={`flow-list-button ${selectedScreen?.id === screen.id ? 'flow-list-selected' : ''}`}
                onClick={() => { if (tool === 'connect') chooseEndpoint(screen.id); else focusScreen(screen.id); }}>
                <AssetImage asset={assets.find(asset => asset.id === screen.assetId)} projectId={id} decorative className="flow-list-image" />
                <span><b>{screen.name}</b><small>{screen.group || screenKinds[screen.kind]} · {flow.edges.filter(edge => edge.source === screen.id || edge.target === screen.id).length}개 연결</small></span>
              </button>)}
          </div>
          <p className="muted flow-list-footer">PNG, JPG, WebP 지원</p>
        </aside>
        <div className="flow-center">
          <div className="flow-viewport">
            <GraphCanvas flow={visibleFlow} nodes={nodes} activeEdge={selectedEdge?.id} highlightedEdges={highlight}
              nodesDraggable={!busy && tool === 'select'} nodesConnectable={!busy}
              panOnDrag={tool === 'select' ? [0, 1, 2] : [1, 2]} onNodesChange={nodesChange} onConnect={addEdge}
              onNodeClick={(_, node) => {
                setHighlight([]);
                if (tool === 'connect') chooseEndpoint(node.id);
                else setSelected({ type: 'screen', id: node.id });
              }}
              onEdgeClick={(_, edge) => { setSelected({ type: 'edge', id: edge.id }); setHighlight([]); }}
              onPaneClick={() => { setSelected(undefined); setOrigin(undefined); setHighlight([]); }}
              onNodeDragStop={(_, node, moved) => {
                const positions = new Map([node, ...moved].map(node => [node.id, node.position]));
                const screens = flow.screens.map(screen => {
                  const position = positions.get(screen.id);
                  return position ? { ...screen, ...position } : screen;
                });
                if (screens.some((screen, index) => screen.x !== flow.screens[index].x || screen.y !== flow.screens[index].y)) {
                  void save({ ...snapshot(), screens }, '캔버스에서 화면을 이동했습니다.');
                }
              }}>
              {!!flow.screens.length && <MiniMap pannable zoomable position="bottom-right" style={{ width: 116, height: 76, marginBottom: 34 }} nodeColor={node =>
                node.id === selectedScreen?.id ? '#4566f5' : '#d5deec'} maskColor="#f3f5fa88" ariaLabel="플로우 미니맵" />}
            </GraphCanvas>
            <div className="flow-toolbar">
              <Button variant={tool === 'select' ? 'default' : 'quiet'} title="선택 (V)" aria-label="선택" className={`icon-button ${tool === 'select' ? 'option-active' : ''}`}
                onClick={() => { setTool('select'); setOrigin(undefined); }}><MousePointer2 size={15} /></Button>
              <Button variant={tool === 'connect' ? 'default' : 'quiet'} title="연결 (C)" aria-label="연결"
                className={`icon-button ${tool === 'connect' ? 'option-active' : ''}`} disabled={!flow.screens.length}
                onClick={() => { setTool('connect'); setOrigin(undefined); }}><ArrowUpRight size={16} /></Button>
              <Button variant="quiet" title="실행 취소" aria-label="실행 취소" className="icon-button" disabled={!canUndo || busy} onClick={undo}><Undo2 size={16} /></Button>
              <Button variant="quiet" title="다시 실행" aria-label="다시 실행" className="icon-button" disabled={!canRedo || busy} onClick={redo}><Redo2 size={16} /></Button>
              <span className="toolbar-divider" />
              <Button variant="quiet" aria-label="축소" className="icon-button" onClick={() => void rf.zoomOut({ duration: 150 })}><Minus size={14} /></Button>
              <span className="zoom-label">{Math.round(zoom * 100)}%</span>
              <Button variant="quiet" aria-label="확대" className="icon-button" onClick={() => void rf.zoomIn({ duration: 150 })}><Plus size={14} /></Button>
              <Button onClick={fit} disabled={!flow.screens.length} title="화면 맞춤" aria-label="화면 맞춤"><Scan size={13} /> <span className="fit-label">화면 맞춤</span></Button>
              <Button aria-label="플로우 내보내기" title="플로우 JSON 내보내기" className="icon-button" disabled={!flow.screens.length || busy}
                onClick={() => void run(async () => setExporting(await flowApi.export(id)))}><Download size={14} /></Button>
              <Button className="ml-auto" disabled={!flow.screens.length || busy} onClick={() => void run(async () => setPreview(await flowApi.layout(id, flow.revision)))}>자동 정렬</Button>
            </div>
            {!flow.screens.length && <div className="flow-empty"><div className="empty-icon"><ImagePlus size={21} /></div>
              <h2>첫 화면을 가져오세요</h2><p className="muted">화면 이미지를 추가하고 이동 관계를 연결하세요.</p>
              <Button variant="primary" disabled={busy} onClick={() => void choose(false)}>화면 가져오기</Button></div>}
            {tool === 'connect' && <div className="flow-mode-hint">{origin ? '도착 화면을 선택하세요.' : '출발 화면을 선택하세요.'}</div>}
            <div className="flow-canvas-footer"><span>시작: {flow.screens.find(screen => screen.id === flow.start)?.name ?? '미지정'}</span>
              <span>{flow.screens.length}개 화면 · {flow.edges.length}개 연결</span></div>
          </div>
          {flow.report && <Results key={flow.revision} flow={flow} expanded={showResults} setExpanded={setShowResults}
            select={focusScreen} setPath={connections => {
              if (selectedEdge) setSelected(undefined);
              setHighlight(connections);
            }} />}
          {flow.screens.length > 0 && !flow.report && <p className="flow-help">빈 공간을 드래그해 이동하고 스크롤로 확대하세요. 연결점을 드래그하거나 연결 도구를 사용하세요.</p>}
        </div>
        <aside className="flow-inspector">
          {selectedEdge ? <EdgeInspector key={`${selectedEdge.id}-${flow.revision}`} initial={selectedEdge} screens={flow.screens}
            save={edge => void save({ ...snapshot(), edges: flow.edges.map(item => item.id === edge.id ? edge : item) }, '연결 속성을 저장했습니다.')}
            remove={() => setDeleting({ type: 'edge', id: selectedEdge.id })} /> :
            selectedScreen ? <ScreenInspector key={`${selectedScreen.id}-${flow.revision}`} flow={flow} initial={selectedScreen} assets={assets} projectId={id}
              save={screen => void save({ ...snapshot(), screens: flow.screens.map(item => item.id === screen.id ? screen : item) }, '화면 속성을 저장했습니다.')}
              setStart={() => {
                const current = flow.start === selectedScreen.id;
                void save({ ...snapshot(), start: current ? null : selectedScreen.id }, current ? '시작 화면을 해제했습니다.' : `${selectedScreen.name}을(를) 시작 화면으로 지정했습니다.`);
              }} remove={() => setDeleting({ type: 'screen', id: selectedScreen.id })} /> : <CanvasInfo flow={flow} />}
        </aside>
      </div>}
    {batch && <ImageImport batch={batch} screens onClose={() => setBatch(undefined)} onImport={() => run(async () => {
      setBatch(undefined);
      const [saved, imported] = await api.importImages(id, batch.id, true);
      update(saved);
      updateAssets(current => [...current, ...imported]);
      notify(`화면 ${imported.length}개를 가져왔습니다. 연결 도구에서 이동 관계를 추가하세요.`);
      const first = saved.flow.screens.find(screen => screen.assetId === imported[0]?.id);
      if (first) {
        setSelected({ type: 'screen', id: first.id });
        if (flow.screens.length) void rf.setCenter(first.x + 78, first.y + 71, { zoom: Math.max(.6, zoom), duration: 220 });
        else window.setTimeout(fit, 100);
      }
    })} />}
    {analysis && <Modal title="플로우를 분석하고 있습니다" description="도달성, 최단 경로, 순환 구조와 그래프 지표를 계산합니다." busy>
      <progress className="analysis-progress" aria-label="플로우 분석 중" />
      <p className="muted mt-4">BFS · DFS · Dijkstra · SCC · {flow.screens.length}개 화면 · {flow.edges.length}개 연결</p>
    </Modal>}
    {deleting && <Confirm title={deleting.type === 'screen' ? '화면을 삭제할까요?' : '연결을 삭제할까요?'}
      description={deleting.type === 'screen' ? `${selectedScreen?.name ?? '선택한 화면'}과 연결 ${flow.edges.filter(edge => edge.source === deleting.id || edge.target === deleting.id).length}개를 플로우에서 삭제합니다.\n이미지 에셋은 프로젝트 파일에 유지됩니다.` : '선택한 화면 연결과 연결 속성을 삭제합니다.'}
      action={deleting.type === 'screen' ? '화면 삭제' : '연결 삭제'} onClose={() => setDeleting(undefined)} onConfirm={async () => {
        const screens = deleting.type === 'screen' ? flow.screens.filter(screen => screen.id !== deleting.id) : flow.screens;
        const edges = deleting.type === 'screen' ? flow.edges.filter(edge => edge.source !== deleting.id && edge.target !== deleting.id) :
          flow.edges.filter(edge => edge.id !== deleting.id);
        const message = deleting.type === 'screen' ? '화면 및 관련 연결을 삭제했습니다.' : '화면 연결을 삭제했습니다.';
        await save({ screens, edges, start: flow.start === deleting.id ? null : flow.start }, message, { after: () => {
          setSelected(undefined); setDeleting(undefined); notify(message, 'info');
        } });
      }} />}
    {exporting && <CodeExport title="플로우 내보내기" description="화면, 연결, 시작 화면과 분석 결과를 JSON으로 저장하세요."
      file={exporting} onClose={() => setExporting(undefined)} run={run} />}
  </div>;
}
