"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { FileRole, ParsedFile } from "@/parser/types.mts";
import { categoriesFor, frameworkLabel } from "@/adapters/taxonomy.mts";
import { fileKinds } from "@/graph/details.mts";
import type { repositoryDetails } from "@/graph/details.mts";
import type { FoldedGraph } from "@/graph/fold.mts";
import { sameTarget } from "@/graph/state.mts";
import type { DetailTab } from "@/graph/state.mts";
import type { repositoryInsights } from "@/graph/insights.mts";
import type { repositorySummary } from "@/graph/queries.mts";
import { genericRole } from "@/graph/roles.mts";
import { FileTraversal } from "./file-traversal";
import { InsightsPanel } from "./insights-panel";
import { highlightHandlers, useMapInteraction } from "./interaction";
import { explainSelection } from "@/app/actions/explain";
import { semanticCategories } from "@/lib/explanation-data.mts";
import type { ExplanationReply, ExplanationTarget } from "@/lib/explanation-data.mts";
import { RerunAnalysis } from "@/components/rerun-analysis";
import { ExplanationProse } from "./explanation-prose";
import "./detail-pane.css";

interface DetailPaneProps {
  analysisId: string;
  runId: string;
  tracing: string;
  conventionRoles: readonly FileRole[];
  onRole: (file: string, role: string) => void;
  repositoryName: string;
  adapter: string;
  roles: readonly FileRole[];
  routeCount: number;
  files: readonly ParsedFile[];
  summary: ReturnType<typeof repositorySummary>;
  graph: FoldedGraph;
  details: ReturnType<typeof repositoryDetails>;
  insights: ReturnType<typeof repositoryInsights>;
}

function Metrics({ children }: { children: ReactNode }) {
  return <dl className="detail-metrics">{children}</dl>;
}

function Metric({ label, value, direction }: { label: string; value: string | number; direction?: "in" | "out" }) {
  return <div><dt>{label}</dt><dd data-numeric={typeof value === "number"} data-direction={direction}>
    {direction === "in" && <span aria-hidden="true">←</span>}{value}{direction === "out" && <span aria-hidden="true">→</span>}
  </dd></div>;
}

function PathLabel({ path }: { path: string }) {
  const split = path.lastIndexOf("/") + 1;
  return <bdi className="detail-file-path"><span className="detail-file-directory">{path.slice(0, split)}</span><span className="detail-file-name">{path.slice(split)}</span></bdi>;
}

export function DetailPane({ analysisId, runId, tracing, conventionRoles, onRole, repositoryName, adapter, roles, routeCount, files, summary, graph, details, insights }: DetailPaneProps) {
  const { state, send } = useMapInteraction();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const explanationPanel = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const restoreFocus = useRef(false);
  const selection = state.selection;
  const [answers, setAnswers] = useState<Record<string, ExplanationReply>>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [pending, setPending] = useState<string | null>(null);
  const requestInFlight = useRef(false);
  const targetKey = selection ? JSON.stringify(selection) : "";
  const answer = answers[targetKey];
  const file = selection?.kind === "file" ? details.byFile.get(selection.path) : undefined;
  const folder = selection?.kind === "module" ? graph.modules.find((entry) => entry.id === selection.id) : undefined;
  const highlight = state.pointerHighlight ?? state.focusHighlight;
  const selectedTab = state.detailTab;
  const tabNames: readonly DetailTab[] = ["structure", "explanation"];
  const roleByFile = new Map(roles.map((entry) => [entry.file, entry.role]));
  const roleLabels = new Map([...categoriesFor(adapter), ...semanticCategories].map((entry) => [entry.id, entry.label]));
  const conventionByFile = new Map(conventionRoles.map((entry) => [entry.file, entry.role]));
  const explanationPaths = [...files.map((entry) => entry.path), ...graph.modules.map((entry) => entry.id)];
  const unidentified = (paths: readonly ParsedFile[]) => paths.filter((entry) => {
    const role = conventionByFile.get(entry.path);
    return genericRole(role);
  }).length;

  async function requestExplanation(target: ExplanationTarget) {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    const key = JSON.stringify(target);
    setErrors((current) => ({ ...current, [key]: undefined }));
    setPending(key);
    try {
      const reply = await explainSelection({ analysisId, runId, target });
      if (reply.ok) setAnswers((current) => ({ ...current, [key]: reply }));
      else setErrors((current) => ({ ...current, [key]: reply.error }));
      if (reply.ok && reply.value?.role && target.kind === "file") onRole(target.path, reply.value.role);
    } catch {
      setErrors((current) => ({ ...current, [key]: "Explain could not reach the server. Try again." }));
    } finally { requestInFlight.current = false; setPending(null); }
  }

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
    if (explanationPanel.current) explanationPanel.current.scrollTop = 0;
  }, [selection, selectedTab]);

  useLayoutEffect(() => {
    // A path action can remove its own row. Keep focus in the newly filled pane.
    if (restoreFocus.current) {
      restoreFocus.current = false;
      const destination = selection && selectedTab === "explanation" ? explanationPanel : panel;
      destination.current?.focus({ preventScroll: true });
    }
  }, [state.revealRevision, selection, selectedTab]);

  function fileButton(entry: ParsedFile, count?: { value: number; direction: "in" | "out" }) {
    const target = { kind: "file", path: entry.path } as const;
    // A folded node represents every file assigned to it, including merged folders.
    const highlighted = highlight?.target.kind === "module"
      ? graph.moduleByFile.get(entry.path) === highlight.target.id
      : sameTarget(highlight?.target ?? null, target);
    const countLabel = count ? `${count.value} ${count.direction === "in" ? "importers" : "dependencies"}` : "";
    return <button type="button" className="detail-file" data-highlighted={highlighted}
      aria-current={sameTarget(selection, target) ? "true" : undefined}
      aria-label={`${entry.path}, select on map${count ? `, ${countLabel}` : ""}`} {...highlightHandlers(send, "pane", target)}
      onClick={() => {
        restoreFocus.current = true;
        send({ type: "file.reveal", path: entry.path });
      }}><PathLabel path={entry.path} />{count && <span className="detail-file-count" data-direction={count.direction} title={countLabel} aria-hidden="true">
        {count.direction === "in" ? "←" : ""}{count.value}{count.direction === "out" ? "→" : ""}
      </span>}</button>;
  }

  function fileList(title: string, entries: readonly ParsedFile[], empty: string, direction?: "in" | "out") {
    return <section className="detail-section">
      <h3>{title} <span className={`detail-count${direction ? ` direction-${direction}` : ""}`}>{direction === "in" ? "←" : ""}{entries.length}{direction === "out" ? "→" : ""}</span></h3>
      {entries.length ? <ul className="detail-file-list">{entries.map((entry) => <li key={entry.path}>{fileButton(entry)}</li>)}</ul>
        : <p className="detail-note">{empty}</p>}
    </section>;
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabNames.length - 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const forward = (event.key === "ArrowRight") !== (getComputedStyle(event.currentTarget).direction === "rtl");
      next = (index + (forward ? 1 : -1) + tabNames.length) % tabNames.length;
    } else return;
    event.preventDefault();
    send({ type: "tab.select", tab: tabNames[next] });
    tabs.current[next]?.focus();
  }

  return <aside className="detail-pane" aria-label="Repository details" onKeyDown={(event) => {
    if (event.key === "Escape" && selection) {
      event.stopPropagation();
      restoreFocus.current = true;
      send({ type: "selection.clear" });
    }
  }}>
    <header className="detail-header" data-highlighted={Boolean(folder) && sameTarget(highlight?.target ?? null, selection)}>
      <div className="detail-title-row"><h2 id={`${id}-heading`}>{file ? "File" : folder ? "Folder" : "Repository"}</h2>
        {selection && <button type="button" className="detail-clear" onClick={() => {
          restoreFocus.current = true;
          send({ type: "selection.clear" });
        }}>Deselect</button>}
      </div>
      {file ? fileButton(file.file) : <p className="detail-path"><PathLabel path={folder?.id ?? repositoryName} /></p>}
    </header>
    {selection && <div role="tablist" aria-label="Detail view" className="detail-tabs">
      {tabNames.map((tab, index) => <button key={tab} ref={(element) => { tabs.current[index] = element; }}
        type="button" role="tab" id={`${id}-tab-${tab}`} aria-controls={`${id}-${tab}`}
        aria-selected={selectedTab === tab} tabIndex={selectedTab === tab ? 0 : -1}
        onClick={() => send({ type: "tab.select", tab })} onKeyDown={(event) => onTabKey(event, index)}>
        {tab === "structure" ? "Structure" : "Explanation"}
      </button>)}
    </div>}
    <div ref={panel} id={`${id}-structure`} role={selection ? "tabpanel" : "region"}
      aria-labelledby={selection ? `${id}-tab-structure` : `${id}-heading`} tabIndex={0}
      className="detail-body" data-summary={!selection} hidden={Boolean(selection) && selectedTab !== "structure"}>
      {file ? <>
        <Metrics>
          <Metric label="Kind" value={file.file.language === "typescript" ? "TypeScript" : "JavaScript"} />
          <Metric label="Category" value={`${roleLabels.get(roleByFile.get(file.file.path) ?? "") ?? "Unidentified"}${roleByFile.get(file.file.path) !== conventionByFile.get(file.file.path) ? " (AI)" : ""}`} />
          <Metric label="Lines" value={file.file.lineCount} />
          <Metric label="Depends on" value={file.dependencies.length} direction="out" />
          <Metric label="Depended on by" value={file.dependents.length} direction="in" />
        </Metrics>
        <FileTraversal key={file.file.path} path={file.file.path} graph={insights.graph} byFile={details.byFile} renderFile={fileButton} />
        {fileList("Depends on", file.dependencies, "No resolved local dependencies.", "out")}
        {fileList("Depended on by", file.dependents, "No resolved local importers.", "in")}
      </> : folder ? <>
        <Metrics><Metric label="Files" value={folder.files.length} /></Metrics>
        <section className="detail-section"><h3>File kinds</h3>
          <Metrics>{fileKinds(folder.files).map((kind) => <Metric key={kind.label} label={kind.label} value={kind.count} />)}</Metrics>
          <p className="detail-note">{unidentified(folder.files)} files unidentified by convention.</p>
        </section>
        {fileList("Files", folder.files, "No parsed files.")}
      </> : <>
        <Metrics>
          <Metric label="Framework" value={frameworkLabel(adapter)} />
          <Metric label="Files" value={summary.files} />
          <Metric label="Resolved imports" value={summary.edges} />
          <Metric label="Routes" value={routeCount} />
          <Metric label="Unidentified by convention" value={summary.conventionalUnidentified} />
        </Metrics>
        <p className="detail-note">Counts cover parsed files, resolved local imports and exactly recovered routes.</p>
        <section className="detail-section"><h3>Most depended on <span className="detail-count">{details.mostDependedOn.length}</span></h3>
          <p className="detail-note">Most importers first; equal counts sort by path.</p>
          {details.mostDependedOn.length ? <ol className="detail-ranked-list">{details.mostDependedOn.map((entry) => <li key={entry.file.path}>
            {fileButton(entry.file, { value: entry.dependents.length, direction: "in" })}
          </li>)}</ol> : <p className="detail-note">No files have resolved local importers.</p>}
        </section>
        <section className="detail-section"><h3>Where reading starts <span className="detail-count">{details.readingStarts.length}</span></h3>
          <p className="detail-note">Nothing imports these files. Most dependencies first, then path. Framework entry points may appear here.</p>
          {details.readingStarts.length ? <ol className="detail-ranked-list">{details.readingStarts.map((entry) => <li key={entry.file.path}>
            {fileButton(entry.file, { value: entry.dependencies.length, direction: "out" })}
          </li>)}</ol> : <p className="detail-note">Every parsed file has a resolved local importer.</p>}
        </section>
      </>}
    </div>
    <div ref={explanationPanel} id={`${id}-explanation`} role="tabpanel" aria-labelledby={selection ? `${id}-tab-explanation` : undefined}
      tabIndex={0} className="detail-body" hidden={!selection || selectedTab !== "explanation"}>
      {selection && <div className="explanation-actions">
        <button type="button" disabled={pending !== null || Boolean(answer?.ok && answer.stale)}
          onClick={() => void requestExplanation(selection)}>
          {pending === targetKey ? "Explaining…" : answer?.ok && answer.value ? "Explain again" : "Explain"}
        </button>
        {pending && pending !== targetKey && <span role="status">Another selection is being explained.</span>}
      </div>}
      <p className="detail-note explanation-tracing">{answer?.ok ? answer.tracing : tracing}</p>
      {pending === targetKey && <p className="detail-note" role="status">Checking repository content and explanation cache…</p>}
      {answer && !answer.ok && <p className="detail-note" role="alert">{answer.error}</p>}
      {errors[targetKey] && <p className="detail-note" role="alert">{errors[targetKey]}</p>}
      {answer?.ok && answer.stale && <div className="explanation-stale" role="status">
        <p>{answer.stale}</p>
        {answer.value && <p>The explanation below describes the analysed version.</p>}
        <RerunAnalysis analysisId={analysisId} runId={runId} />
      </div>}
      {answer?.ok && answer.value ? <>
        <p className="detail-note">{answer.cacheHit ? "Cached · no model call" : "Explained"}{answer.value.role ? ` · ${answer.value.role} (AI)` : ""}</p>
        <ExplanationProse text={answer.value.explanation} paths={explanationPaths} reveal={(path) => {
          restoreFocus.current = true;
          send(details.byFile.has(path) ? { type: "file.reveal", path } : { type: "folder.reveal", id: path });
        }} />
      </> : !answer && <p className="detail-note">Explain this {folder ? "folded folder and its incoming dependencies" : "file using its actual imports and importers"}. Unidentified files receive a role when explained.</p>}
    </div>
    <InsightsPanel insights={insights} byFile={details.byFile} renderFile={fileButton} />
  </aside>;
}
