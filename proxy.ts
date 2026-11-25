import { clerkMiddleware } from "@clerk/nextjs/server";

// Gate before rendering: a Suspense redirect can otherwise stream HTML first.
export default clerkMiddleware(async (auth, request) => {
  const path = request.nextUrl.pathname;
  const isAuthRoute = path === "/sign-in" || path.startsWith("/sign-in/") || path === "/sign-up" || path.startsWith("/sign-up/");
  if (!isAuthRoute) await auth.protect();
}, { signInUrl: "/sign-in" });

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
