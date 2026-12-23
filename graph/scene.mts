import { Graph, layout } from "@dagrejs/dagre";
import type { EdgeLabel, GraphLabel, NodeLabel } from "@dagrejs/dagre";
import type { Edge, ParsedFile } from "../parser/types.mts";
import { comparePaths, shortestLabels } from "./fold.mts";
import type { FoldedGraph, FoldedModule } from "./fold.mts";
import { fileListWindow } from "./scroll.mts";
import type { MapState, Selection } from "./state.mts";

export interface ModuleView extends FoldedModule {
  label: string;
  expanded: boolean;
  rows: readonly { file: ParsedFile; label: string }[];
  headerHeight: number;
  width: number;
  height: number;
  x: number;
  y: number;
}
export interface DisplayedEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
  targetHandle: string;
  imports: readonly Edge[];
}
export interface Scene {
  modules: readonly ModuleView[];
  edges: readonly DisplayedEdge[];
  bounds: { x: number; y: number; width: number; height: number };
}

export function foldedHeight(fanIn: number): number {
  return 64 + Math.round(14 * Math.log2(1 + fanIn));
}

// Two text lines, a 4px gap and 8px padding on each side. Expanded headers
// stay compact; only folded nodes encode fan-in through their height.
export const expandedHeaderHeight = 56;

function endpoint(folder: ModuleView, path: string, direction: "in" | "out"): string {
  if (!folder.expanded) return direction;
  return `${direction}:${path}`;
}

function componentLayout(modules: readonly ModuleView[], edges: readonly DisplayedEdge[], direction: "LR" | "TB") {
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>();
  graph.setGraph({ rankdir: direction, ranker: "tight-tree", nodesep: 24, ranksep: 48, edgesep: 12, marginx: 0, marginy: 0 });
  for (const folder of modules) graph.setNode(folder.id, { width: folder.width, height: folder.height });
  for (const edge of edges) {
    if (edge.source !== edge.target) graph.setEdge(edge.source, edge.target, { weight: edge.imports.length });
  }
  layout(graph);
  const positions = new Map<string, { x: number; y: number }>();
  let width = 0;
  let height = 0;
  for (const folder of modules) {
    const node = graph.node(folder.id);
    if (node.x === undefined || node.y === undefined) throw new Error(`Layout omitted ${folder.id}`);
    const x = node.x - folder.width / 2;
    const y = node.y - folder.height / 2;
    positions.set(folder.id, { x, y });
    width = Math.max(width, x + folder.width);
    height = Math.max(height, y + folder.height);
  }
  return { positions, width, height };
}

function positionModules(modules: readonly ModuleView[], edges: readonly DisplayedEdge[]): ModuleView[] {
  const neighbours = new Map(modules.map((folder) => [folder.id, new Set<string>()]));
  for (const edge of edges) {
    neighbours.get(edge.source)?.add(edge.target);
    neighbours.get(edge.target)?.add(edge.source);
  }
  const visited = new Set<string>();
  const components: ModuleView[][] = [];
  const byId = new Map(modules.map((folder) => [folder.id, folder]));
  for (const folder of modules) {
    if (visited.has(folder.id)) continue;
    const pending = [folder.id];
    const component: ModuleView[] = [];
    while (pending.length) {
      const id = pending.pop();
      if (id === undefined || visited.has(id)) continue;
      visited.add(id);
      const entry = byId.get(id);
      if (!entry) throw new Error(`Missing layout node: ${id}`);
      component.push(entry);
      pending.push(...[...(neighbours.get(id) ?? [])].sort(comparePaths));
    }
    components.push(component.sort((a, b) => comparePaths(a.id, b.id)));
  }
  const packed = components.map((members) => {
    const ids = new Set(members.map((member) => member.id));
    const connections = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target));
    const horizontal = componentLayout(members, connections, "LR");
    const vertical = componentLayout(members, connections, "TB");
    const cost = (value: typeof horizontal) => Math.max(value.width / 900, value.height / 560);
    const result = cost(horizontal) <= cost(vertical) ? horizontal : vertical;
    return { members, ...result };
  }).sort((a, b) => b.width * b.height - a.width * a.height || comparePaths(a.members[0].id, b.members[0].id));

  // Dagre would stack disconnected nodes in one rank. Pack independently laid
  // out components instead; no packing line represents a dependency.
  const gap = 36;
  const area = packed.reduce((total, component) => total + (component.width + gap) * (component.height + gap), 0);
  const packingWidth = Math.max(0, ...packed.map((component) => component.width), Math.sqrt(area * 1.5));
  const placed: { x: number; y: number; width: number; height: number }[] = [];
  const positioned: ModuleView[] = [];
  for (const component of packed) {
    const candidates = [0, ...placed.map((box) => box.x + box.width + gap)]
      .filter((candidate) => candidate + component.width <= packingWidth);
    let position = { x: 0, y: Infinity };
    for (const x of candidates) {
      let y = 0;
      for (;;) {
        const overlaps = placed.filter((box) => x < box.x + box.width + gap && x + component.width + gap > box.x
          && y < box.y + box.height + gap && y + component.height + gap > box.y);
        if (!overlaps.length) break;
        y = Math.max(...overlaps.map((box) => box.y + box.height + gap));
      }
      if (y < position.y || (y === position.y && x < position.x)) position = { x, y };
    }
    const { x, y } = position;
    placed.push({ x, y, width: component.width, height: component.height });
    for (const folder of component.members) {
      const position = component.positions.get(folder.id);
      if (!position) throw new Error(`Missing component position for ${folder.id}`);
      positioned.push({ ...folder, x: x + position.x, y: y + position.y });
    }
  }
  return positioned.sort((a, b) => comparePaths(a.id, b.id));
}

export function createScene(graph: FoldedGraph, edges: readonly Edge[], expanded: MapState["expanded"]): Scene {
  const visiblePaths = graph.modules.flatMap((folder) => [folder.id, ...(expanded.has(folder.id)
    ? folder.files.map((file) => file.path) : [])]);
  const labels = shortestLabels(visiblePaths);
  const modules: ModuleView[] = graph.modules.map((folder) => {
    const isExpanded = expanded.has(folder.id);
    const rows = isExpanded ? folder.files.map((file) => ({ file, label: labels.get(file.path) ?? file.path })) : [];
    const label = labels.get(folder.id) ?? folder.id;
    const headerHeight = isExpanded ? expandedHeaderHeight : foldedHeight(folder.fanIn);
    const window = fileListWindow(folder.files.length, 0);
    return {
      ...folder, label, expanded: isExpanded, rows, headerHeight,
      // Reserve the swatch, two aligned direction columns and native scrollbar.
      width: Math.ceil(Math.max(156, label.length * 7.3 + 42, ...rows.map((row) => row.label.length * 7.3 + 140))),
      height: 2 + headerHeight + (isExpanded ? window.height + 2 * window.summaryHeight : 0),
      x: 0, y: 0,
    };
  });
  const byId = new Map(modules.map((folder) => [folder.id, folder]));
  const grouped = new Map<string, { source: string; target: string; sourceHandle: string; targetHandle: string; imports: Edge[] }>();
  for (const edge of edges) {
    const sourceId = graph.moduleByFile.get(edge.source);
    const targetId = graph.moduleByFile.get(edge.target);
    const source = sourceId === undefined ? undefined : byId.get(sourceId);
    const target = targetId === undefined ? undefined : byId.get(targetId);
    if (!source || !target) throw new Error(`Cannot display edge: ${edge.source} -> ${edge.target}`);
    // Internal edges become visible when their containing module is opened.
    if (source.id === target.id && !source.expanded) continue;
    const sourceHandle = endpoint(source, edge.source, "out");
    const targetHandle = endpoint(target, edge.target, "in");
    const id = JSON.stringify([source.id, sourceHandle, target.id, targetHandle]);
    const group = grouped.get(id);
    if (group) group.imports.push(edge);
    else grouped.set(id, { source: source.id, target: target.id, sourceHandle, targetHandle, imports: [edge] });
  }
  const displayed = [...grouped].sort(([a], [b]) => comparePaths(a, b)).map(([id, entry]) => ({ id, ...entry }));
  const positioned = positionModules(modules, displayed);
  return {
    modules: positioned, edges: displayed,
    bounds: { x: 0, y: 0, width: Math.max(1, ...positioned.map((folder) => folder.x + folder.width)), height: Math.max(1, ...positioned.map((folder) => folder.y + folder.height)) },
  };
}

export interface SelectionContext {
  hasSelection: boolean;
  selectedFiles: ReadonlySet<string>;
  relatedFiles: ReadonlySet<string>;
  relatedModules: ReadonlySet<string>;
}

export function selectionContext(graph: FoldedGraph, edges: readonly Edge[], selection: Selection): SelectionContext {
  const selectedFiles = new Set(selection?.kind === "file" ? [selection.path]
    : selection?.kind === "module" ? graph.modules.find((folder) => folder.id === selection.id)?.files.map((file) => file.path) : []);
  const relatedFiles = new Set(selectedFiles);
  for (const edge of edges) {
    if (selectedFiles.has(edge.source) || selectedFiles.has(edge.target)) {
      relatedFiles.add(edge.source);
      relatedFiles.add(edge.target);
    }
  }
  const relatedModules = new Set<string>();
  for (const path of relatedFiles) {
    const id = graph.moduleByFile.get(path);
    if (id !== undefined) relatedModules.add(id);
  }
  return { hasSelection: selection !== null, selectedFiles, relatedFiles, relatedModules };
}

export function edgeSelection(context: SelectionContext, imports: readonly Edge[]) {
  const incoming = imports.some((entry) => context.selectedFiles.has(entry.target));
  const outgoing = imports.some((entry) => context.selectedFiles.has(entry.source));
  const direction = incoming && outgoing ? "both" : incoming ? "in" : outgoing ? "out" : "neutral";
  return { direction, dimmed: context.hasSelection && !incoming && !outgoing };
}
