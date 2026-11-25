import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { ThemeControl } from "@/components/theme-control";
import { themeScript } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Repograph",
  description: "Dependency maps for your team's codebases.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="system" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ClerkProvider
          signInUrl="/sign-in" signUpUrl="/sign-up"
          signInForceRedirectUrl="/" signUpForceRedirectUrl="/"
          appearance={{ variables: {
            colorPrimary: "var(--accent)", colorBackground: "var(--surface)",
            colorForeground: "var(--foreground)", colorMutedForeground: "var(--muted)",

            fontFamily: "var(--font-geist-sans)", borderRadius: "4px",
          } }}
        >
          <a className="skip-link" href="#main-content">Skip to content</a>
          <header className="app-bar">
            <Link href="/" className="wordmark">Repograph</Link>
            <ThemeControl />
          </header>
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}
