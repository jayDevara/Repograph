import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { ThemeControl } from "@/components/theme-control";

export async function WorkspaceControls() {
  const { userId } = await auth();

  return (
    <>
      {userId && (
        <div className="organization-switcher">
          <span className="header-divider" aria-hidden="true">/</span>
          <OrganizationSwitcher
            hidePersonal
            afterSelectOrganizationUrl="/"
            afterCreateOrganizationUrl="/"
            afterLeaveOrganizationUrl="/"
            appearance={{ elements: {
              organizationSwitcherTrigger: "workspace-switcher-trigger",
              organizationPreviewTextContainer: "workspace-switcher-text",
            } }}
          />
        </div>
      )}
      <div className="header-utilities">
        <ThemeControl />
        {userId && <UserButton />}
      </div>
    </>
  );
}
