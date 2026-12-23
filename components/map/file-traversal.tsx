"use client";

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { ParsedFile } from "@/parser/types.mts";
import type { FileDetails } from "@/graph/details.mts";
import { walkGraph } from "@/graph/traversal.mts";
import type { GraphIndex, WalkDirection } from "@/graph/traversal.mts";

export function FileTraversal({ path, graph, byFile, renderFile }: {
  path: string;
  graph: GraphIndex;
  byFile: ReadonlyMap<string, FileDetails>;
  renderFile: (file: ParsedFile) => ReactNode;
}) {
  const [direction, setDirection] = useState<WalkDirection | null>(null);
  const [depth, setDepth] = useState(2);
  const results = useMemo(() => direction ? walkGraph(graph, path, direction, depth) : [], [graph, path, direction, depth]);
  return <section className="detail-section" aria-label="Transitive connections">
    <div className="traversal-controls">
      <button type="button" aria-pressed={direction === "incoming"} onClick={() => setDirection("incoming")}>Blast radius</button>
      <button type="button" aria-pressed={direction === "outgoing"} onClick={() => setDirection("outgoing")}>Dependency chain</button>
    </div>
    {direction && <>
      <label className="traversal-depth">Depth limit <select value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
        {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} {value === 1 ? "level" : "levels"}</option>)}
      </select></label>
      <h3>{direction === "incoming" ? "Blast radius" : "Dependency chain"}<span className="detail-count">{results.length}</span></h3>
      <p className="detail-note">{direction === "incoming" ? "Files that transitively import this file." : "Files this file transitively imports."} Up to {depth} levels; each file appears once.</p>
      <p className="visually-hidden" role="status">{results.length} files within {depth} levels.</p>
      {results.length ? <ul className="detail-file-list">{results.map((entry) => {
        const file = byFile.get(entry.path)?.file;
        if (!file) throw new Error(`Walk returned an unknown file: ${entry.path}`);
        return <li key={entry.path} className="traversal-result">{renderFile(file)}<span className="detail-count" title="Shortest import distance">{entry.depth} {entry.depth === 1 ? "hop" : "hops"}</span></li>;
      })}</ul> : <p className="detail-note">No files reached within this depth limit.</p>}
    </>}
  </section>;
}
