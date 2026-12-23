import { OrganizationList } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { InviteMember } from "@/components/invite-member";
import { AnalysisList } from "@/components/analysis-list";
import { AnalysisRealtimeProvider } from "@/components/analysis-realtime";
import { RepositoryForm } from "@/components/repository-form";

async function Workspace() {
  const { orgId, orgSlug, has } = await auth.protect();
  if (!orgId) {
    return <main id="main-content" className="auth-page"><OrganizationList hidePersonal afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" /></main>;
  }
  return (
    <main id="main-content" className="workspace-content">
      <div className="workspace-heading">
        <div className="workspace-title-row">
          <h1>Analyses</h1>
          {has({ role: "org:admin" }) && <InviteMember key={orgId} organizationId={orgId} />}
        </div>
        <p className="workspace-description">Repository analysis history for <code>{orgSlug ?? orgId}</code>.</p>
      </div>
      <AnalysisRealtimeProvider key={orgId} organizationId={orgId}>
        <RepositoryForm />
        <Suspense fallback={
          <section className="analyses-section" aria-label="Analysis history" aria-busy="true">
            <p className="analyses-loading muted" role="status">Loading analyses…</p>
          </section>
        }>
          <AnalysisList />
        </Suspense>
      </AnalysisRealtimeProvider>
    </main>
  );
}

export default function Home() {
  return <Suspense fallback={null}><Workspace /></Suspense>;
}
