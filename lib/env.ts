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

export const env = {
  clerkPublishableKey: required("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
  clerkSecretKey: required("CLERK_SECRET_KEY"),
  supabaseUrl,
  supabasePublishableKey: required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
};
