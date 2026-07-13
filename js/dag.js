/*
 * FlexSQL Workbench — Dependency Resolution (DAG Matrix)
 * Builds a directed graph from foreign-key edges and topologically sorts it
 * (Kahn's algorithm) so parent tables are always seeded before children.
 */
(function (global) {
  'use strict';
  const FlexSQL = global.FlexSQL = global.FlexSQL || {};

  /*
   * tables -> { order: [table, ...], edges: [{from, to}], cycle: [names] | null }
   * `from` is the referenced (parent) table, `to` the dependent (child).
   * Self-references are excluded from the graph (handled at generation time).
   */
  function topoSort(tables) {
    const key = (t) => t.name.toLowerCase();
    const byName = new Map(tables.map((t) => [key(t), t]));
    const deps = new Map(tables.map((t) => [key(t), new Set()]));
    const dependents = new Map(tables.map((t) => [key(t), []]));
    const edges = [];

    for (const t of tables) {
      for (const fk of t.foreignKeys) {
        const ref = fk.refTable.toLowerCase();
        if (fk.unresolved || ref === key(t) || !byName.has(ref)) continue;
        if (!deps.get(key(t)).has(ref)) {
          deps.get(key(t)).add(ref);
          dependents.get(ref).push(key(t));
          edges.push({ from: byName.get(ref).name, to: t.name });
        }
      }
    }

    const indegree = new Map();
    const queue = [];
    for (const t of tables) {
      indegree.set(key(t), deps.get(key(t)).size);
      if (deps.get(key(t)).size === 0) queue.push(key(t));
    }

    const order = [];
    while (queue.length) {
      const cur = queue.shift();
      order.push(byName.get(cur));
      for (const child of dependents.get(cur)) {
        indegree.set(child, indegree.get(child) - 1);
        if (indegree.get(child) === 0) queue.push(child);
      }
    }

    let cycle = null;
    if (order.length < tables.length) {
      cycle = tables.filter((t) => !order.includes(t)).map((t) => t.name);
    }

    return { order: order, edges: edges, cycle: cycle };
  }

  FlexSQL.dag = { topoSort: topoSort };
})(typeof window !== 'undefined' ? window : globalThis);
