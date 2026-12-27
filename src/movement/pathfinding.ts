import type { Vector } from "@/types";

export interface PathRequest {
    start: Vector;
    goal: Vector;
    isFree: (cell: Vector) => boolean;
    diagonals: boolean;
    /** The cells to explore: without a map the search would never end. */
    bounds: { left: number; top: number; right: number; bottom: number };
}

export interface PathResult {
    /** The cells to cross, without the start. */
    cells: Vector[];
    /** `false` if the path ends at the cell nearest to the goal. */
    reachesGoal: boolean;
}

interface Node extends Vector {
    cost: number;
    score: number;
    order: number;
    parent?: Node;
}

const STRAIGHT: Vector[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
];
const DIAGONAL: Vector[] = [
    { x: 1, y: 1 },
    { x: -1, y: 1 },
    { x: -1, y: -1 },
    { x: 1, y: -1 },
];

/** A* over the cells. The result is deterministic: equal paths are chosen in insertion order. */
export function findPath({ start, goal, isFree, diagonals, bounds }: PathRequest): PathResult {
    const distance = (a: Vector) => {
        const dx = Math.abs(a.x - goal.x);
        const dy = Math.abs(a.y - goal.y);
        return diagonals ? Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy) : dx + dy;
    };
    const width = bounds.right - bounds.left + 1;
    const key = (cell: Vector) => (cell.y - bounds.top) * width + (cell.x - bounds.left);
    const free = (cell: Vector) =>
        cell.x >= bounds.left &&
        cell.x <= bounds.right &&
        cell.y >= bounds.top &&
        cell.y <= bounds.bottom &&
        isFree(cell);

    let order = 0;
    const first: Node = { ...start, cost: 0, score: distance(start), order: order++ };
    const open = new Heap();
    open.push(first);
    const costs = new Map<number, number>([[key(start), 0]]);
    const closed = new Set<number>();
    let nearest = first;

    for (let node = open.pop(); node; node = open.pop()) {
        const nodeKey = key(node);
        if (closed.has(nodeKey)) {
            continue;
        }
        closed.add(nodeKey);
        if (node.x === goal.x && node.y === goal.y) {
            return { cells: unwind(node), reachesGoal: true };
        }
        if (distance(node) < distance(nearest)) {
            nearest = node;
        }
        for (const step of diagonals ? [...STRAIGHT, ...DIAGONAL] : STRAIGHT) {
            const next = { x: node.x + step.x, y: node.y + step.y };
            const isDiagonal = step.x !== 0 && step.y !== 0;
            if (!free(next) || closed.has(key(next))) {
                continue;
            }
            // Never cut a corner.
            if (isDiagonal && !(free({ x: next.x, y: node.y }) && free({ x: node.x, y: next.y }))) {
                continue;
            }
            const cost = node.cost + (isDiagonal ? Math.SQRT2 : 1);
            const known = costs.get(key(next));
            if (known !== undefined && known <= cost) {
                continue;
            }
            costs.set(key(next), cost);
            open.push({
                ...next,
                cost,
                score: cost + distance(next),
                order: order++,
                parent: node,
            });
        }
    }
    return { cells: unwind(nearest), reachesGoal: false };
}

function unwind(last: Node): Vector[] {
    const cells: Vector[] = [];
    for (let node: Node | undefined = last; node?.parent; node = node.parent) {
        cells.unshift({ x: node.x, y: node.y });
    }
    return cells;
}

function isBefore(a: Node, b: Node) {
    return a.score < b.score || (a.score === b.score && a.order < b.order);
}

/** A binary heap. */
class Heap {
    private readonly nodes: Node[] = [];

    push(node: Node) {
        const { nodes } = this;
        let index = nodes.push(node) - 1;
        while (index > 0) {
            const parent = (index - 1) >> 1;
            if (!isBefore(node, nodes[parent])) {
                break;
            }
            nodes[index] = nodes[parent];
            index = parent;
        }
        nodes[index] = node;
    }

    pop(): Node | undefined {
        const { nodes } = this;
        const first = nodes[0];
        const last = nodes.pop();
        if (!last || nodes.length === 0) {
            return first;
        }
        let index = 0;
        for (;;) {
            let child = index * 2 + 1;
            if (child >= nodes.length) {
                break;
            }
            if (child + 1 < nodes.length && isBefore(nodes[child + 1], nodes[child])) {
                child++;
            }
            if (!isBefore(nodes[child], last)) {
                break;
            }
            nodes[index] = nodes[child];
            index = child;
        }
        nodes[index] = last;
        return first;
    }
}
