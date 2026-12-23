# Repository explorer

Completed stored analyses open automatically at `/analyses/<analysis ID>/map`
after storage finishes. Completed dashboard rows link directly to their map;
existing progress URLs redirect there too. This route uses Clerk and
the existing organization read policies. It loads the selected analysis's own
repository URL, full commit SHA, file metadata and exact resolved edges. The
canvas, folding, selection, traversal and insights use those stored lists.
The map's **Rerun analysis** action fetches the latest commit into the same analysis,
opens live progress and returns here on success. Failed/stale runs can also be
retried from the submission form; stale runs retain their guarded rerun action.
See `docs/pipeline.md` for snapshot preservation.

The `read_analysis_map` database function is a stable, security-invoker read. It
returns one JSON result so lists above the Data API row cap remain complete and
the commit and graph share a snapshot. The server validates the reconstructed
`ParseResult`, including coverage, import outcomes, edge endpoints and fan counts,
before passing files and edges to the client. Missing/foreign analyses return
an unavailable page. Unfinished or retained failed analyses redirect to their current progress page,
including when a rerun invalidates a map URL for an older run. Map URL
canonicalisation happens only after the current result is ready. Invalid stored data
shows a load error. Snapshots from the removed limited-extraction mode instead
show an explanation and a rerun action; their stored rows are not deleted or
displayed as a complete graph. No fixture is used as a fallback.

The shared three-column styles live with the map components. The preview route,
its styles, the checked-in parser output and its generation script have been removed.

## Coverage banner

Stored maps show an initially collapsed coverage banner above the canvas, including
when no source files were parsed. Its native disclosure keeps the percentage,
skipped-file count, unresolved-import count and graph status visible when collapsed.
The banner stays outside the canvas's horizontal scroll area on narrow screens.

The chosen figure is `resolved / (resolved + unresolved + excluded)` import
occurrences. Known external imports are excluded. Repeated imports count
as occurrences even when they share one graph edge. The percentage is truncated to
one decimal place so missing imports never round up to 100%. No non-external imports
means N/A. Skipped files, excluded/unresolved imports or configuration diagnostics
mark the graph partial, even if all known imports resolved. This percentage measures
resolution in parsed files; it cannot measure imports in skipped files.

Expanded details show parsed/discovered files, skipped and unresolved reason counts,
excluded and external import counts, and configuration diagnostics. There are no
additional database reads. Run `pnpm check:coverage` for the calculation boundaries.

Run `pnpm check:stored-map` for parser/storage-contract validation. The
rollback-only `supabase/checks/phase-07-stored-map.sql` checks organization isolation
for both Clerk claim formats, complete retrieval of 1,001 files and exact edge
reconstruction. Browser acceptance stays manual.

## Data

React Flow and Dagre render the selected analysis's validated file and resolved-edge
lists. The stored commit identifies the parsed snapshot. Categories use the parser's
TypeScript and JavaScript values; no architectural roles are inferred. Unresolved
imports remain absent from the map and are counted in the coverage banner.

## Folding and presentation

Each immediate directory starts with its own files, with all its ancestors
present. At each depth, eligible directories are chosen from one snapshot, then
merged into their parent. Descendants are processed before their parents.
Starting at threshold 2, each higher threshold starts from the original files.
The first threshold producing at most 24 nonempty nodes wins. The repository
root cannot merge above itself.

All files belong to exactly one node. Collapsed connections aggregate actual
resolved imports crossing those groups;
internal imports become visible when their folder is opened.

Folder fan-in counts distinct outside files importing a member. Fan-out counts
distinct outside files imported by a member. Multiple import kinds do not
inflate either count. Folded header height is
`64 + round(14 × log2(1 + fanIn))` CSS pixels. Expanded headers are uniformly
56 pixels high, keeping the folder path and metrics together without empty
space between them. Width comes from the unique path label and, when open,
its visible file labels. The panel body adds a bounded file viewport.

Labels add leading path segments only to resolve visible collisions. Full paths
remain available in native titles and accessible names. Sorted nodes and edges
enter Dagre in a stable order. Disconnected components are laid out separately
and packed without overlap, so unconnected folders do not force one long rank.
Packing does not create edges.

Opening a folder keeps it one canvas node. Its header stays above a native
scrollable list bounded to eight rows. All files remain in the list; there are
no page controls. Rows are 24 CSS pixels high; the labelled off-screen
boundaries are 20 pixels high. Expanded widths reserve both aligned incoming
and outgoing count columns alongside the label, swatch and native scrollbar.
Counts above and below report files outside the viewport.
Edges involving a visible file terminate on that row. Off-screen file handles
collect on the corresponding labelled boundary, never on an unrelated visible
file. Scrolling updates handle positions without changing node sizes, layout,
zoom or selection. Wheel and touch scrolling stay within the folder, so they do
not pan or zoom the canvas. Width and labels stay stable while scrolling.
Expanding all folders retains every stored import edge, including
imports within a folder. No additional file nodes are created.

Selecting a folder or file retains only its direct imports and their other
endpoints at full strength; it does not follow further neighbours. Incoming
edges are green and solid, outgoing edges amber and dashed. Edges internal to a
selected group are neutral with a dotted pattern, since both ends are selected.
Nothing animates. Opening fits the newly derived bounds with a maximum
zoom equal to the current zoom; the explicit Fit map button can zoom back in.
Row connection handles dim with their row, including when they collect on an
off-screen summary. An edge between two bright neighbours still dims unless it touches the
selection itself. Selecting an isolated row keeps that row and its containing
folder bright. Clearing selection restores the whole graph without changing
panel expansion, positions or zoom.

## Interaction state

Expansion is a set of known folder IDs. Selection is either absent, one module
ID, or one file path in an open folder. Scroll offsets belong to each folder's
local view and do not change interaction state. Invalid events leave the state
unchanged. Closing a selected file's folder promotes selection to that folder.
Scrolling a selected row out of view preserves its selection and connections.
Opening another folder selects that folder and keeps other panels open.
Clicking a panel header also selects its folder when closing it, replacing any
previous selection in a different panel.

```mermaid
stateDiagram-v2
  [*] --> Folded
  Folded --> OpenModuleSelected: folder.toggle
  OpenModuleSelected --> OpenFileSelected: file.select (visible row)
  OpenFileSelected --> OpenFileSelected: scroll (keep selection)
  OpenModuleSelected --> Folded: folder.toggle
  OpenFileSelected --> Folded: folder.toggle (select containing module)
  OpenModuleSelected --> OpenUnselected: selection.clear
  OpenFileSelected --> OpenUnselected: selection.clear
  OpenUnselected --> OpenFileSelected: file.select (visible row)
  OpenUnselected --> Folded: folder.toggle
```

Tab reaches native folder buttons, scroll regions and file buttons.
Enter and Space activate them. Arrow Down from a header enters its rows;
Up and Down move through those rows; Home and End reach the first and last file.
Keyboard focus scrolls its row into view. Escape clears selection first. With no
selection active, it closes the focused open folder and returns focus to its
header. Clicking empty
canvas also clears selection. Keyboard focus brings an off-screen node into view
without changing zoom. A keyboard-focused control regains full contrast even
when selection has dimmed its context; other unrelated rows stay dim. Mouse focus
does not restore an unrelated panel's brightness. Each file exposes its actual importers and dependencies
to assistive technology. A stable polite live region announces state changes.

Zoom, fit and pan buttons provide alternatives to viewport dragging. Node dragging,
connections, deletion and React Flow's competing selection keyboard handlers are
disabled. The two-dimensional canvas keeps the
existing shell's horizontal scrolling on narrow screens.

## Detail pane

With no selection, the pane shows the repository name, parsed-file count and
resolved local import-edge count. It lists files with importers, ranked by
distinct importer count descending, and files with no importers, ranked
by distinct dependency count descending. Equal counts sort by full path. This
is a reading guide, not an unused-code claim; framework entry points can have
no local importers.

The pane shows the detected framework, exact route count and files left with
generic language roles. File details include their adapter category. The left
rail uses the framework's fixed role order, including zero counts, with routable
surfaces first. Selecting a role dims other files using stored role assignments.
File kinds and folder kind counts still use the parsed language values.

The route table below the map shows method, full pattern and source file. Clicking
a pattern reveals its file on the map; the source link opens GitHub at the stored
commit. An empty table explicitly says no routes were exactly recoverable.
Generic and React repositories have empty route tables.

A file's Structure view shows its full clickable path, language, line count,
and complete distinct dependency and dependent lists. Counts use those same
lists, including self-imports and deduplicating neighbours across import kinds.
A folder shows file-kind counts and all its files, including files merged into
it by folding. The Explanation tab explains one selected file or folded folder
when Explain is clicked. Fetched answers remain visible across selections;
path links reveal files or folders on the map. See [explanations](explain.md)
for the content cache, tracing, semantic roles and stale-content handling.

Every pane file path is a native button that selects that file on the map. It
opens the containing folded folder when necessary, scrolls its file viewport
to the selected row, and brings the folder into the canvas viewport without
increasing zoom. Focus moves to the current detail panel because navigation can
remove the activated row. Deselect and Escape return focus to the repository
summary. Selection and hover are local transitions; no request is made.

The chosen tab is independent of selection. With no selection the summary is
always visible; selecting a file or folder again restores the chosen tab.
Tabs use automatic activation, one Tab stop, arrow keys (respecting RTL), and
Home/End. Each tab names its panel and exposes its selected state.

Hover and focus have separate channels, each containing one known target and
its originating surface. Pointer highlighting takes precedence while present;
leaving it restores keyboard highlighting. A stale leave event cannot clear a
newer enter from another surface. Selection/tab transitions clear transient
highlighting so removed content cannot leave a highlight behind. Highlighting
does not change the selected file, tab, expansion, layout, or edge direction.

Pane paths highlight matching map rows, folded headers or labelled off-screen
file boundaries. Map row hover highlights matching paths; folder header hover
highlights every pane path assigned to that folder and its selected folder
header. Highlighted map rows and off-screen boundaries regain full strength
even when selection dims them. No list or canvas scroll occurs on hover. Full paths
wrap without truncation, counts use tabular figures, and controls have native
semantics and visible focus. The pane remains a column on narrow screens.

```mermaid
stateDiagram-v2
  [*] --> RepositorySummary
  RepositorySummary --> FileDetails: file.reveal / open containing folder
  RepositorySummary --> FolderDetails: folder.toggle
  FileDetails --> FileDetails: file.select or file.reveal
  FileDetails --> FolderDetails: folder.toggle
  FolderDetails --> FileDetails: file.select or file.reveal
  FolderDetails --> FolderDetails: folder.toggle
  FileDetails --> RepositorySummary: selection.clear
  FolderDetails --> RepositorySummary: selection.clear

  state TabChoice {
    [*] --> Structure
    Structure --> Explanation: tab.select
    Explanation --> Structure: tab.select
  }
  state HighlightChannel {
    [*] --> Clear
    Clear --> Target: highlight.enter / known target
    Target --> Target: highlight.enter / replace target
    Target --> Clear: highlight.leave / matching origin and target
    Target --> Clear: selection or tab changes
  }
```

`TabChoice` persists across all selection transitions. `HighlightChannel` runs
independently for pointer and focus.

## Phase 6 walks, categories and insights

Blast radius follows incoming imports; Dependency chain follows outgoing imports.
Both use the same breadth-first walk, starting at two levels with a one-to-five
level control. The selected file is excluded, duplicate paths appear once, and
each result shows its shortest distance. Cycles cannot send the walk back through
the starting file. Changing the selected file resets its walk controls. Every
result uses the existing local file-reveal action, without fetching data.

The language rail now contains native toggle buttons. Selecting a category keeps
all files and edges in place while dimming nonmatching files, folders with zero
matches, and edges without two matching endpoints. Category dimming takes
precedence over selection dimming so every matching file remains visible. Each
folder shows matches / total files, including folded folders. Counts cover all
folder members, including rows outside the scroll viewport. Clearing the category
restores the existing selection emphasis without changing expansion or layout.
Hover and keyboard focus retain their existing temporary visibility exceptions.

Insights starts collapsed below the detail views and remains available across
selection and tab changes. It shows files with no parsed importers first, then
many-importer files, closed import cycles, and long files. Each kind has a fixed
sentence; no model is called. The importer rule is at least five distinct local
importers and strictly above Q3 + 1.5 times the interquartile range, calculated
over every parsed file's distinct importer count using linear-interpolated
quartiles. Long means strictly more than 500 lines. Both rules are visible.

The entry-point suppression adapter conservatively omits possible `pages/`
entries, known `app/` entry filenames, middleware, proxy, instrumentation,
`*.config.*` files and files under `config/` or `.config/` from the no-importer
insight. These are exclusions from a limited import-graph observation, not
detected framework roles or routes. The summary's broader reading-start list is
unchanged. Framework detection and rail role taxonomies remain Phase 8.

Cycle detection uses an explicit DFS stack and active-path index, never recursive
calls. Each back edge produces a closed path whose consecutive pairs are actual
resolved imports; the last file repeats the first. These paths establish cycles
without enumerating every possible combination of cycles in a connected group.
All graph arithmetic reads the file and edge lists without mutating parser output.

`pnpm check:insights` verifies both walk directions and shortest distances for
every file in a freshly parsed temporary repository, depth boundaries, duplicate imports, isolated and self-import
cases, entry suppression, the two thresholds, every displayed cycle step, a
25,000-file chain and cycle, deterministic cycle output, category count totals,
and unchanged parser data. It is a terminal check, not browser acceptance.

## Verification

`pnpm check:map` validates the raw parser contract, folding and coverage, unique
labels, every displayed node and handle endpoint, each folder's scroll range and off-screen boundaries, preservation
of internal imports, deterministic positions, non-overlapping nodes, input
immutability, direct-neighbour selection, pane neighbour lists and rankings,
folded-file reveal, persistent tabs, pointer/focus interleavings and state guards. It runs only terminal
assertions. Types, lint and production build are separate required checks.

The map and insight checks share a test-only source generator. Each run parses a
few hundred TypeScript/JavaScript files with nested directories, colliding labels,
cross-folder imports, cycles, an importer hub, long and isolated files. The temporary
repository is removed afterward; no parser output is checked in or used by the app.

Browser acceptance belongs to the user. Actual click response, rendered text and
contrast, keyboard and screen-reader operation, 200% text resize, and viewport/RTL
stress checks are **Not verified** by these terminal checks.

Contrast computed from the declared solid tokens passes: the lowest tested text
pair is 4.94:1 in light mode and 5.39:1 in dark mode. The lowest tested boundary,
focus, edge and category-swatch pair is 3.17:1 in light mode and 3.01:1 in dark
mode. These calculations cover full-strength content and selected/hover surfaces;
they do not establish rendered contrast or the readability of dimmed context.
