/** Suppression only: these paths may be framework entry points. No role or route is inferred. */
export function possibleEntryPoint(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (/(^|\/)(pages|config|\.config)\//.test(path)) return true;
  if (/(^|\.)config\.[cm]?[jt]sx?$/.test(name)) return true;
  if (/^(middleware|proxy|instrumentation|instrumentation-client)\.[cm]?[jt]sx?$/.test(name)) return true;
  return /(^|\/)app\//.test(path)
    && /^(page|route|layout|template|loading|error|global-error|not-found|global-not-found|default|sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image)\.[cm]?[jt]sx?$/.test(name);
}
