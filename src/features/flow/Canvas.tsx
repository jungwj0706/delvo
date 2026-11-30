import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, Handle, MarkerType, Position, ReactFlow, Background, BackgroundVariant } from '@xyflow/react';
import type { Edge as ReactEdge, EdgeProps, Node, NodeProps, ReactFlowProps } from '@xyflow/react';
import { Pin } from 'lucide-react';
import { AssetImage, Badge } from '../../ui';
import type { Asset } from '../../model';
import { nodeHeight, nodeWidth, routePoints, screenKinds } from './model';
import type { FlowEdit, Report, Screen } from './model';

export type CanvasNode = Node<{
  projectId: string; screen: Screen; asset?: Asset; state?: 'start' | 'unreachable' | 'dead'; compact?: boolean;
}, 'screen'>;
type CanvasEdge = ReactEdge<{ lane: number; compact?: boolean; highlighted?: boolean }, 'transition'>;

const ScreenCard = memo(function ScreenCard({ data, selected }: NodeProps<CanvasNode>) {
  const { projectId, screen, asset, state, compact } = data;
  return <div className={`flow-node ${selected ? 'flow-node-selected' : ''} ${state === 'unreachable' ? 'flow-node-unreachable' : ''}`}>
    <Handle type="target" position={Position.Left} isConnectable={!compact} />
    <AssetImage asset={asset} projectId={projectId} decorative className="flow-node-image" />
    <div className="flow-node-caption">
      <div className="min-w-0"><b title={screen.name}>{screen.name}</b><small>{screen.group || screenKinds[screen.kind]}</small></div>
      {screen.pinned && <Pin aria-label="위치 고정" size={13} className="shrink-0" />}
      {state === 'start' && <Badge tone="success">시작</Badge>}
      {state === 'unreachable' && <Badge tone="warning">도달 불가</Badge>}
      {state === 'dead' && <Badge tone="warning">막다른 화면</Badge>}
    </div>
    <Handle type="source" position={Position.Right} isConnectable={!compact} />
  </div>;
});

const Transition = memo(function Transition({ id, sourceX, sourceY, targetX, targetY, markerEnd, selected, label, data }: EdgeProps<CanvasEdge>) {
  const points = routePoints(sourceX, sourceY, targetX, targetY, data?.lane ?? 0);
  const path = points.map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ');
  const centerIndex = Math.floor(points.length / 2) - 1;
  const [p1, p2] = points.slice(centerIndex, centerIndex + 2);
  const labelX = (p1[0] + p2[0]) / 2;
  const labelY = (p1[1] + p2[1]) / 2;
  const active = selected || data?.highlighted;
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ stroke: active ? '#4566f5' : '#8c9ab0', strokeWidth: active ? 2.4 : 1.55 }} interactionWidth={18} />
    {!data?.compact && label && <EdgeLabelRenderer><span className={`flow-edge-label ${active ? 'active' : ''}`}
      style={{ transform: `translate(-50%, -95%) translate(${labelX}px, ${labelY}px)` }}>{label}</span></EdgeLabelRenderer>}
  </>;
});

const nodeTypes = { screen: ScreenCard };
const edgeTypes = { transition: Transition };

export function canvasNodes(flow: FlowEdit, assets: Asset[], projectId: string, report?: Report | null, compact?: boolean): CanvasNode[] {
  const images = new Map(assets.map(asset => [asset.id, asset]));
  return flow.screens.map(screen => ({
    id: screen.id, type: 'screen', position: { x: screen.x, y: screen.y },
    width: nodeWidth, height: nodeHeight, draggable: !screen.pinned,
    ariaLabel: screen.name,
    data: { projectId, screen, asset: images.get(screen.assetId ?? ''), compact,
      state: flow.start === screen.id ? 'start' : report?.unreachable.includes(screen.id) ? 'unreachable' :
        report?.deadEnds.includes(screen.id) ? 'dead' : undefined },
  }));
}

function canvasEdges(flow: FlowEdit, active?: string, highlightedEdges: string[] = [], compact = false): CanvasEdge[] {
  const duplicates = new Map<string, number>();
  const lanes = new Map<string, number>();
  const highlightedIds = new Set(highlightedEdges);
  for (const edge of flow.edges) {
    const pair = edge.source + edge.target;
    duplicates.set(pair, (duplicates.get(pair) ?? 0) + 1);
  }
  return flow.edges.map(edge => {
    const pair = edge.source + edge.target;
    const count = duplicates.get(pair)!;
    const lane = lanes.get(pair) ?? 0;
    lanes.set(pair, lane + 1);
    const highlighted = highlightedIds.has(edge.id);
    return { id: edge.id, source: edge.source, target: edge.target, type: 'transition',
      ariaLabel: edge.action || '화면 연결', label: edge.action, selected: edge.id === active,
      markerEnd: { type: MarkerType.ArrowClosed, color: edge.id === active || highlighted ? '#4566f5' : '#8c9ab0', width: 14, height: 14 },
      data: { lane: (lane - (count - 1) / 2) * Math.min(12, 64 / count), compact, highlighted },
    };
  });
}

export function GraphCanvas({ flow, nodes, activeEdge, highlightedEdges, compact = false, ...props }: ReactFlowProps<CanvasNode, CanvasEdge> & {
  flow: FlowEdit; nodes: CanvasNode[]; activeEdge?: string; highlightedEdges?: string[]; compact?: boolean;
}) {
  return <ReactFlow<CanvasNode, CanvasEdge> nodes={nodes} edges={canvasEdges(flow, activeEdge, highlightedEdges, compact)}
    nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={.15} maxZoom={2} fitView
    fitViewOptions={{ padding: .075, maxZoom: 1 }} nodesDraggable={!compact} nodesConnectable={!compact}
    panOnDrag={!compact} zoomOnScroll={!compact} zoomOnPinch={!compact} elementsSelectable={!compact}
    deleteKeyCode={null} proOptions={{ hideAttribution: true }} colorMode="light" {...props}>
    <Background color="#d8dfed" gap={19} size={1.1} variant={BackgroundVariant.Dots} />
    {props.children}
  </ReactFlow>;
}
