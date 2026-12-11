// Route planning on the passive tree: the cheapest set of passives that
// connects several target nodes to what is already allocated.
//
// This is the (node-weighted, unit-cost) Steiner tree problem, which is NP-hard
// in general. We use the classic "grow from the tree, always connect the
// nearest remaining target" heuristic, then a local improvement pass that
// re-routes each target's private branch when a shorter connection exists.
// Every passive costs one point, so a route's cost is its number of new nodes.

type Adj = Map<string, string[]>;

export interface RouteResult {
  /** New passives the route allocates (targets included), in allocation order. */
  keys: string[];
  /** Each route node → its neighbour one step closer to the existing tree. */
  parent: Map<string, string>;
  /** Points the route costs (= keys.length). */
  cost: number;
  /** Targets that cannot be reached under the traversal rules. */
  unreachable: string[];
}

/**
 * BFS from every node in `tree` until a node in `goals` is reached; returns
 * that node's path (excluding the tree node it starts from, goal last).
 */
function nearest(
  adj: Adj,
  tree: Set<string>,
  goals: Set<string>,
  canTraverse: (k: string) => boolean
): { goal: string; path: string[]; par: Map<string, string> } | null {
  const par = new Map<string, string | null>();
  const q: string[] = [];
  for (const s of tree) {
    par.set(s, null);
    q.push(s);
  }
  for (let head = 0; head < q.length; head++) {
    const cur = q[head];
    for (const nb of adj.get(cur) ?? []) {
      if (par.has(nb)) continue;
      const isGoal = goals.has(nb);
      if (!isGoal && !canTraverse(nb)) continue;
      par.set(nb, cur);
      if (isGoal) {
        const path: string[] = [];
        let c: string | null = nb;
        while (c != null && !tree.has(c)) {
          path.push(c);
          c = par.get(c) ?? null;
        }
        path.reverse();
        const out = new Map<string, string>();
        for (const k of path) out.set(k, par.get(k)!);
        return { goal: nb, path, par: out };
      }
      q.push(nb);
    }
  }
  return null;
}

export function planRoute(
  adj: Adj,
  sources: Set<string>,
  targets: Iterable<string>,
  canTraverse: (k: string) => boolean
): RouteResult {
  const targetSet = new Set<string>();
  for (const t of targets) if (!sources.has(t)) targetSet.add(t);

  const inTree = new Set(sources);
  const parent = new Map<string, string>();
  const order: string[] = [];
  const remaining = new Set(targetSet);
  // Targets picked up on the way to another target are already connected.
  const absorb = () => {
    for (const t of remaining) if (inTree.has(t)) remaining.delete(t);
  };

  while (remaining.size) {
    const hit = nearest(adj, inTree, remaining, canTraverse);
    if (!hit) break;
    for (const k of hit.path) {
      inTree.add(k);
      parent.set(k, hit.par.get(k)!);
      order.push(k);
    }
    absorb();
  }
  const unreachable = [...remaining];

  // Local improvement: for each leaf target, drop its private branch (the run
  // of non-target, single-child route nodes leading to it) and reconnect it by
  // the shortest path to the rest. Keep the change only if it is cheaper.
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (const t of targetSet) {
      if (!parent.has(t)) continue;
      const children = new Map<string, number>();
      for (const p of parent.values()) children.set(p, (children.get(p) ?? 0) + 1);
      if (children.get(t)) continue; // not a leaf: others hang off it
      const branch = [t];
      let cur = t;
      for (;;) {
        const p = parent.get(cur);
        if (p === undefined || sources.has(p) || targetSet.has(p) || (children.get(p) ?? 0) > 1) break;
        branch.push(p);
        cur = p;
      }
      for (const k of branch) inTree.delete(k);
      const hit = nearest(adj, inTree, new Set([t]), (k) => canTraverse(k));
      if (hit && hit.path.length < branch.length) {
        for (const k of branch) parent.delete(k);
        for (const k of hit.path) {
          inTree.add(k);
          parent.set(k, hit.par.get(k)!);
        }
        improved = true;
      } else {
        for (const k of branch) inTree.add(k);
      }
    }
    if (!improved) break;
  }

  // Allocation order: parents before children, so the list is a valid click order.
  const keys: string[] = [];
  const placed = new Set<string>();
  const place = (k: string) => {
    if (placed.has(k)) return;
    const p = parent.get(k)!;
    if (parent.has(p)) place(p);
    placed.add(k);
    keys.push(k);
  };
  for (const k of order) if (parent.has(k)) place(k);
  for (const k of parent.keys()) place(k);

  return { keys, parent, cost: keys.length, unreachable };
}

/** Cost of reaching each target one by one, in the given order, each by its
 *  own shortest path (what plain clicking does). */
export function sequentialCost(
  adj: Adj,
  sources: Set<string>,
  targets: string[],
  canTraverse: (k: string) => boolean
): number {
  const inTree = new Set(sources);
  let cost = 0;
  for (const t of targets) {
    if (inTree.has(t)) continue;
    const hit = nearest(adj, inTree, new Set([t]), canTraverse);
    if (!hit) continue;
    for (const k of hit.path) inTree.add(k);
    cost += hit.path.length;
  }
  return cost;
}

/** Undirected edge id for a route's parent links. */
export const edgeId = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
