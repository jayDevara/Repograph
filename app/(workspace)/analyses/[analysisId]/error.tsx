"use client";

import Link from "next/link";

export default function AnalysisError({ reset }: { reset: () => void }) {
  return <main id="main-content" className="workspace-content"><Link href="/">← Analyses</Link><div className="analyses-message" role="alert"><h1>Analysis could not be loaded</h1><p className="muted">Try loading the analysis again.</p><button type="button" onClick={reset}>Try again</button></div></main>;
}
