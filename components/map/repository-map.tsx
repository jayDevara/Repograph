"use client";

import { MarkerType, Panel, ReactFlow, ReactFlowProvider, getViewportForBounds, useReactFlow, useViewport } from "@xyflow/react";
import type { EdgeTypes, NodeTypes } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { FocusEvent, ReactNode } from "react";
import type { Edge, FileRole, ParsedFile, Route } from "@/parser/types.mts";
import { foldModules } from "@/graph/fold.mts";
import { createScene, edgeSelection, selectionContext } from "@/graph/scene.mts";
import type { ModuleView } from "@/graph/scene.mts";
import { initialMapState, transition } from "@/graph/state.mts";
import { repositoryDetails } from "@/graph/details.mts";
import { repositoryInsights } from "@/graph/insights.mts";
import { effectiveRoles, filesByRole } from "@/graph/roles.mts";
import { repositorySummary } from "@/graph/queries.mts";
import { CategoryRail } from "./category-rail";
import { DetailPane } from "./detail-pane";
import { DependencyEdge } from "./dependency-edge";
import type { DependencyEdgeType } from "./dependency-edge";
import { MapInteractionContext } from "./interaction";
import { ModuleNode } from "./module-node";
import { RouteTable } from "./route-table";
import type { ModuleNodeType } from "./module-node";
import "@xyflow/react/dist/style.css";
import "./map.css";
import "./shell.css";

const nodeTypes: NodeTypes = { "module": ModuleNode };
const edgeTypes: EdgeTypes = { dependency: DependencyEdge };
const minZoom = .05;

interface RepositoryMapProps { analysisId: string; runId: string; tracing: string; inferredRoles: readonly FileRole[]; files: readonly ParsedFile[]; edges: readonly Edge[]; adapter: string; roles: readonly FileRole[]; routes: readonly Route[]; repositoryName: string; repositoryUrl: string; commit: string; children?: ReactNode }

function ViewportControls({ fit }: { fit: () => void }) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const panMenu = useRef<HTMLDetailsElement>(null);
  function pan(x: number, y: number) {
    const viewport = flow.getViewport();
    void flow.setViewport({ ...viewport, x: viewport.x + x, y: viewport.y + y }, { duration: 0 });
  }
  return (
    <Panel position="bottom-center" className="map-navigation" role="group" aria-label="Map viewport controls">
      <button type="button" aria-label="Zoom out" disabled={zoom <= minZoom} onClick={() => { void flow.zoomOut({ duration: 0 }); }}>−</button>
      <span className="map-zoom" aria-label={`Zoom ${Math.round(zoom * 100)} percent`}>{Math.round(zoom * 100)}%</span>
      <button type="button" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => { void flow.zoomIn({ duration: 0 }); }}>+</button>
      <button type="button" onClick={fit}>Fit map</button>
      <details ref={panMenu} className="map-pan-menu" onKeyDown={(event) => {
        if (event.key === "Escape" && panMenu.current) {
          event.stopPropagation();
          panMenu.current.open = false;
          panMenu.current.querySelector("summary")?.focus();
        }
      }}>
        <summary>Pan</summary>
        <div className="map-pan-buttons">
          <button type="button" onClick={() => pan(120, 0)}>Left</button>
          <button type="button" onClick={() => pan(0, 120)}>Up</button>
          <button type="button" onClick={() => pan(0, -120)}>Down</button>
          <button type="button" onClick={() => pan(-120, 0)}>Right</button>
        </div>
      </details>
    </Panel>
  );
}

function MapCanvas({ analysisId, runId, tracing, inferredRoles, files, edges, adapter, roles: conventionRoles, routes, repositoryName, repositoryUrl, commit, children }: RepositoryMapProps) {
  const [inferred, setInferred] = useState(() => new Map(inferredRoles.map((entry) => [entry.file, entry.role])));
  const roles = useMemo(() => effectiveRoles(files, conventionRoles, [...inferred].map(([file, role]) => ({ file, role }))), [files, conventionRoles, inferred]);
  const graph = useMemo(() => foldModules(files, edges), [files, edges]);
  const [state, send] = useReducer((current: typeof initialMapState, event: Parameters<typeof transition>[2]) => transition(graph, current, event), initialMapState);
  const scene = useMemo(() => createScene(graph, edges, state.expanded), [graph, edges, state.expanded]);
  const context = useMemo(() => selectionContext(graph, edges, state.selection), [graph, edges, state.selection]);
  const details = useMemo(() => repositoryDetails(files, edges), [files, edges]);
  const summary = useMemo(() => repositorySummary(files, edges, conventionRoles), [files, edges, conventionRoles]);
  const insights = useMemo(() => repositoryInsights(files, edges), [files, edges]);
  const [category, setCategory] = useState<string | null>(null);
  const categoryMatches = useMemo(() => category === null ? null : new Set(filesByRole(files, roles, category).map((entry) => entry.path)), [files, roles, category]);
  const canvas = useRef<HTMLDivElement>(null);
  const appliedRevision = useRef(-1);
  const appliedReveal = useRef(0);
  const flow = useReactFlow<ModuleNodeType, DependencyEdgeType>();

  const fit = useCallback((maxZoom: number) => {
    const element = canvas.current;
    if (!element || !element.clientWidth || !element.clientHeight) return;
    const viewport = getViewportForBounds(scene.bounds, element.clientWidth, element.clientHeight, minZoom, maxZoom, .12);
    void flow.setViewport(viewport, { duration: 0 });
  }, [flow, scene.bounds]);

  useEffect(() => {
    if (!flow.viewportInitialized || appliedRevision.current === state.layoutRevision) return;
    const initial = appliedRevision.current === -1;
    appliedRevision.current = state.layoutRevision;
    // Fit against this render's explicit sizes and positions, never a previous
    // React Flow store snapshot. Expansion may only reduce zoom.
    if (initial || state.refit) fit(initial ? 1 : flow.getZoom());
  }, [fit, flow, state.layoutRevision, state.refit]);

  useEffect(() => {
    if (!flow.viewportInitialized || appliedReveal.current === state.revealRevision || !state.selection) return;
    const element = canvas.current;
    const moduleId = state.selection.kind === "file" ? graph.moduleByFile.get(state.selection.path) : state.selection.id;
    const folder = scene.modules.find((entry) => entry.id === moduleId);
    if (!element || !element.clientWidth || !element.clientHeight || !folder) return;
    appliedReveal.current = state.revealRevision;
    // Pane navigation reveals the target at the current zoom, reducing it only
    // when its panel cannot fit. It never zooms into a file automatically.
    const viewport = getViewportForBounds(folder, element.clientWidth, element.clientHeight, minZoom, flow.getZoom(), .12);
    void flow.setViewport(viewport, { duration: 0 });
  }, [flow, graph, scene.modules, state.revealRevision, state.selection]);

  const ensureVisible = useCallback((event: FocusEvent<HTMLElement>, folder: ModuleView) => {
    const element = canvas.current;
    if (!element || !event.target.matches(":focus-visible")) return;
    const bounds = element.getBoundingClientRect();
    const target = event.target.getBoundingClientRect();
    if (target.left >= bounds.left + 8 && target.right <= bounds.right - 8 && target.top >= bounds.top + 8 && target.bottom <= bounds.bottom - 48) return;
    void flow.setCenter(folder.x + folder.width / 2, folder.y + folder.height / 2, { zoom: flow.getZoom(), duration: 0 });
  }, [flow]);

  const descriptions = useMemo(() => {
    return new Map([...details.byFile].map(([path, value]) => [path, `Imports: ${value.dependencies.map((file) => file.path).join(", ") || "none"}. Imported by: ${value.dependents.map((file) => file.path).join(", ") || "none"}.`]));
  }, [details]);

  const nodes: ModuleNodeType[] = useMemo(() => scene.modules.map((folder) => ({
    id: folder.id, type: "module", position: { x: folder.x, y: folder.y },
    width: folder.width, height: folder.height, data: { folder },
    style: { width: folder.width, height: folder.height, pointerEvents: "all" },
    draggable: false, selectable: false, deletable: false, focusable: false,
    // Panels cover every connection, including highlighted connections.
    zIndex: 2,
    ariaRole: "group", ariaLabel: `Folder ${folder.id}`,
  })), [scene.modules]);

  const displayedEdges: DependencyEdgeType[] = useMemo(() => scene.edges.map((edge) => {
    const emphasis = edgeSelection(context, edge.imports);
    const { direction } = emphasis;
    // A category takes precedence over selection dimming, retaining every match.
    const dimmed = categoryMatches === null ? emphasis.dimmed
      : !edge.imports.some((entry) => categoryMatches.has(entry.source) && categoryMatches.has(entry.target));
    const highlighted = direction !== "neutral";
    const color = `var(--edge-${direction})`;
    const source = scene.modules.find((folder) => folder.id === edge.source);
    const description = edge.imports.map((entry) => `${entry.source} → ${entry.target} (${entry.kind})`).join("; ");
    return {
      id: edge.id, source: edge.source, target: edge.target, sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle,
      type: "dependency", animated: false, selectable: false, deletable: false, focusable: false,
      data: { loopBottom: source ? source.y + source.height : 0, description },
      ariaLabel: description,
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 12, height: 12 },
      style: { stroke: color, strokeWidth: highlighted ? 2 : 1, opacity: dimmed ? .1 : 1, strokeDasharray: direction === "out" ? "5 3" : direction === "both" ? "2 2" : undefined },
      zIndex: highlighted ? 1 : 0,
    };
  }), [scene, context, categoryMatches]);

  return (
    <MapInteractionContext value={{ state, send, ...context, categoryMatches, descriptions, ensureVisible }}>
      <CategoryRail adapter={adapter} roles={roles} category={category} select={setCategory}>{children}</CategoryRail>
      <section className="map-column" aria-labelledby="map-heading">
        <header className="map-toolbar">
          <h1 id="map-heading" className="shell-heading">Dependency map</h1>
          <span className="map-totals">{files.length} files · {edges.length} imports</span>
          <a className="map-repository map-path" href={repositoryUrl} target="_blank" rel="noopener noreferrer" title={`Parsed at ${commit}`}><bdi>{repositoryName}</bdi></a>
        </header>
        <div className="map-surface">
      <div ref={canvas} className="repository-map" onKeyDown={(event) => {
        if (event.key === "Escape") send({ type: "selection.clear" });
      }}>
        {files.length === 0 ? <div className="map-empty"><h2>No parsed source files</h2><p>This analysis has no parsed TypeScript or JavaScript files to display.</p><p>Commit <code>{commit}</code>.</p></div> : <ReactFlow<ModuleNodeType, DependencyEdgeType>
          id="repository-map" aria-label="Repository dependencies" aria-describedby="map-instructions"
          nodes={nodes} edges={displayedEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false}
          elementsSelectable={false} edgesReconnectable={false} deleteKeyCode={null}
          zIndexMode="manual"
          disableKeyboardA11y minZoom={minZoom} maxZoom={2}
          autoPanOnNodeFocus={false} zoomOnDoubleClick={false}
          onPaneClick={() => send({ type: "selection.clear" })}
        >
          <ViewportControls fit={() => fit(1)} />
        </ReactFlow>}
        <p id="map-instructions" className="visually-hidden">Tab moves between folders and file rows. Enter or Space opens and closes folders or selects a file. Scroll inside a folder to see more files. Arrow keys move through an open folder’s rows. Escape clears selection first; when no selection is active, it closes the focused folder. Clicking empty canvas also clears selection. Use the zoom, fit and pan buttons to move the map without dragging. Connections at the above and below summaries belong to files scrolled out of view.</p>
        <p role="status" className="visually-hidden" aria-atomic="true">{state.announcement}</p>
      </div>
        </div>
        <RouteTable routes={routes} repositoryUrl={repositoryUrl} commit={commit} openFile={(path) => send({ type: "file.reveal", path })} />
      </section>
      <DetailPane analysisId={analysisId} runId={runId} tracing={tracing} conventionRoles={conventionRoles}
        onRole={(file, role) => setInferred((current) => new Map(current).set(file, role))}
        repositoryName={repositoryName} adapter={adapter} roles={roles} routeCount={routes.length} files={files} summary={summary} graph={graph} details={details} insights={insights} />
    </MapInteractionContext>
  );
}

export function RepositoryMap(props: RepositoryMapProps) {
  return <ReactFlowProvider><MapCanvas {...props} /></ReactFlowProvider>;
}
