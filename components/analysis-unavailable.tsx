import Link from "next/link";

export function AnalysisUnavailable() {
  return <main id="main-content" className="workspace-content">
    <section className="analyses-message">
      <h1>Analysis unavailable</h1>
      <p className="muted">This analysis was removed or is unavailable in this organization. You can submit the repository again from the dashboard.</p>
      <p><Link href="/">Return to dashboard</Link></p>
    </section>
  </main>;
}
