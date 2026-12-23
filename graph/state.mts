import type { FoldedGraph } from "./fold.mts";

export type Selection = { kind: "module"; id: string } | { kind: "file"; path: string } | null;
export type DetailTab = "structure" | "explanation";
export interface Highlight { origin: "map" | "pane"; target: NonNullable<Selection> }
export interface MapState {
  expanded: ReadonlySet<string>;
  selection: Selection;
  layoutRevision: number;
  refit: boolean;
  announcement: string;
  detailTab: DetailTab;
  pointerHighlight: Highlight | null;
  focusHighlight: Highlight | null;
  revealRevision: number;
}
export type MapEvent =
  | { type: "folder.toggle"; id: string }
  | { type: "folder.reveal"; id: string }
  | { type: "file.select"; path: string }
  | { type: "file.reveal"; path: string }
  | { type: "tab.select"; tab: DetailTab }
  | { type: "highlight.enter" | "highlight.leave"; channel: "pointerHighlight" | "focusHighlight"; highlight: Highlight }
  | { type: "selection.clear" };

export const initialMapState: MapState = {
  expanded: new Set(), selection: null,
  layoutRevision: 0, refit: true, announcement: "",
  detailTab: "structure", pointerHighlight: null, focusHighlight: null, revealRevision: 0,
};

export function sameTarget(a: Selection, b: Selection): boolean {
  if (!a || !b) return a === b;
  return a.kind === "file" && b.kind === "file" ? a.path === b.path
    : a.kind === "module" && b.kind === "module" && a.id === b.id;
}

export function transition(graph: FoldedGraph, state: MapState, event: MapEvent): MapState {
  switch (event.type) {
    case "folder.reveal": {
      if (!graph.modules.some((entry) => entry.id === event.id)) return state;
      return { ...state, selection: { kind: "module", id: event.id },
        revealRevision: state.revealRevision + 1, pointerHighlight: null, focusHighlight: null,
        announcement: `${event.id} selected. Its direct connections are highlighted.` };
    }
    case "folder.toggle": {
      const folder = graph.modules.find((entry) => entry.id === event.id);
      if (!folder) return state;
      const expanded = new Set(state.expanded);
      const opening = !expanded.has(event.id);
      if (opening) expanded.add(event.id);
      else expanded.delete(event.id);
      return {
        ...state, expanded, selection: { kind: "module", id: event.id }, pointerHighlight: null, focusHighlight: null,
        layoutRevision: state.layoutRevision + 1, refit: opening,
        announcement: `${event.id} selected and ${opening ? "opened" : "closed"}. ${folder.files.length} files. Its direct connections are highlighted.`,
      };
    }
    case "file.select":
    case "file.reveal": {
      const id = graph.moduleByFile.get(event.path);
      const folder = graph.modules.find((entry) => entry.id === id);
      if (!id || !folder || (event.type === "file.select" && !state.expanded.has(id))) return state;
      const opening = !state.expanded.has(id);
      return { ...state, selection: { kind: "file", path: event.path },
        expanded: opening ? new Set([...state.expanded, id]) : state.expanded,
        layoutRevision: state.layoutRevision + (opening ? 1 : 0), refit: false,
        revealRevision: state.revealRevision + (event.type === "file.reveal" ? 1 : 0),
        pointerHighlight: null, focusHighlight: null,
        announcement: `${event.path} selected. Its direct dependencies and dependants are highlighted.` };
    }
    case "tab.select":
      return { ...state, detailTab: event.tab, pointerHighlight: null, focusHighlight: null };
    case "highlight.enter": {
      const target = event.highlight.target;
      const valid = target.kind === "file" ? graph.moduleByFile.has(target.path) : graph.modules.some((folder) => folder.id === target.id);
      return valid ? { ...state, [event.channel]: event.highlight } : state;
    }
    case "highlight.leave": {
      const current = state[event.channel];
      // A late leave from the previous surface must not erase a newer enter.
      return current?.origin === event.highlight.origin && sameTarget(current.target, event.highlight.target)
        ? { ...state, [event.channel]: null } : state;
    }
    case "selection.clear":
      return state.selection ? { ...state, selection: null, pointerHighlight: null, focusHighlight: null,
        announcement: "Selection cleared. Repository summary shown. All dependencies are shown." } : state;
  }
}
