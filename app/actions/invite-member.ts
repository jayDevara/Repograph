"use server";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { headers } from "next/headers";

export type InviteState = { message: string; success: boolean };

export async function inviteMember(_previous: InviteState, form: FormData): Promise<InviteState> {
  const { userId, orgId, has } = await auth.protect();
  if (!orgId || !has({ role: "org:admin" })) {
    return { success: false, message: "An organization admin must send invitations." };
  }
  if (form.get("organizationId") !== orgId) {
    return { success: false, message: "Your organization changed. Reload before inviting someone." };
  }
  const email = form.get("email");
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { success: false, message: "Enter a valid email address." };
  }
  // Next validates a Server Action's Origin against its host before invoking it.
  const origin = (await headers()).get("origin");
  if (!origin) throw new Error("An invitation requires the application's request origin.");
  try {
    const clerk = await clerkClient();
    await clerk.organizations.createOrganizationInvitation({
      organizationId: orgId, inviterUserId: userId,
      emailAddress: email.trim(), role: "org:member",
      redirectUrl: new URL("/sign-in", origin).href,
    });
    return { success: true, message: "Invitation sent." };
  } catch (error) {
    console.error("Clerk could not send the organization invitation", error);
    return { success: false, message: "Invitation could not be sent. Check the address and try again." };
  }
}
