"use client";

import type { ReactNode } from "react";
import type { FileRole } from "@/parser/types.mts";
import { categoriesFor, frameworkLabel } from "@/adapters/taxonomy.mts";
import { semanticCategories } from "@/lib/explanation-data.mts";
import { roleCounts } from "@/graph/roles.mts";

export function CategoryRail({ adapter, roles, category, select, children }: {
  adapter: string;
  roles: readonly FileRole[];
  category: string | null;
  select: (category: string | null) => void;
  children?: ReactNode;
}) {
  const convention = categoriesFor(adapter);
  const counts = new Map(roleCounts(roles).map((entry) => [entry.role, entry.count]));
  const categories = [...convention, ...semanticCategories.filter((category) =>
    !convention.some((entry) => entry.id === category.id) && roles.some((entry) => entry.role === category.id))];
  return <aside className="category-rail" aria-labelledby="category-heading">
    <p className="category-framework">{frameworkLabel(adapter)}</p>
    <h2 id="category-heading" className="shell-heading">File categories</h2>
    <ul className="category-list">
      {categories.map(({ id, label }) => <li key={id}>
        <button type="button" aria-pressed={category === id} onClick={() => select(category === id ? null : id)}>
          <span>{label}</span>
          <span className="category-count">{counts.get(id) ?? 0}</span>
        </button>
      </li>)}
    </ul>
    {category && <button type="button" className="category-reset" onClick={() => select(null)}>Clear category</button>}
    <p className="category-help">Categories dim other files. Panel counts show matches / files.</p>
    <section className="map-key" aria-labelledby="map-key-heading">
      <h2 id="map-key-heading" className="shell-heading">Map key</h2>
      <p>Folded height = incoming dependants</p>
      <p><span className="edge-key edge-key-in" aria-hidden="true" />Incoming</p>
      <p><span className="edge-key edge-key-out" aria-hidden="true" />Outgoing</p>
      <p>Click a folder to open. Select a file to trace its imports.</p>
    </section>
    {children}
  </aside>;
}
