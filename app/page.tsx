import { OrganizationList, OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { InviteMember } from "@/components/invite-member";

async function Workspace() {
  const { orgId, orgSlug, has } = await auth.protect();
  if (!orgId) {
    return <main id="main-content" className="auth-page"><OrganizationList hidePersonal afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" /></main>;
  }
  return (
    <div className="workspace">
      <header className="workspace-bar">
        <OrganizationSwitcher hidePersonal afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" afterLeaveOrganizationUrl="/" />
        <UserButton />
      </header>
      <main id="main-content" className="workspace-content">
        <div className="workspace-heading">
          <h1>Workspace</h1>
          <span className="muted">Current organization</span>
          <code>{orgSlug ?? orgId}</code>
        </div>
        <section className="empty-workspace" aria-label="Workspace content">
          <p>Your team workspace is ready.</p>
        </section>
        {has({ role: "org:admin" }) && <InviteMember key={orgId} organizationId={orgId} />}
      </main>
    </div>
  );
}

export default function Home() {
  return <Suspense fallback={null}><Workspace /></Suspense>;
}
