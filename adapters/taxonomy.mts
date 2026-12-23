/** Browser-safe reading order. Adapters produce these role IDs, never UI labels. */
const generic = [
  { id: "typescript", label: "TypeScript" },
  { id: "javascript", label: "JavaScript" },
] as const;
const configuration = { id: "configuration", label: "Configuration" };
const react = [
  { id: "component", label: "Components" },
  { id: "hook", label: "Hooks" },
  configuration, ...generic,
];
const taxonomies: Readonly<Record<string, readonly { id: string; label: string }[]>> = {
  generic,
  nextjs: [
    { id: "page", label: "Page routes" },
    { id: "api", label: "API endpoints" },
    { id: "server-action", label: "Server actions" },
    { id: "layout", label: "Layouts" },
    ...react,
  ],
  nestjs: [
    { id: "controller", label: "Controllers" },
    { id: "service", label: "Services" },
    { id: "module", label: "Modules" },
    { id: "entity", label: "Entities" },
    { id: "dto", label: "DTOs" },
    { id: "guard", label: "Guards" },
    { id: "interceptor", label: "Interceptors" },
    { id: "pipe", label: "Pipes" },
    { id: "middleware", label: "Middleware" },
    { id: "filter", label: "Filters" },
    configuration, ...generic,
  ],
  react,
  express: [
    { id: "router", label: "Routers" },
    { id: "controller", label: "Controllers" },
    { id: "service", label: "Services" },
    { id: "model", label: "Models" },
    { id: "middleware", label: "Middleware" },
    { id: "utility", label: "Utilities" },
    configuration, ...generic,
  ],
};

export function categoriesFor(adapter: string) {
  return taxonomies[adapter] ?? generic;
}

export function frameworkLabel(adapter: string): string {
  return ({ nextjs: "Next.js", nestjs: "NestJS", react: "React", express: "Express", generic: "Generic" } as Readonly<Record<string, string>>)[adapter] ?? adapter;
}
