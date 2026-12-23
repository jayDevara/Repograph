"use client";

import type { ReactNode } from "react";
import type { ParsedFile } from "@/parser/types.mts";
import { insightSentences } from "@/graph/insights.mts";
import type { repositoryInsights } from "@/graph/insights.mts";
import type { FileDetails } from "@/graph/details.mts";

export function InsightsPanel({ insights, byFile, renderFile }: {
  insights: ReturnType<typeof repositoryInsights>;
  byFile: ReadonlyMap<string, FileDetails>;
  renderFile: (file: ParsedFile) => ReactNode;
}) {
  function fileGroup(kind: "unimported" | "importers" | "long", title: string) {
    return <section className="detail-section">
      <h3>{title}<span className="detail-count">{insights[kind].length}</span></h3>
      <p className="detail-note">{insightSentences[kind]}</p>
      {kind === "unimported" && <p className="detail-note">Possible framework entries and config files are excluded. This does not establish whether a file is unused.</p>}
      {kind === "importers" && <p className="detail-note">At least 5 distinct importers and above Q3 + 1.5 × IQR ({Number(insights.importerFence.toFixed(2))} in this repository).</p>}
      {insights[kind].length ? <ul className="detail-file-list">{insights[kind].map((file) => <li key={file.path}>
        {renderFile(file)}
        {kind !== "unimported" && <p className="insight-measure">{kind === "long" ? `${file.lineCount} lines` : `${insights.graph.incoming.get(file.path)?.size ?? 0} distinct importers`}</p>}
      </li>)}</ul> : <p className="detail-note">No matching files.</p>}
    </section>;
  }
  return <details className="insights-panel">
    <summary>Insights</summary>
    <div className="insights-body">
      {fileGroup("unimported", "Files nothing imports")}
      {fileGroup("importers", "Many importers")}
      <section className="detail-section">
        <h3>Import cycles<span className="detail-count">{insights.cycles.length}</span></h3>
        <p className="detail-note">{insightSentences.cycles}</p>
        <p className="detail-note">Closed import paths; the final file repeats the first. Paths may share files.</p>
        {insights.cycles.length ? <ol className="insight-cycles">{insights.cycles.map((cycle) => <li key={JSON.stringify(cycle)}>
          <ol className="detail-ranked-list">{cycle.map((path, index) => {
            const file = byFile.get(path)?.file;
            if (!file) throw new Error(`Cycle contains an unknown file: ${path}`);
            return <li key={`${index}:${path}`}>{renderFile(file)}</li>;
          })}</ol>
        </li>)}</ol> : <p className="detail-note">No resolved import cycles.</p>}
      </section>
      {fileGroup("long", "Long files")}
    </div>
  </details>;
}
