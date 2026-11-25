"use client";

import { useActionState } from "react";
import { inviteMember } from "@/app/actions/invite-member";

export function InviteMember({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(inviteMember, { message: "", success: false });
  return (
    <section className="team-section" aria-labelledby="invite-heading">
      <h2 id="invite-heading">Invite a teammate</h2>
      <form action={action} className="invite-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <label htmlFor="invite-email">Email address</label>
        <div className="invite-fields">
          <input id="invite-email" name="email" type="email" autoComplete="email" required aria-describedby="invite-result" />
          <button type="submit" disabled={pending}>{pending ? "Sending..." : "Send invitation"}</button>
        </div>
        <p id="invite-result" role="status" className={state.success ? "muted" : "form-error"}>{state.message}</p>
      </form>
    </section>
  );
}

