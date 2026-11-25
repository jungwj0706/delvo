use super::{analysis::Adjacent, Edge, Flow, Screen, HEIGHT, WIDTH};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use uuid::Uuid;

type Point = (f64, f64);
const COL: f64 = 230.0;
const ROW: f64 = 178.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub crossings: usize,
    pub overlaps: usize,
    #[serde(default)]
    pub edge_node_hits: usize,
    pub area: f64,
    pub length: f64,
    pub layer_spread: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub revision: u64,
    pub screens: Vec<Screen>,
    pub before: Metrics,
    pub after: Metrics,
}

fn route(from: &Screen, to: &Screen, lane: f64) -> Vec<Point> {
    let (x1, y1) = (from.x + WIDTH, from.y + HEIGHT / 2.0 + lane);
    let (x2, y2) = (to.x, to.y + HEIGHT / 2.0 + lane);
    if x2 - x1 >= 38.0 {
        let stub = ((x2 - x1) * 0.2).clamp(14.0, 30.0);
        return vec![(x1, y1), (x1 + stub, y1), (x2 - stub, y2), (x2, y2)];
    }
    let outer = f64::max(from.y, to.y) + HEIGHT + 18.0 + lane;
    vec![
        (x1, y1),
        (x1 + 18.0 + lane * 0.1, y1),
        (x1 + 18.0 + lane * 0.1, outer),
        (x2 - 18.0 - lane * 0.1, outer),
        (x2 - 18.0 - lane * 0.1, y2),
        (x2, y2),
    ]
}

fn intersection((a, b): (Point, Point), (c, d): (Point, Point)) -> bool {
    fn orientation(a: Point, b: Point, c: Point) -> f64 {
        (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)
    }
    let opposite = |a: f64, b: f64| (a > 1e-7 && b < -1e-7) || (a < -1e-7 && b > 1e-7);
    opposite(orientation(a, b, c), orientation(a, b, d))
        && opposite(orientation(c, d, a), orientation(c, d, b))
}

fn overlap(a: &Screen, b: &Screen) -> bool {
    (a.x - b.x).abs() < WIDTH && (a.y - b.y).abs() < HEIGHT
}

fn intersects_screen(a: Point, b: Point, screen: &Screen) -> bool {
    let mut start: f64 = 0.0;
    let mut end: f64 = 1.0;
    for (from, to, minimum, maximum) in [
        (a.0, b.0, screen.x + 1e-5, screen.x + WIDTH - 1e-5),
        (a.1, b.1, screen.y + 1e-5, screen.y + HEIGHT - 1e-5),
    ] {
        let distance = to - from;
        if distance.abs() < 1e-7 {
            if from < minimum || from > maximum {
                return false;
            }
            continue;
        }
        let x = (minimum - from) / distance;
        let y = (maximum - from) / distance;
        start = start.max(x.min(y));
        end = end.min(x.max(y));
        if start > end {
            return false;
        }
    }
    true
}

pub fn metrics(screens: &[Screen], edges: &[Edge], layers: &BTreeMap<Uuid, usize>) -> Metrics {
    let index: HashMap<_, _> = screens.iter().map(|screen| (screen.id, screen)).collect();
    let mut duplicates = HashMap::new();
    for edge in edges {
        *duplicates
            .entry((edge.source, edge.target))
            .or_insert(0usize) += 1;
    }
    let mut lane_index = HashMap::new();
    let routes: Vec<_> = edges
        .iter()
        .filter_map(|edge| {
            let pair = (edge.source, edge.target);
            let lane = lane_index.entry(pair).or_insert(0usize);
            let offset = (*lane as f64 - (duplicates[&pair] as f64 - 1.0) / 2.0)
                * (64.0 / duplicates[&pair] as f64).min(12.0);
            *lane += 1;
            Some((
                edge,
                route(index.get(&edge.source)?, index.get(&edge.target)?, offset),
            ))
        })
        .collect();
    let length = routes
        .iter()
        .flat_map(|(_, route)| route.windows(2))
        .map(|line| (line[0].0 - line[1].0).hypot(line[0].1 - line[1].1))
        .sum();
    let edge_node_hits = routes
        .iter()
        .map(|(edge, route)| {
            screens
                .iter()
                .filter(|screen| {
                    screen.id != edge.source
                        && screen.id != edge.target
                        && route
                            .windows(2)
                            .any(|line| intersects_screen(line[0], line[1], screen))
                })
                .count()
        })
        .sum();
    let mut crossings = 0;
    for (index, (a, first)) in routes.iter().enumerate() {
        for (b, second) in routes.iter().skip(index + 1) {
            if a.source == b.source
                || a.source == b.target
                || a.target == b.source
                || a.target == b.target
            {
                continue;
            }
            if first.windows(2).any(|line| {
                second
                    .windows(2)
                    .any(|other| intersection((line[0], line[1]), (other[0], other[1])))
            }) {
                crossings += 1;
            }
        }
    }
    let overlaps = screens
        .iter()
        .enumerate()
        .map(|(index, a)| {
            screens
                .iter()
                .skip(index + 1)
                .filter(|b| overlap(a, b))
                .count()
        })
        .sum();
    let area = if screens.is_empty() {
        0.0
    } else {
        let (mut x_min, mut y_min, mut x_max, mut y_max) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for screen in screens {
            x_min = x_min.min(screen.x);
            y_min = y_min.min(screen.y);
            x_max = x_max.max(screen.x + WIDTH);
            y_max = y_max.max(screen.y + HEIGHT);
        }
        (x_max - x_min) * (y_max - y_min)
    };
    let mut counts = BTreeMap::new();
    for screen in screens {
        let layer = layers
            .get(&screen.id)
            .map_or_else(|| (screen.x / COL).round() as i64, |layer| *layer as i64);
        *counts.entry(layer).or_insert(0usize) += 1;
    }
    let layer_spread =
        counts.values().max().copied().unwrap_or(0) - counts.values().min().copied().unwrap_or(0);
    Metrics {
        crossings,
        overlaps,
        edge_node_hits,
        area,
        length,
        layer_spread,
    }
}

fn acyclic_edges(
    node: usize,
    graph: &Adjacent,
    states: &mut [u8],
    edges: &mut BTreeSet<(usize, usize)>,
) {
    states[node] = 1;
    for &(target, _) in &graph.outgoing[node] {
        if target == node {
            continue;
        }
        if states[target] == 1 {
            edges.insert((target, node));
        } else {
            edges.insert((node, target));
            if states[target] == 0 {
                acyclic_edges(target, graph, states, edges);
            }
        }
    }
    states[node] = 2;
}

fn assign_layers(count: usize, edges: &BTreeSet<(usize, usize)>) -> (Vec<usize>, Vec<Vec<usize>>) {
    let mut indegree = vec![0; count];
    let mut destinations = vec![Vec::new(); count];
    for &(source, target) in edges {
        indegree[target] += 1;
        destinations[source].push(target);
    }
    let mut queue: VecDeque<_> = (0..count).filter(|&node| indegree[node] == 0).collect();
    let mut layers = vec![0; count];
    while let Some(node) = queue.pop_front() {
        for &target in &destinations[node] {
            layers[target] = layers[target].max(layers[node] + 1);
            indegree[target] -= 1;
            if indegree[target] == 0 {
                queue.push_back(target);
            }
        }
    }
    let mut order = vec![Vec::new(); layers.iter().max().map_or(0, |layer| layer + 1)];
    for (node, &layer) in layers.iter().enumerate() {
        order[layer].push(node);
    }
    (layers, order)
}

fn sweep(
    order: &mut [Vec<usize>],
    graph: &Adjacent,
    layers: &[usize],
    reachable: &[bool],
    forward: bool,
) {
    let count = order.len();
    let mut rank = vec![0; layers.len()];
    for layer in order.iter() {
        for (index, &node) in layer.iter().enumerate() {
            rank[node] = index;
        }
    }
    for index in 0..count {
        let column = if forward { index } else { count - 1 - index };
        let center = |node: usize| {
            let neighbors: Vec<_> = if forward {
                graph.incoming[node].clone()
            } else {
                graph.outgoing[node]
                    .iter()
                    .map(|&(target, _)| target)
                    .collect()
            };
            let neighbors: Vec<_> = neighbors
                .into_iter()
                .filter(|&other| {
                    if forward {
                        layers[other] < column
                    } else {
                        layers[other] > column
                    }
                })
                .collect();
            if neighbors.is_empty() {
                rank[node] as f64
            } else {
                neighbors.iter().map(|&other| rank[other]).sum::<usize>() as f64
                    / neighbors.len() as f64
            }
        };
        order[column].sort_by(|&a, &b| {
            reachable[b]
                .cmp(&reachable[a])
                .then_with(|| center(a).total_cmp(&center(b)))
        });
        for (index, &node) in order[column].iter().enumerate() {
            rank[node] = index;
        }
    }
}

fn position(
    screens: &[Screen],
    order: &[Vec<usize>],
    reachable: &[bool],
    spacing: f64,
    stagger: Option<usize>,
) -> Vec<Screen> {
    let mut output = screens.to_vec();
    let mut occupied: Vec<_> = screens
        .iter()
        .filter(|screen| screen.pinned)
        .cloned()
        .collect();
    let reachable_rows = order
        .iter()
        .map(|column| column.iter().filter(|&&node| reachable[node]).count())
        .max()
        .unwrap_or(0);
    for (column, layer) in order.iter().enumerate() {
        let mut row = 0;
        for &node in layer {
            if !reachable[node] {
                row = row.max(reachable_rows);
            }
            let screen = &mut output[node];
            if screen.pinned {
                continue;
            }
            screen.x = 34.0 + column as f64 * (COL * spacing);
            let initial_y = 36.0
                + if stagger == Some(column % 2) {
                    ROW * 0.92
                } else {
                    0.0
                };
            screen.y = initial_y + row as f64 * ROW;
            while occupied.iter().any(|other| {
                (screen.x - other.x).abs() < WIDTH + 12.0
                    && (screen.y - other.y).abs() < HEIGHT + 12.0
            }) {
                row += 1;
                screen.y = initial_y + row as f64 * ROW;
            }
            occupied.push(screen.clone());
            row += 1;
        }
    }
    output
}

fn compare(a: &Metrics, b: &Metrics) -> std::cmp::Ordering {
    a.overlaps
        .cmp(&b.overlaps)
        .then_with(|| a.edge_node_hits.cmp(&b.edge_node_hits))
        .then_with(|| a.crossings.cmp(&b.crossings))
        .then_with(|| (a.length + a.area.sqrt()).total_cmp(&(b.length + b.area.sqrt())))
}

pub fn arrange(flow: &Flow) -> Layout {
    let graph = Adjacent::new(flow);
    let mut states = vec![0; flow.screens.len()];
    let mut acyclic = BTreeSet::new();
    let start = flow.start.and_then(|id| graph.indices.get(&id).copied());
    let mut reachable = vec![start.is_none(); states.len()];
    if let Some(start) = start {
        acyclic_edges(start, &graph, &mut states, &mut acyclic);
        for node in graph.reachable(start) {
            reachable[node] = true;
        }
    }
    for node in 0..states.len() {
        if states[node] == 0 {
            acyclic_edges(node, &graph, &mut states, &mut acyclic);
        }
    }
    let (layers, mut order) = assign_layers(states.len(), &acyclic);
    let by_id = flow
        .screens
        .iter()
        .zip(&layers)
        .map(|(screen, &layer)| (screen.id, layer))
        .collect();
    let before = metrics(&flow.screens, &flow.edges, &BTreeMap::new());
    let mut best: Option<(Vec<Screen>, Metrics)> = None;
    for pass in 0..=6 {
        if pass > 0 {
            sweep(&mut order, &graph, &layers, &reachable, pass % 2 == 1);
        }
        for (spacing, stagger) in [(1.0, None), (1.0, Some(1)), (1.12, Some(0))] {
            let candidate = position(&flow.screens, &order, &reachable, spacing, stagger);
            let quality = metrics(&candidate, &flow.edges, &by_id);
            if best
                .as_ref()
                .is_none_or(|(_, best)| compare(&quality, best).is_lt())
            {
                best = Some((candidate, quality));
            }
        }
    }
    let (screens, after) = best.unwrap();
    Layout {
        revision: flow.revision,
        screens,
        before,
        after,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::flow::{analyze, EdgeKind, Kind};

    #[test]
    fn analyzes_directed_paths_cycles_and_pins() {
        let screens: Vec<_> = (0..6)
            .map(|id| Screen {
                id: Uuid::from_u128(id + 1),
                name: format!("screen {id}"),
                asset_id: None,
                kind: if id == 5 { Kind::End } else { Kind::Page },
                group: String::new(),
                x: 0.0,
                y: 0.0,
                pinned: id == 0,
            })
            .collect();
        let start = Some(screens[0].id);
        let edges = [(0, 1, 6), (0, 2, 1), (2, 1, 1), (1, 2, 1), (1, 3, 2)]
            .into_iter()
            .map(|(source, target, cost)| Edge {
                id: Uuid::new_v4(),
                source: screens[source].id,
                target: screens[target].id,
                action: String::new(),
                condition: String::new(),
                kind: EdgeKind::Navigate,
                cost,
            })
            .collect();
        let flow = Flow {
            screens,
            edges,
            start,
            ..Flow::default()
        };
        let report = analyze(&flow);
        assert_eq!(
            report.unreachable,
            vec![flow.screens[4].id, flow.screens[5].id]
        );
        assert_eq!(
            report.dead_ends,
            vec![flow.screens[3].id, flow.screens[4].id]
        );
        assert_eq!(
            report.cycles,
            vec![vec![flow.screens[1].id, flow.screens[2].id]]
        );
        assert_eq!(
            (report.routes[1].steps, report.routes[1].cost),
            (Some(1), Some(2))
        );
        let preview = arrange(&flow);
        assert_eq!((preview.screens[0].x, preview.screens[0].y), (0.0, 0.0));
        assert_eq!(preview.after.overlaps, 0);
        assert_eq!(flow.edges.len(), 5);
    }
}
