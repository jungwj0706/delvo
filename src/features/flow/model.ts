export const screenKinds = {
  page: '페이지', auth: '인증 화면', main: '메인 화면', account: '계정 화면', settings: '설정 화면',
  modal: '모달', onboarding: '온보딩', end: '종료 화면',
} as const;
export const edgeKinds = {
  navigate: '화면 이동', back: '뒤로 이동', modal: '모달 열기', conditional: '조건부 이동',
} as const;

export type Screen = {
  id: string; name: string; assetId: string | null; kind: keyof typeof screenKinds;
  group: string; x: number; y: number; pinned: boolean;
};
export type Edge = {
  id: string; source: string; target: string; action: string; condition: string; kind: keyof typeof edgeKinds; cost: number;
};
export type Metrics = { crossings: number; overlaps: number; edgeNodeHits: number; area: number; length: number; layerSpread: number };
export type Route = {
  screen: string; steps: number | null; cost: number | null; bfsParent: string | null; costParent: string | null;
  incoming: number; outgoing: number; reaches: number;
};
export type Report = {
  unreachable: string[]; deadEnds: string[]; cycles: string[][]; routes: Route[]; metrics: Metrics; elapsedMs: number;
};
export type FlowEdit = { screens: Screen[]; edges: Edge[]; start: string | null };
export type Flow = FlowEdit & { revision: number; report: Report | null };
export type FlowLayout = { revision: number; screens: Screen[]; before: Metrics; after: Metrics };

export const nodeWidth = 156;
export const nodeHeight = 142;

export function shortestPath(report: Report, edges: Edge[], target: string, weighted: boolean) {
  const screens: string[] = [];
  const connections: string[] = [];
  const routes = new Map(report.routes.map(route => [route.screen, route]));
  const initial = routes.get(target);
  if (!initial || (weighted ? initial.cost : initial.steps) === null) return { screens, connections };
  let current = target;
  const visited = new Set<string>();
  while (!visited.has(current)) {
    const route = routes.get(current);
    if (!route) break;
    const { screen, cost } = route;
    screens.push(screen);
    visited.add(screen);
    const parentId = weighted ? route.costParent : route.bfsParent;
    const parent = parentId ? routes.get(parentId) : undefined;
    if (!parent || visited.has(parent.screen)) break;

    // 같은 비용의 연결은 Rust 경로 탐색과 동일하게 등록 순서로 선택
    const connection = edges.find(edge => edge.source === parent.screen && edge.target === screen &&
      (!weighted || (cost !== null && parent.cost !== null && edge.cost === cost - parent.cost)));
    if (connection) connections.push(connection.id);
    current = parent.screen;
  }
  return { screens: screens.reverse(), connections: connections.reverse() };
}

export function routePoints(x1: number, y1: number, x2: number, y2: number, lane: number) {
  const offsetY1 = y1 + lane;
  const offsetY2 = y2 + lane;
  if (x2 - x1 >= 38) {
    const stub = Math.min(30, Math.max(14, (x2 - x1) * .2));
    return [[x1, offsetY1], [x1 + stub, offsetY1], [x2 - stub, offsetY2], [x2, offsetY2]];
  }
  const outer = Math.max(y1, y2) + nodeHeight / 2 + 18 + lane;
  const spread = 18 + lane * .1;
  return [[x1, offsetY1], [x1 + spread, offsetY1], [x1 + spread, outer],
    [x2 - spread, outer], [x2 - spread, offsetY2], [x2, offsetY2]];
}
