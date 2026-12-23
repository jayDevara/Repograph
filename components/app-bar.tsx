import Link from "next/link";
import type { ReactNode } from "react";

export function AppBar({ children }: { children: ReactNode }) {
  return (
    <header className="app-bar">
      <Link href="/" className="wordmark" aria-label="Repograph home">
        <svg className="brand-mark" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="6" height="6" rx="1" />
          <rect x="15" y="15" width="6" height="6" rx="1" />
          <path d="M9 6h7a2 2 0 0 1 2 2v7M6 9v7a2 2 0 0 0 2 2h7" />
        </svg>
        <span className="wordmark-label">Repograph</span>
      </Link>
      {children}
    </header>
  );
}
