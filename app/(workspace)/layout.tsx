import { ClerkProvider } from "@clerk/nextjs";
import { Suspense } from "react";
import { AppBar } from "@/components/app-bar";
import { ThemeControl } from "@/components/theme-control";
import { WorkspaceControls } from "@/components/workspace-controls";

export default function WorkspaceLayout({ children }: LayoutProps<"/">) {
  return (
    <ClerkProvider
      signInUrl="/sign-in" signUpUrl="/sign-up"
      signInForceRedirectUrl="/" signUpForceRedirectUrl="/"
      appearance={{ variables: {
        colorPrimary: "var(--accent)", colorBackground: "var(--surface)",
        colorForeground: "var(--foreground)", colorMutedForeground: "var(--muted)",
        fontFamily: "var(--font-geist-sans)", borderRadius: "4px",
      } }}
    >
      <AppBar>
        <Suspense fallback={<div className="header-utilities"><ThemeControl /></div>}>
          <WorkspaceControls />
        </Suspense>
      </AppBar>
      {children}
    </ClerkProvider>
  );
}
