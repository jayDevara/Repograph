"use client";

import Link from "next/link";

export default function StoredMapError({ reset }: { reset: () => void }) {
  return <main id="main-content" className="workspace-content">
    <Link href="/">← Analyses</Link>
    <section className="analyses-message" role="alert"><h1>Repository map could not be loaded</h1>
      <p className="muted">The stored graph could not be read or validated. Try loading it again.</p>
      <button type="button" onClick={reset}>Try again</button>
    </section>
  </main>;
}
