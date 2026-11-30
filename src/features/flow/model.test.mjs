import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortestPath } from './model.ts';

test('highlights the connection selected by each path criterion', () => {
  const report = { routes: [
    { screen: 'login', steps: 0, cost: 0, bfsParent: null, costParent: null },
    { screen: 'home', steps: 1, cost: 2, bfsParent: 'login', costParent: 'login' },
    { screen: 'settings', steps: 2, cost: 3, bfsParent: 'home', costParent: 'home' },
    { screen: 'help', steps: null, cost: null, bfsParent: null, costParent: null },
  ] };
  const edges = [
    { id: 'expensive', source: 'login', target: 'home', cost: 5 },
    { id: 'preferred', source: 'login', target: 'home', cost: 2 },
    { id: 'same-cost', source: 'login', target: 'home', cost: 2 },
    { id: 'settings-link', source: 'home', target: 'settings', cost: 1 },
  ];

  assert.deepEqual(shortestPath(report, edges, 'settings', false), {
    screens: ['login', 'home', 'settings'],
    connections: ['expensive', 'settings-link'],
  });
  assert.deepEqual(shortestPath(report, edges, 'settings', true), {
    screens: ['login', 'home', 'settings'],
    connections: ['preferred', 'settings-link'],
  });
  assert.deepEqual(shortestPath(report, edges, 'login', true), {
    screens: ['login'], connections: [],
  });
  assert.deepEqual(shortestPath(report, edges, 'help', true), {
    screens: [], connections: [],
  });
});
