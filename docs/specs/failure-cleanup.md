# Failed analysis cleanup

## Behaviour

- A confirmed failed first attempt is removed from the home page and database.
  Its analysis-owned files, edges, roles, routes, explanations and insights are
  deleted together. Remove its project only if no analysis references it.
- A failed rerun keeps the previous successful snapshot and its minimal terminal
  state, but is absent from the home page. Submitting that repository again
  starts a fresh attempt against the retained analysis.
- Failure cleanup locks and verifies the organization, analysis and run ID. It
  never removes a completed result or a replacement run. A client timeout alone
  does not decide whether storage committed. Duplicate cleanup is harmless.
- Repository reservation and removal share a repository lock. A concurrent
  submission cannot lose its new project or analysis to an older cleanup.
- Database policies still decide organization access. Dashboard filtering happens
  in a security-invoker database view, before the bounded list read.
- Existing open dashboards receive organization list-change notifications and
  refresh their count and rows without polling. The progress tab keeps a received
  failure message when the row is removed. A missing row means unavailable, not
  a lost connection. Old progress/map links offer a return to the dashboard.
- Retry after deletion creates a fresh attempt through the existing submission
  flow. A deleted result does not retain reloadable error history.
- Existing failures have a bounded, organization-scoped preview and cleanup
  command. Never purge a successful snapshot as part of that cleanup.
- Temporary workspaces are removed on ordinary exit. Newly created workspaces
  record their owner and run identity. Recovery removes only owned workspaces
  whose process is confirmed dead or whose owner explicitly released it after
  finishing, with the same guarded database finalization. Failed finalization
  retains that released marker and files for retry.
  An age-based stale label is never sufficient permission to delete a workspace.
- If cleanup fails, report it and leave it retryable. Do not claim deletion.

## Acceptance

Fail a first attempt and see its error in the current tab, then see no failed row
on either of two open dashboards. Resubmit and get a fresh attempt. A failed
rerun hides from the dashboard while retaining the prior graph. Old links do not
loop or claim the socket failed. Verify terminal fixtures for cascades, role
permissions, organization isolation, duplicate cleanup, stale generations,
storage-winning and cleanup-winning order, concurrent reservation, and abandoned
workspace ownership. Types, lint and build must pass.
