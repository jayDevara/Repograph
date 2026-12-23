"use client";

import type { Route } from "@/parser/types.mts";

export function RouteTable({ routes, openFile, repositoryUrl, commit }: { routes: readonly Route[]; openFile: (path: string) => void; repositoryUrl: string; commit: string }) {
  return <section className="route-table" aria-labelledby="route-heading">
    <h2 id="route-heading" className="shell-heading">Routes <span className="category-count">{routes.length}</span></h2>
    {routes.length === 0 ? <p className="route-empty">No exactly recoverable routes.</p> : <div className="route-table-scroll" tabIndex={0} role="region" aria-label="Extracted routes">
      <table>
        <thead><tr><th scope="col">Method</th><th scope="col">Pattern</th><th scope="col">Source file</th></tr></thead>
        <tbody>{routes.map((route) => <tr key={JSON.stringify([route.file, route.method, route.path])}>
          <td><code>{route.method}</code></td><td><button type="button" onClick={() => openFile(route.file)} aria-label={`Select ${route.file} on map for ${route.method} ${route.path}`}><code>{route.path}</code></button></td>
          <td><a className="map-path" href={`${repositoryUrl}/blob/${commit}/${route.file.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noopener noreferrer"><bdi>{route.file}</bdi></a></td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
