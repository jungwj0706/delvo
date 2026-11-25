use super::{
    layout::{metrics, Metrics},
    Flow, Kind,
};
use serde::{Deserialize, Serialize};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BinaryHeap, HashMap, VecDeque},
    time::Instant,
};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    pub screen: Uuid,
    pub steps: Option<u32>,
    pub cost: Option<u32>,
    pub bfs_parent: Option<Uuid>,
    pub cost_parent: Option<Uuid>,
    pub incoming: usize,
    pub outgoing: usize,
    pub reaches: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub unreachable: Vec<Uuid>,
    pub dead_ends: Vec<Uuid>,
    pub cycles: Vec<Vec<Uuid>>,
    pub routes: Vec<Route>,
    pub metrics: Metrics,
    pub elapsed_ms: f64,
}

pub struct Adjacent {
    pub outgoing: Vec<Vec<(usize, u32)>>,
    pub incoming: Vec<Vec<usize>>,
    pub indices: HashMap<Uuid, usize>,
}

impl Adjacent {
    pub fn new(flow: &Flow) -> Self {
        let indices: HashMap<_, _> = flow
            .screens
            .iter()
            .enumerate()
            .map(|(index, screen)| (screen.id, index))
            .collect();
        let mut outgoing = vec![Vec::new(); flow.screens.len()];
        let mut incoming = vec![Vec::new(); flow.screens.len()];
        for edge in &flow.edges {
            if let (Some(&source), Some(&target)) =
                (indices.get(&edge.source), indices.get(&edge.target))
            {
                outgoing[source].push((target, edge.cost));
                incoming[target].push(source);
            }
        }
        Self {
            outgoing,
            incoming,
            indices,
        }
    }

    pub fn reachable(&self, start: usize) -> Vec<usize> {
        let mut seen = vec![false; self.outgoing.len()];
        let mut stack = vec![start];
        let mut reachable = Vec::new();
        while let Some(node) = stack.pop() {
            if std::mem::replace(&mut seen[node], true) {
                continue;
            }
            reachable.push(node);
            stack.extend(self.outgoing[node].iter().rev().map(|(target, _)| *target));
        }
        reachable
    }
}

fn bfs(start: usize, graph: &Adjacent) -> Vec<Option<(u32, usize)>> {
    let mut result = vec![None; graph.outgoing.len()];
    result[start] = Some((0, start));
    let mut queue = VecDeque::from([start]);
    while let Some(node) = queue.pop_front() {
        let distance = result[node].unwrap().0;
        for &(next, _) in &graph.outgoing[node] {
            if result[next].is_none() {
                result[next] = Some((distance + 1, node));
                queue.push_back(next);
            }
        }
    }
    result
}

fn dijkstra(start: usize, graph: &Adjacent) -> Vec<Option<(u32, usize)>> {
    let mut result = vec![None; graph.outgoing.len()];
    result[start] = Some((0, start));
    let mut queue = BinaryHeap::from([Reverse((0u32, start))]);
    while let Some(Reverse((cost, node))) = queue.pop() {
        if result[node].is_none_or(|(best, _)| best != cost) {
            continue;
        }
        for &(next, weight) in &graph.outgoing[node] {
            let next_cost = cost.saturating_add(weight);
            if result[next].is_none_or(|(best, _)| best > next_cost) {
                result[next] = Some((next_cost, node));
                queue.push(Reverse((next_cost, next)));
            }
        }
    }
    result
}

pub fn reach_from(flow: &Flow, start: Uuid) -> Vec<Uuid> {
    let graph = Adjacent::new(flow);
    graph.indices.get(&start).map_or_else(Vec::new, |&node| {
        graph
            .reachable(node)
            .into_iter()
            .skip(1)
            .map(|index| flow.screens[index].id)
            .collect()
    })
}

fn dfs_order(node: usize, graph: &Adjacent, seen: &mut [bool], finished: &mut Vec<usize>) {
    if std::mem::replace(&mut seen[node], true) {
        return;
    }
    for &(target, _) in &graph.outgoing[node] {
        dfs_order(target, graph, seen, finished);
    }
    finished.push(node);
}

fn cycles(graph: &Adjacent) -> Vec<Vec<usize>> {
    let mut seen = vec![false; graph.outgoing.len()];
    let mut finished = Vec::new();
    for node in 0..seen.len() {
        dfs_order(node, graph, &mut seen, &mut finished);
    }
    seen.fill(false);
    let mut components = Vec::new();
    for node in finished.into_iter().rev() {
        let mut stack = vec![node];
        let mut component = Vec::new();
        while let Some(node) = stack.pop() {
            if std::mem::replace(&mut seen[node], true) {
                continue;
            }
            component.push(node);
            stack.extend(graph.incoming[node].iter().copied());
        }
        if component.len() > 1
            || component.first().is_some_and(|&only| {
                graph.outgoing[only]
                    .iter()
                    .any(|&(target, _)| target == only)
            })
        {
            component.sort_unstable();
            components.push(component);
        }
    }
    components
}

pub fn analyze(flow: &Flow) -> Report {
    let timer = Instant::now();
    let graph = Adjacent::new(flow);
    let start = flow.start.and_then(|id| graph.indices.get(&id).copied());
    let (distances, costs) = start.map_or_else(
        || {
            (
                vec![None; flow.screens.len()],
                vec![None; flow.screens.len()],
            )
        },
        |start| (bfs(start, &graph), dijkstra(start, &graph)),
    );
    let mut unreachable = Vec::new();
    let mut dead_ends = Vec::new();
    let routes = flow
        .screens
        .iter()
        .enumerate()
        .map(|(index, screen)| {
            if start.is_some() && distances[index].is_none() {
                unreachable.push(screen.id);
            }
            if graph.outgoing[index].is_empty() && screen.kind != Kind::End {
                dead_ends.push(screen.id);
            }
            Route {
                screen: screen.id,
                steps: distances[index].map(|(distance, _)| distance),
                cost: costs[index].map(|(cost, _)| cost),
                bfs_parent: distances[index]
                    .filter(|&(distance, _)| distance != 0)
                    .map(|(_, parent)| flow.screens[parent].id),
                cost_parent: costs[index]
                    .filter(|&(cost, _)| cost != 0)
                    .map(|(_, parent)| flow.screens[parent].id),
                incoming: graph.incoming[index].len(),
                outgoing: graph.outgoing[index].len(),
                reaches: graph.reachable(index).len().saturating_sub(1),
            }
        })
        .collect();
    let layers = BTreeMap::new();
    Report {
        unreachable,
        dead_ends,
        routes,
        cycles: cycles(&graph)
            .into_iter()
            .map(|group| {
                group
                    .into_iter()
                    .map(|node| flow.screens[node].id)
                    .collect()
            })
            .collect(),
        metrics: metrics(&flow.screens, &flow.edges, &layers),
        elapsed_ms: timer.elapsed().as_secs_f64() * 1_000.0,
    }
}
