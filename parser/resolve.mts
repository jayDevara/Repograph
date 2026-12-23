import { realpathSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ts } from "ts-morph";
import type { ConfigurationDiagnostic, ImportOutcome, ImportSite, SkippedFile } from "./types.mts";
import { repositoryPath } from "./walk.mts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function inside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

interface ResolutionConfiguration {
  path: string | null;
  options: ts.CompilerOptions;
  errors: string[];
  cache: ts.ModuleResolutionCache;
}

/** Uses compiler resolution, including extension substitution, indexes and aliases. */
export function createResolver(
  root: string,
  configurationFiles: ReadonlySet<string>,
  packageFiles: ReadonlySet<string>,
  parsedPaths: ReadonlySet<string>,
  skippedFiles: readonly SkippedFile[],
) {
  const diagnostics: ConfigurationDiagnostic[] = [];
  const configurations = new Map<string, ResolutionConfiguration>();
  const packages = new Map<string, Map<string, { range: string; local: boolean }>>();
  let skipped: Map<string, SkippedFile> | undefined;
  // Syntax/read skips are collected after compiler options are first requested.
  // Snapshot only when import resolution starts, after the whole parse pass.
  function skippedPaths(): Map<string, SkippedFile> {
    skipped ??= new Map(skippedFiles.map((file) => [file.path, file]));
    return skipped;
  }
  const defaults: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.Latest,
    allowJs: true,
    jsx: ts.JsxEmit.Preserve,
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
  };

  function configFor(absoluteSource: string): ResolutionConfiguration {
    let directory = dirname(absoluteSource);
    let configPath: string | null = null;
    while (inside(root, directory)) {
      configPath = [join(directory, "tsconfig.json"), join(directory, "jsconfig.json")]
        .find((path) => configurationFiles.has(path)) ?? null;
      if (configPath || directory === root) break;
      directory = dirname(directory);
    }
    const key = configPath ?? "(no config)";
    const cached = configurations.get(key);
    if (cached) return cached;
    const errors: string[] = [];
    let options = defaults;
    if (configPath) {
      const config = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
        ...ts.sys,
        getCurrentDirectory: () => root,
        // Source selection is structural, independent of tsconfig include/exclude.
        // Avoid scanning the tree a second time just to obtain compiler options.
        readDirectory: () => [],
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          errors.push(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
        },
      });
      if (config) {
        options = { ...defaults, ...config.options };
        for (const diagnostic of config.errors) {
          // These only describe an empty input list, which we select ourselves.
          if (diagnostic.code !== 18003 && diagnostic.code !== 18002) {
            errors.push(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
          }
        }
      }
      for (const detail of errors) diagnostics.push({ path: repositoryPath(root, configPath), detail });
    }
    const configuration: ResolutionConfiguration = {
      path: configPath,
      options,
      errors,
      cache: ts.createModuleResolutionCache(root, (path) => ts.sys.useCaseSensitiveFileNames ? path : path.toLowerCase(), options),
    };
    configurations.set(key, configuration);
    return configuration;
  }

  function declaredDependency(absoluteSource: string, specifier: string) {
    const name = specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0];
    let directory = dirname(absoluteSource);
    while (inside(root, directory)) {
      const manifest = join(directory, "package.json");
      if (packageFiles.has(manifest)) {
        let names = packages.get(manifest);
        if (!names) {
          names = new Map<string, { range: string; local: boolean }>();
          try {
            const text = ts.sys.readFile(manifest);
            if (text === undefined) throw new Error("Cannot read package.json.");
            const data: unknown = JSON.parse(text);
            if (!isRecord(data)) throw new Error("package.json must contain an object.");
            for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
              const dependencies = data[field];
              if (isRecord(dependencies)) {
                for (const [name, range] of Object.entries(dependencies)) {
                  if (typeof range !== "string") continue;
                  const local = /^(workspace|file|link):/.test(range);
                  if (local || !names.has(name)) names.set(name, { range, local });
                }
              }
            }
          } catch (error) {
            diagnostics.push({ path: repositoryPath(root, manifest), detail: errorMessage(error) });
          }
          packages.set(manifest, names);
        }
        const dependency = names.get(name);
        if (dependency) return { ...dependency, manifest: repositoryPath(root, manifest) };
      }
      if (directory === root) break;
      directory = dirname(directory);
    }
    return null;
  }

  function exactExcludedAliasTarget(specifier: string, configuration: ResolutionConfiguration): string | null {
    const { options } = configuration;
    const mappings = options.paths;
    if (!mappings) return null;
    let matchedPattern: string | undefined;
    let matchedText = "";
    let longestPrefix = -1;
    for (const pattern of Object.keys(mappings)) {
      if (pattern === specifier) { matchedPattern = pattern; matchedText = ""; break; }
      const star = pattern.indexOf("*");
      if (star < 0 || pattern.indexOf("*", star + 1) >= 0) continue;
      const prefix = pattern.slice(0, star);
      const suffix = pattern.slice(star + 1);
      if (specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix) && prefix.length > longestPrefix) {
        matchedPattern = pattern;
        matchedText = specifier.slice(prefix.length, specifier.length - suffix.length);
        longestPrefix = prefix.length;
      }
    }
    if (matchedPattern === undefined) return null;
    const pathsBase = typeof options.pathsBasePath === "string" ? options.pathsBasePath : root;
    const base = options.baseUrl ?? pathsBase;
    for (const substitution of mappings[matchedPattern]) {
      const target = resolve(base, substitution.replace("*", matchedText));
      // This only explains exact excluded files, such as aliased images. Source
      // edges still require a successful compiler resolution above.
      if (skippedPaths().has(repositoryPath(root, target)) && ts.sys.fileExists(target)) return target;
    }
    return null;
  }

  function resolveImport(site: ImportSite): ImportOutcome {
    const specifier = site.specifier;
    if (specifier === null || specifier.length === 0) {
      return { ...site, status: "unresolved", reason: "invalid-specifier", detail: "Import has no non-empty literal module specifier." };
    }
    if (isBuiltin(specifier)) {
      return { ...site, status: "external", reason: "node-builtin", detail: "Node.js built-in module.", target: null };
    }
    // URLs are recorded, never fetched. A Windows drive path is not a URL.
    if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(specifier) && !isAbsolute(specifier)) {
      return { ...site, status: "external", reason: "url", detail: "URL or protocol import; no network resolution is performed.", target: specifier };
    }
    const absoluteSource = resolve(root, site.source);
    const configuration = configFor(absoluteSource);
    const resolved = ts.resolveModuleName(
      specifier, absoluteSource, configuration.options, ts.sys, configuration.cache,
      undefined, site.resolutionMode === "require" ? ts.ModuleKind.CommonJS : site.resolutionMode === "import" ? ts.ModuleKind.ESNext : undefined,
    ).resolvedModule;
    // The compiler doesn't resolve assets such as CSS. An exact existing path
    // can still be reported as deliberately excluded, without inventing an edge.
    const exactPath = specifier.startsWith(".") || isAbsolute(specifier)
      ? resolve(dirname(absoluteSource), specifier) : null;
    const targetPath = resolved?.resolvedFileName ?? (exactPath && ts.sys.fileExists(exactPath) ? exactPath : exactExcludedAliasTarget(specifier, configuration));
    if (targetPath) {
      let canonicalPath: string;
      try {
        canonicalPath = realpathSync(targetPath);
      } catch (error) {
        return { ...site, status: "unresolved", reason: "target-unreadable", detail: errorMessage(error) };
      }
      if (!inside(root, canonicalPath)) {
        return { ...site, status: "external", reason: "outside-repository", detail: "Resolved file is outside the supplied repository.", target: canonicalPath };
      }
      const target = repositoryPath(root, canonicalPath);
      if (parsedPaths.has(target) && resolved) return { ...site, status: "resolved", target };
      if (target.split("/").includes("node_modules") || resolved?.isExternalLibraryImport) {
        return { ...site, status: "external", reason: "package-dependency", detail: "Resolved dependency file, excluded from repository nodes.", target: canonicalPath };
      }
      const excluded = skippedPaths().get(target);
      if (excluded) return { ...site, status: "excluded", target, reason: excluded.reason, detail: excluded.detail };
      return { ...site, status: "unresolved", reason: "target-unreadable", detail: `Resolved target was not present in the repository inventory: ${target}` };
    }
    const dependency = !specifier.startsWith(".") && !isAbsolute(specifier) ? declaredDependency(absoluteSource, specifier) : null;
    if (dependency?.local) {
      return { ...site, status: "unresolved", reason: "module-not-found", detail: `Local dependency ${JSON.stringify(specifier)} is declared as ${JSON.stringify(dependency.range)} in ${dependency.manifest}, but TypeScript found no resolvable target. No source-file substitute is inferred.` };
    }
    if (dependency) {
      return { ...site, status: "external", reason: "package-dependency", detail: "Declared package dependency; no local target resolved (dependencies need not be installed).", target: null };
    }
    if (configuration.errors.length) {
      return { ...site, status: "unresolved", reason: "configuration-error", detail: configuration.errors.join("; ") };
    }
    const configLabel = configuration.path ? repositoryPath(root, configuration.path) : "default compiler options (no tsconfig/jsconfig)";
    return {
      ...site,
      status: "unresolved",
      reason: "module-not-found",
      detail: `TypeScript could not resolve ${JSON.stringify(specifier)} from ${site.source} using ${configLabel}. No matching module file was found.`,
    };
  }

  return { resolveImport, diagnostics, compilerOptionsFor: (source: string) => configFor(source).options };
}
