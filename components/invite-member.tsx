"use client";

import { useActionState } from "react";
import { inviteMember } from "@/app/actions/invite-member";

export function InviteMember({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(inviteMember, { message: "", success: false });
  return (
    <details className="team-disclosure">
      <summary className="invite-toggle">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M17 8h6M20 5v6" />
          <circle cx="9" cy="7" r="4" />
        </svg>
        Invite teammate
      </summary>
      <section className="invite-panel" aria-labelledby="invite-heading">
        <h2 id="invite-heading">Invite a teammate</h2>
        <p className="invite-description muted">Give a teammate access to this workspace.</p>
        <form action={action} className="invite-form">
          <input type="hidden" name="organizationId" value={organizationId} />
          <label htmlFor="invite-email">Email address</label>
          <div className="invite-fields">
            <input id="invite-email" name="email" type="email" autoComplete="email" required aria-describedby="invite-result" />
            <button type="submit" disabled={pending}>{pending ? "Sending…" : "Send invitation"}</button>
          </div>
          <p id="invite-result" role="status" className={state.success ? "muted" : "form-error"}>{state.message}</p>
        </form>
      </section>
    </details>
  );
}

