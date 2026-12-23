import assert from "node:assert/strict";
import { validateParseResult } from "../parser/data.mts";
import type { Edge, ParsedFile } from "../parser/types.mts";
import { parseMapCheckRepository } from "./helpers/map-repository.mts";
import { comparePaths, foldModules, shortestLabels } from "../graph/fold.mts";
import { createScene, edgeSelection, foldedHeight, selectionContext } from "../graph/scene.mts";
import type { Scene } from "../graph/scene.mts";
import { initialMapState, transition } from "../graph/state.mts";
import { fileListWindow, rowHeight, rowPortTop, visibleRowCount } from "../graph/scroll.mts";
import { fileKinds, repositoryDetails } from "../graph/details.mts";
import type { Highlight } from "../graph/state.mts";

const data = validateParseResult(await parseMapCheckRepository());
assert(data.files.length >= 300, "Exercise folding on a few hundred freshly parsed files.");
const original = JSON.stringify(data);
const graph = foldModules(data.files, data.edges);
const collapsed = createScene(graph, data.edges, initialMapState.expanded);

function checkScene(scene: Scene): void {
  const nodes = new Map(scene.modules.map((folder) => [folder.id, folder]));
  const labels = scene.modules.flatMap((folder) => [folder.label, ...folder.rows.map((row) => row.label)]);
  assert.equal(new Set(labels).size, labels.length, "Every on-screen label must be unique");
  for (const folder of scene.modules) {
    assert(Number.isFinite(folder.x) && Number.isFinite(folder.y));
    if (folder.expanded) {
      assert.equal(folder.rows.length, folder.files.length);
      const window = fileListWindow(folder.files.length, 0);
      assert(window.height <= visibleRowCount * rowHeight);
      assert.equal(folder.height, folder.headerHeight + window.height + 2 * window.summaryHeight + 2);
    }
    assert.equal(folder.headerHeight, folder.expanded ? 56 : foldedHeight(folder.fanIn),
      "Expanded headers stay compact at every fan-in; folded heights preserve the fan-in formula");
  }
  for (let i = 0; i < scene.modules.length; i++) {
    for (const other of scene.modules.slice(i + 1)) {
      const folder = scene.modules[i];
      assert(folder.x + folder.width <= other.x || other.x + other.width <= folder.x
        || folder.y + folder.height <= other.y || other.y + other.height <= folder.y, `Overlapping folders: ${folder.id}, ${other.id}`);
    }
  }
  for (const edge of scene.edges) {
    for (const entry of edge.imports) {
      for (const [id, handle, path, direction] of [
        [edge.source, edge.sourceHandle, entry.source, "out"],
        [edge.target, edge.targetHandle, entry.target, "in"],
      ] as const) {
        const folder = nodes.get(id);
        assert(folder, `Missing endpoint node ${id}`);
        assert.equal(graph.moduleByFile.get(path), id);
        assert.equal(handle, folder.expanded ? `${direction}:${path}` : direction);
      }
    }
  }
}

assert(graph.modules.length <= 24);
assert(graph.threshold > 2, "Exercise threshold increases across more than 24 original directories.");
assert(graph.modules.every((folder) => folder.files.length > 1));
assert(graph.modules.some((folder) => folder.files.length > visibleRowCount), "Exercise scrolling beyond eight rows.");
assert.equal(graph.moduleByFile.size, data.files.length);
assert.equal(graph.modules.reduce((total, folder) => total + folder.files.length, 0), data.files.length);
assert.deepEqual([...graph.moduleByFile.keys()].sort(comparePaths), data.files.map((file) => file.path).sort(comparePaths));
checkScene(collapsed);
assert.equal(collapsed.edges.reduce((total, edge) => total + edge.imports.length, 0), data.edges.filter((edge) => graph.moduleByFile.get(edge.source) !== graph.moduleByFile.get(edge.target)).length);
assert.deepEqual(collapsed, createScene(graph, data.edges, new Set()), "Layout must be deterministic");
assert.deepEqual(graph, foldModules([...data.files].reverse(), [...data.edges].reverse()), "Folding must not depend on inventory order");

let checkedFolders = 0;
let checkedScrollPositions = 0;
let checkedSelections = 0;
for (const folder of graph.modules) {
  const state = transition(graph, initialMapState, { type: "folder.toggle", id: folder.id });
  assert(state.expanded.has(folder.id));
  assert.equal(state.refit, true);
  const scene = createScene(graph, data.edges, state.expanded);
  checkScene(scene);
  const opened = scene.modules.find((entry) => entry.id === folder.id);
  assert(opened?.expanded);
  assert.equal(opened.rows[0].file.path, folder.files[0].path);
  assert.equal(opened.rows.at(-1)?.file.path, folder.files.at(-1)?.path, "Every file must be available by scrolling");
  const offsets = Array.from({ length: folder.files.length + 2 }, (_, index) => (index - 1) * rowHeight)
    .flatMap((offset) => [offset, offset + .1, offset + rowHeight / 2, offset + rowHeight - .1]);
  for (const offset of offsets) {
    const window = fileListWindow(folder.files.length, offset);
    assert(window.offset >= 0);
    assert(window.end - window.first <= visibleRowCount + 1);
    assert.equal(window.above + window.below + window.end - window.first, folder.files.length);
    for (let index = 0; index < folder.files.length; index++) {
      const top = rowPortTop(index, folder.files.length, offset, opened.headerHeight);
      if (index < window.first) assert.equal(top, 1 + opened.headerHeight + window.summaryHeight / 2);
      else if (index >= window.end) assert.equal(top, 1 + opened.headerHeight + window.summaryHeight + window.height + window.summaryHeight / 2);
      else {
        assert(top > opened.headerHeight + window.summaryHeight);
        assert(top < 1 + opened.headerHeight + window.summaryHeight + window.height);
        const rowStart = 1 + opened.headerHeight + window.summaryHeight + Math.max(0, index * rowHeight - window.offset);
        const rowEnd = 1 + opened.headerHeight + window.summaryHeight + Math.min(window.height, (index + 1) * rowHeight - window.offset);
        assert(top > rowStart && top < rowEnd, "A partially clipped row's port must stay inside its own visible portion");
      }
    }
    checkedScrollPositions++;
  }
  for (const row of opened.rows) {
    const selection = selectionContext(graph, data.edges, { kind: "file", path: row.file.path });
    const touching = data.edges.filter((edge) => edge.source === row.file.path || edge.target === row.file.path);
    const expectedFiles = new Set([row.file.path, ...touching.flatMap((edge) => [edge.source, edge.target])]);
    assert.deepEqual([...selection.relatedFiles].sort(comparePaths), [...expectedFiles].sort(comparePaths));
    assert(selection.relatedModules.has(folder.id), "An isolated selected row must keep its containing node bright");
    for (const edge of scene.edges) {
      const emphasis = edgeSelection(selection, edge.imports);
      assert.equal(!emphasis.dimmed, edge.imports.some((entry) => touching.includes(entry)), "Only edges incident to the selected row stay bright");
      if (!emphasis.dimmed) {
        assert(selection.relatedModules.has(edge.source) && selection.relatedModules.has(edge.target), "Every bright edge must have two bright endpoint nodes");
      }
    }
    checkedSelections++;
  }
  const selected = transition(graph, state, { type: "file.select", path: opened.rows[0].file.path });
  assert.deepEqual(selected.selection, { kind: "file", path: opened.rows[0].file.path });
  const closed = transition(graph, selected, { type: "folder.toggle", id: folder.id });
  assert(!closed.expanded.has(folder.id));
  assert.deepEqual(closed.selection, { kind: "module", id: folder.id });
  assert.equal(closed.refit, false);
  const lastRow = folder.files.at(-1);
  assert(lastRow);
  assert.deepEqual(transition(graph, state, { type: "file.select", path: lastRow.path }).selection, { kind: "file", path: lastRow.path }, "The final row must be selectable without a page transition");
  checkedFolders++;
}
const allExpanded = new Set(graph.modules.map((folder) => folder.id));
const full = createScene(graph, data.edges, allExpanded);
checkScene(full);
assert.equal(full.edges.reduce((total, edge) => total + edge.imports.length, 0), data.edges.length, "Expanding all modules must retain every real edge, including internal imports");
assert.equal(JSON.stringify(data), original, "Canvas derivation must not alter parser output");
assert.strictEqual(transition(graph, initialMapState, { type: "folder.toggle", id: "absent" }), initialMapState);
assert.strictEqual(transition(graph, initialMapState, { type: "file.select", path: data.files[0].path }), initialMapState);
assert.throws(() => foldModules(data.files, [{ source: "absent", target: data.files[0].path, kind: "import" }]), /missing parsed endpoint/);

function fixtureFile(path: string): ParsedFile {
  return { path, module: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".", language: "typescript", lineCount: 0, contentHash: "0".repeat(64), fanIn: 0, fanOut: 0 };
}
const nested = ["root-a.ts", "root-b.ts", "one/deep/a.ts", "one/b.ts", "two/deep/a.ts", "two/b.ts"].map(fixtureFile);
const folded = foldModules(nested, []);
assert.deepEqual(folded.modules.map((folder) => [folder.id, folder.files.length]), [[".", 2], ["one", 2], ["two", 2]], "Deepest-first merges must stop when their parent meets the threshold");
const many = [...nested.slice(0, 2), ...Array.from({ length: 30 }, (_, i) => [`g${i}/a.ts`, `g${i}/b.ts`].map(fixtureFile)).flat()];
const restarted = foldModules(many, []);
assert.equal(restarted.threshold, 3);
assert.equal(restarted.modules.length, 1);
assert.equal(restarted.modules[0].files.length, many.length);
const labels = shortestLabels(["index.ts", "src/index.ts", "test/index.ts", "src/utils", "test/utils", "alpha"]);
assert.deepEqual([...labels.values()].sort(), ["alpha", "index.ts", "src/index.ts", "src/utils", "test/index.ts", "test/utils"].sort());
assert(foldedHeight(30) > foldedHeight(3) && foldedHeight(3) > foldedHeight(0));
const directEdges: Edge[] = [{ source: "a", target: "b", kind: "import" }, { source: "b", target: "c", kind: "import" }];
const directGraph = foldModules(["a", "b", "c"].map(fixtureFile), []);
assert.deepEqual([...selectionContext(directGraph, directEdges, { kind: "file", path: "a" }).relatedFiles].sort(), ["a", "b"], "Selection must not follow a neighbour's unrelated edges");

const selectionFiles = ["a/selected.ts", "a/other.ts", "b/direct.ts", "b/other.ts", "c/incoming.ts", "c/other.ts", "d/transitive.ts", "d/isolated.ts"].map(fixtureFile);
const selectionEdges: Edge[] = [
  { source: "a/selected.ts", target: "b/direct.ts", kind: "import" },
  { source: "c/incoming.ts", target: "a/selected.ts", kind: "import" },
  { source: "a/selected.ts", target: "a/selected.ts", kind: "dynamic-import" },
  { source: "b/direct.ts", target: "d/transitive.ts", kind: "import" },
  { source: "b/direct.ts", target: "c/incoming.ts", kind: "import" },
  { source: "a/other.ts", target: "d/transitive.ts", kind: "import" },
];
const selectionGraph = foldModules(selectionFiles, selectionEdges);
const selectedRow = selectionContext(selectionGraph, selectionEdges, { kind: "file", path: "a/selected.ts" });
assert.deepEqual([...selectedRow.relatedFiles].sort(), ["a/selected.ts", "b/direct.ts", "c/incoming.ts"]);
assert.deepEqual([...selectedRow.relatedModules].sort(), ["a", "b", "c"]);
assert.deepEqual(edgeSelection(selectedRow, [selectionEdges[0]]), { direction: "out", dimmed: false });
assert.deepEqual(edgeSelection(selectedRow, [selectionEdges[1]]), { direction: "in", dimmed: false });
assert.deepEqual(edgeSelection(selectedRow, [selectionEdges[2]]), { direction: "both", dimmed: false });
assert(edgeSelection(selectedRow, [selectionEdges[3]]).dimmed, "A neighbour's outgoing edge must dim");
assert(edgeSelection(selectedRow, [selectionEdges[4]]).dimmed, "An edge between two bright neighbours must still dim if it does not touch the selection");
assert(edgeSelection(selectedRow, [selectionEdges[5]]).dimmed, "An unrelated sibling's edge must dim");
const selectedModule = selectionContext(selectionGraph, selectionEdges, { kind: "module", id: "a" });
assert.deepEqual([...selectedModule.relatedFiles].sort(), ["a/other.ts", "a/selected.ts", "b/direct.ts", "c/incoming.ts", "d/transitive.ts"]);
assert(!edgeSelection(selectedModule, [selectionEdges[5]]).dimmed, "Node selection must include edges of every member file");
assert(edgeSelection(selectedModule, [selectionEdges[3]]).dimmed, "Neighbour edges must not be included by node selection either");
const isolatedRow = selectionContext(selectionGraph, selectionEdges, { kind: "file", path: "d/isolated.ts" });
assert.deepEqual([...isolatedRow.relatedFiles], ["d/isolated.ts"]);
assert.deepEqual([...isolatedRow.relatedModules], ["d"]);
assert(selectionEdges.every((edge) => edgeSelection(isolatedRow, [edge]).dimmed));
const cleared = selectionContext(selectionGraph, selectionEdges, null);
assert.equal(cleared.hasSelection, false);
assert(selectionEdges.every((edge) => !edgeSelection(cleared, [edge]).dimmed));

let selectionState = transition(selectionGraph, initialMapState, { type: "folder.toggle", id: "a" });
selectionState = transition(selectionGraph, selectionState, { type: "folder.toggle", id: "b" });
selectionState = transition(selectionGraph, selectionState, { type: "file.select", path: "a/selected.ts" });
const selectionRevision = selectionState.layoutRevision;
const expansionBeforeClear = selectionState.expanded;
const reset = transition(selectionGraph, selectionState, { type: "selection.clear" });
assert.equal(reset.selection, null);
assert.strictEqual(reset.expanded, expansionBeforeClear, "Clearing selection must keep panels open");
assert.equal(reset.layoutRevision, selectionRevision, "Clearing selection must not relayout or refit");
const closingOther = transition(selectionGraph, selectionState, { type: "folder.toggle", id: "b" });
assert.deepEqual(closingOther.selection, { kind: "module", id: "b" }, "Clicking another panel's header must select that node even when closing it");
const switchingFile = transition(selectionGraph, selectionState, { type: "file.select", path: "c/incoming.ts" });
assert.strictEqual(switchingFile, selectionState, "A folded file cannot become selected");
const switchingVisible = transition(selectionGraph, selectionState, { type: "file.select", path: "b/other.ts" });
assert.deepEqual(switchingVisible.selection, { kind: "file", path: "b/other.ts" });
assert.equal(switchingVisible.layoutRevision, selectionRevision, "Row selection must not relayout or refit");

const detailData = repositoryDetails(data.files, data.edges);
for (const file of data.files) {
  const entry = detailData.byFile.get(file.path);
  assert(entry);
  assert.equal(entry.dependents.length, file.fanIn);
  assert.equal(entry.dependencies.length, file.fanOut);
  assert.deepEqual(entry.dependencies.map((dependency) => dependency.path), [...new Set(data.edges.filter((edge) => edge.source === file.path).map((edge) => edge.target))].sort(comparePaths));
  assert.deepEqual(entry.dependents.map((dependent) => dependent.path), [...new Set(data.edges.filter((edge) => edge.target === file.path).map((edge) => edge.source))].sort(comparePaths));
}
assert.equal(detailData.mostDependedOn.length + detailData.readingStarts.length, data.files.length);
assert(detailData.readingStarts.every((entry) => entry.dependents.length === 0));
assert.deepEqual(detailData, repositoryDetails([...data.files].reverse(), [...data.edges].reverse()), "Detail derivation is independent of input ordering");
for (const folder of graph.modules) assert.equal(fileKinds(folder.files).reduce((total, kind) => total + kind.count, 0), folder.files.length);
const duplicateKinds = repositoryDetails(selectionFiles, [...selectionEdges, { ...selectionEdges[0], kind: "re-export" }]);
assert.equal(duplicateKinds.byFile.get("a/selected.ts")?.dependencies.length, 2, "Self imports remain, multiple kinds of one neighbour count once");
assert.throws(() => repositoryDetails(selectionFiles, [{ source: "absent", target: "a/selected.ts", kind: "import" }]), /missing endpoint/);
assert.equal(repositoryDetails([], []).readingStarts.length, 0);

let paneState = transition(selectionGraph, initialMapState, { type: "tab.select", tab: "explanation" });
paneState = transition(selectionGraph, paneState, { type: "file.reveal", path: "c/incoming.ts" });
const revealedModule = selectionGraph.moduleByFile.get("c/incoming.ts");
assert(revealedModule && paneState.expanded.has(revealedModule));
assert.deepEqual(paneState.selection, { kind: "file", path: "c/incoming.ts" });
assert.equal(paneState.detailTab, "explanation");
const revealedRevision = paneState.layoutRevision;
paneState = transition(selectionGraph, paneState, { type: "file.reveal", path: "c/other.ts" });
assert.equal(paneState.layoutRevision, revealedRevision, "Revealing a sibling must not relayout");
assert.equal(paneState.revealRevision, 2, "Even repeat navigation can reveal an off-screen row");
const expandedBeforeDeselect = paneState.expanded;
paneState = transition(selectionGraph, paneState, { type: "selection.clear" });
assert.equal(paneState.selection, null);
assert.equal(paneState.detailTab, "explanation", "The resting summary must not reset the chosen tab");
assert.strictEqual(paneState.expanded, expandedBeforeDeselect);
paneState = transition(selectionGraph, paneState, { type: "folder.toggle", id: revealedModule });
assert.equal(paneState.detailTab, "explanation", "Folder changes preserve the tab too");
assert.strictEqual(transition(selectionGraph, paneState, { type: "file.reveal", path: "absent" }), paneState);
const paneHighlight: Highlight = { origin: "pane", target: { kind: "file", path: "a/selected.ts" } };
const mapHighlight: Highlight = { origin: "map", target: { kind: "file", path: "b/direct.ts" } };
paneState = transition(selectionGraph, paneState, { type: "highlight.enter", channel: "focusHighlight", highlight: paneHighlight });
paneState = transition(selectionGraph, paneState, { type: "highlight.enter", channel: "pointerHighlight", highlight: paneHighlight });
paneState = transition(selectionGraph, paneState, { type: "highlight.enter", channel: "pointerHighlight", highlight: mapHighlight });
paneState = transition(selectionGraph, paneState, { type: "highlight.leave", channel: "pointerHighlight", highlight: paneHighlight });
assert.deepEqual(paneState.pointerHighlight, mapHighlight, "A stale pane leave cannot erase a map enter");
paneState = transition(selectionGraph, paneState, { type: "highlight.leave", channel: "pointerHighlight", highlight: mapHighlight });
assert.equal(paneState.pointerHighlight, null);
assert.deepEqual(paneState.focusHighlight, paneHighlight, "Pointer exit preserves keyboard highlighting");
assert.equal(paneState.detailTab, "explanation");
assert.equal(paneState.layoutRevision, revealedRevision + 1, "Highlighting does not relayout the graph");
assert.strictEqual(transition(selectionGraph, paneState, { type: "highlight.enter", channel: "pointerHighlight", highlight: { origin: "map", target: { kind: "file", path: "absent" } } }), paneState);
assert.equal(JSON.stringify(data), original, "Detail calculations must preserve the parser contract");

console.log(`Files: ${data.files.length}; folded nodes: ${graph.modules.length}; files per node: ${(data.files.length / graph.modules.length).toFixed(1)}; lowest threshold: ${graph.threshold}.`);
console.log(`Smallest node: ${Math.min(...graph.modules.map((folder) => folder.files.length))} files; singleton nodes: 0.`);
console.log(`Collapsed edges: ${collapsed.edges.length}; missing endpoints: 0. Fully expanded import edges retained: ${data.edges.length}/${data.edges.length}.`);
console.log(`Verified ${checkedFolders} scrollable folders and ${checkedScrollPositions} scroll positions, bounded panels, row and off-screen boundary handles, no overlapping nodes, deterministic layout, deepest-first folding and unchanged parser data.`);
console.log(`Selection: ${checkedSelections} real file rows checked; incoming, outgoing, self, isolated, sibling and second-hop cases pass. Bright edges keep both endpoints bright; clearing preserves layout and expansion.`);
console.log(`Collapsed layout bounds: ${collapsed.bounds.width} × ${collapsed.bounds.height}. Browser acceptance remains manual.`);
console.log(`Details: ${detailData.mostDependedOn.length} files with importers; ${detailData.readingStarts.length} reading starts; ${data.files.length} unidentified by convention. All neighbour counts match their rows. Persistent tabs, folded-file reveal and cross-surface pointer/focus transitions pass.`);
