function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}. Set it in .env.local before starting Repograph.`);
  return value;
}
const supabaseUrl = required("NEXT_PUBLIC_SUPABASE_URL");
const parsedUrl = new URL(supabaseUrl);
if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL must be an HTTP(S) URL.");
}

const appOrigin = process.env.APP_ORIGIN?.trim();
if (appOrigin) {
  const url = URL.parse(appOrigin);
  if (!url || !["https:", "http:"].includes(url.protocol) || url.origin !== appOrigin) {
    throw new Error("APP_ORIGIN must be an HTTP(S) origin without a path or trailing slash.");
  }
}

export const env = {
  clerkPublishableKey: required("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
  clerkSecretKey: required("CLERK_SECRET_KEY"),
  supabaseUrl,
  supabasePublishableKey: required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
  appOrigin,
};
