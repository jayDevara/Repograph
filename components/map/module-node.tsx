"use client";

import { Handle, Position, useUpdateNodeInternals } from "@xyflow/react";
import type { Node, NodeProps } from "@xyflow/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import { fileListWindow, rowHeight, rowPortTop } from "@/graph/scroll.mts";
import type { ModuleView } from "@/graph/scene.mts";
import { sameTarget } from "@/graph/state.mts";
import { highlightHandlers, useMapInteraction } from "./interaction";

export type ModuleNodeType = Node<{ folder: ModuleView }, "module">;
const contentId = (id: string) => `module-files-${encodeURIComponent(id)}`;

function Ports({ name, top }: { name?: string; top: number }) {
  return <>
    <Handle id={name ? `in:${name}` : "in"} type="target" position={Position.Left} style={{ top }} isConnectable={false} aria-hidden="true" tabIndex={-1} />
    <Handle id={name ? `out:${name}` : "out"} type="source" position={Position.Right} style={{ top }} isConnectable={false} aria-hidden="true" tabIndex={-1} />
  </>;
}

export function ModuleNode({ id, data }: NodeProps<ModuleNodeType>) {
  const folder = data.folder;
  const { state, send, hasSelection, relatedFiles, relatedModules, categoryMatches, descriptions, ensureVisible } = useMapInteraction();
  const header = useRef<HTMLButtonElement>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const visible = fileListWindow(folder.files.length, scrollTop);
  const highlight = (state.pointerHighlight ?? state.focusHighlight)?.target ?? null;
  const highlightedPath = highlight?.kind === "file" ? highlight.path : null;
  const moduleHighlighted = sameTarget(highlight, { kind: "module", id }) || (!folder.expanded && folder.files.some((file) => file.path === highlightedPath));
  const selectedPath = state.selection?.kind === "file" ? state.selection.path : null;
  const updateInternals = useUpdateNodeInternals();
  useLayoutEffect(() => {
    updateInternals(id);
  }, [id, folder.expanded, folder.width, folder.headerHeight, visible.offset, updateInternals]);

  useLayoutEffect(() => {
    if (!state.revealRevision || !selectedPath || !folder.expanded || !scroller.current) return;
    const index = folder.files.findIndex((file) => file.path === selectedPath);
    if (index < 0) return;
    const area = scroller.current;
    const top = index * rowHeight;
    if (top < area.scrollTop) area.scrollTop = top;
    else if (top + rowHeight > area.scrollTop + area.clientHeight) area.scrollTop = top + rowHeight - area.clientHeight;
    setScrollTop(area.scrollTop);
  }, [state.revealRevision, selectedPath, folder.expanded, folder.files]);

  const isSelected = state.selection?.kind === "module" && state.selection.id === id;
  const matchCount = categoryMatches === null ? null : folder.files.filter((file) => categoryMatches.has(file.path)).length;
  const dimmed = matchCount === null ? hasSelection && !relatedModules.has(id) : matchCount === 0;
  const rowDimmed = (path: string) => categoryMatches === null ? hasSelection && !relatedFiles.has(path) : !categoryMatches.has(path);
  const aboveRelated = folder.rows.slice(0, visible.first).some(({ file }) => !rowDimmed(file.path));
  const belowRelated = folder.rows.slice(visible.end).some(({ file }) => !rowDimmed(file.path));

  function toggleFolder() {
    if (scroller.current) scroller.current.scrollTop = 0;
    setScrollTop(0);
    send({ type: "folder.toggle", id });
  }

  function onFocus(event: FocusEvent<HTMLElement>) {
    const area = scroller.current;
    const index = event.target.dataset.rowIndex;
    if (area && index !== undefined) {
      const top = Number(index) * rowHeight;
      if (top < area.scrollTop) area.scrollTop = top;
      else if (top + rowHeight > area.scrollTop + area.clientHeight) area.scrollTop = top + rowHeight - area.clientHeight;
      setScrollTop(area.scrollTop);
    }
    ensureVisible(event, folder);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (hasSelection) send({ type: "selection.clear" });
    else if (folder.expanded) {
      toggleFolder();
      header.current?.focus({ preventScroll: true });
    }
  }

  return (
    <div className="module-card" data-dimmed={dimmed} data-selected={isSelected} data-highlighted={moduleHighlighted} onKeyDown={onKeyDown} onFocusCapture={onFocus}>
      <button
        ref={header} type="button" className="module-toggle nodrag nopan"
        style={{ minHeight: folder.headerHeight }}
        aria-expanded={folder.expanded} aria-controls={contentId(id)} aria-pressed={isSelected} data-dimmed={dimmed}
        aria-label={`${folder.label}, folder ${id}, ${folder.files.length} files, fan-in ${folder.fanIn}, fan-out ${folder.fanOut}${matchCount === null ? "" : `, ${matchCount} category matches`}`}
        title={`${id}\n${folder.files.length} files · ${folder.fanIn} incoming files · ${folder.fanOut} outgoing files\nFolded height represents incoming dependants outside this folder.`}
        {...highlightHandlers(send, "map", { kind: "module", id })}
        onClick={toggleFolder}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && folder.expanded) {
            event.preventDefault();
            rows.current[visible.first]?.focus({ preventScroll: true });
          }
        }}
      >
        <span className="module-title">
          <svg className="folder-disclosure" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d={folder.expanded ? "M2 4l4 4 4-4" : "M4 2l4 4-4 4"} stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <bdi className="map-path">{folder.label}</bdi>
        </span>
        <span className="module-metrics" aria-hidden="true">
          <span title={matchCount === null ? undefined : `${matchCount} category matches / ${folder.files.length} files`}>{matchCount === null ? `${folder.files.length} files` : `${matchCount}/${folder.files.length} match`}</span>
          <span className="direction-in">←{folder.fanIn}</span>
          <span className="direction-out">{folder.fanOut}→</span>
        </span>
      </button>
      <div id={contentId(id)} hidden={!folder.expanded} role="group" aria-label={`Files in ${id}`}>
        {visible.summaryHeight > 0 && <div className="module-overflow-entry" data-dimmed={!aboveRelated} data-highlighted={folder.rows.slice(0, visible.first).some(({ file }) => file.path === highlightedPath)}>
          <div className="module-overflow" style={{ minHeight: visible.summaryHeight }} title="Connections here belong to files scrolled above the list.">{visible.above} files above</div>
        </div>}
        <div ref={scroller} className="module-file-scroll nowheel nopan nodrag" style={{ height: visible.height }}
          role="region" aria-label={`Scrollable files in ${id}`} tabIndex={visible.summaryHeight > 0 ? 0 : undefined}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
        {folder.rows.map(({ file, label }, index) => {
          const selected = state.selection?.kind === "file" && state.selection.path === file.path;
          const descriptionId = `file-description-${encodeURIComponent(file.path)}`;
          return (
            <div key={file.path} className="file-entry" data-dimmed={rowDimmed(file.path)} data-highlighted={file.path === highlightedPath}>
              <button
                ref={(element) => { rows.current[index] = element; }}
                type="button" className="file-row nodrag nopan" style={{ minHeight: rowHeight }}
                aria-pressed={selected} data-row-index={index}
                aria-label={`${label}, ${file.path}, ${file.language === "typescript" ? "TypeScript" : "JavaScript"}, fan-in ${file.fanIn}, fan-out ${file.fanOut}`}
                aria-describedby={descriptionId} title={file.path}
                {...highlightHandlers(send, "map", { kind: "file", path: file.path })}
                onClick={() => send({ type: "file.select", path: file.path })}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    if (event.key === "ArrowUp" && index === 0) header.current?.focus({ preventScroll: true });
                    else rows.current[index + (event.key === "ArrowDown" ? 1 : -1)]?.focus({ preventScroll: true });
                  } else if (event.key === "Home" || event.key === "End") {
                    event.preventDefault();
                    rows.current[event.key === "Home" ? 0 : folder.rows.length - 1]?.focus({ preventScroll: true });
                  }
                }}
              >
                <span className={`category-swatch category-${file.language}`} aria-hidden="true" />
                <bdi className="map-path file-label">{label}</bdi>
                <span className="file-fan-in direction-in" aria-hidden="true" title={`${file.fanIn} incoming dependants`}>←{file.fanIn}</span>
                <span className="file-fan-out direction-out" aria-hidden="true" title={`${file.fanOut} outgoing dependencies`}>{file.fanOut}→</span>
              </button>
              <span id={descriptionId} className="visually-hidden">{descriptions.get(file.path)}</span>
            </div>
          );
        })}
        </div>
        {visible.summaryHeight > 0 && <div className="module-overflow-entry" data-dimmed={!belowRelated} data-highlighted={folder.rows.slice(visible.end).some(({ file }) => file.path === highlightedPath)}>
          <div className="module-overflow" style={{ minHeight: visible.summaryHeight }} title="Connections here belong to files scrolled below the list.">
            {visible.below} more files below
          </div>
        </div>}
      </div>
      {folder.expanded && folder.rows.map(({ file }, index) => <div key={file.path} className="module-row-ports" data-dimmed={rowDimmed(file.path)}>
        <Ports name={file.path} top={rowPortTop(index, folder.files.length, visible.offset, folder.headerHeight)} />
      </div>)}
      {!folder.expanded && <div className="module-ports" data-dimmed={dimmed}><Ports top={folder.headerHeight / 2} /></div>}
    </div>
  );
}
