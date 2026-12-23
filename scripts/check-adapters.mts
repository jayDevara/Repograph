import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseRepository } from "../parser/index.mts";
import { validateParseResult } from "../parser/data.mts";
import { categoriesFor } from "../adapters/taxonomy.mts";

const temporaryDirectory = await realpath(tmpdir());
async function fixture(dependencies: Record<string, string>, sources: Record<string, string>) {
  const root = await mkdtemp(join(temporaryDirectory, "repograph-adapters-"));
  try {
    await writeFile(join(root, "package.json"), JSON.stringify({ dependencies }));
    for (const [path, contents] of Object.entries(sources)) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents);
    }
    return validateParseResult(await parseRepository(root));
  } finally {
    if (dirname(root) !== temporaryDirectory) throw new Error("Refusing cleanup outside temporary directory.");
    await rm(root, { recursive: true, force: true });
  }
}

const next = await fixture({ next: "16", react: "19", "@nestjs/core": "11" }, {
  "app/(shop)/products/[id]/page.tsx": "export default function Page() { return <div />; }",
  "app/api/products/[id]/route.ts": "export async function GET() {} const remove = () => {}; export { remove as DELETE }; export { POST } from './external'; export const PATCH = makeHandler();",
  "app/(shop)/layout.tsx": "export default function Layout() { return null; }",
  "app/actions.ts": "'use server'; export async function save() {}",
  "app/inline.ts": "export async function save() { 'use server'; }",
  "app/_private/page.tsx": "export default function Private() { return null; }",
  "app/(.)products/page.tsx": "export default function Intercept() { return null; }",
  "app/@sidebar/search/page.tsx": "export default function Search() { return null; }",
  "app/docs/[[...slug]]/page.tsx": "export default function Docs() { return null; }",
  "pages/about.tsx": "export default function About() { return null; }",
  "pages/blog/index.tsx": "export default function Blog() { return null; }",
  "pages/_app.tsx": "export default function App() { return null; }",
  "pages/api/legacy.ts": "export default function handler(req, res) { res.end(); }",
  "components/button.tsx": "export function Button() { return <button />; }",
  "next.config.ts": "const config = { basePath: '/store' }; export default config;",
});
assert.equal(next.adapter, "nextjs", "Detection order must put Next.js first.");
assert.deepEqual(next.routes.map(({ method, path }) => [method, path]).sort(), [
  ["GET", "/store/products/[id]"], ["GET", "/store/api/products/[id]"], ["DELETE", "/store/api/products/[id]"],
  ["GET", "/store/search"], ["GET", "/store/docs/[[...slug]]"], ["GET", "/store/about"], ["GET", "/store/blog"],
].sort());
assert.equal(next.roles.filter((entry) => entry.role === "server-action").length, 2);
assert.equal(next.roles.filter((entry) => entry.role === "api").length, 2);
assert.equal(next.roles.find((entry) => entry.file === "app/_private/page.tsx")?.role, "typescript");
assert.deepEqual(categoriesFor(next.adapter).slice(0, 3).map((entry) => entry.label), ["Page routes", "API endpoints", "Server actions"]);
const unknownNextConfig = await fixture({ next: "16" }, {
  "app/page.tsx": "export default function Page() { return null; }",
  "next.config.mjs": "export default withPlugin({basePath: process.env.BASE_PATH});",
});
assert.equal(unknownNextConfig.routes.length, 0);

const nestSources = {
  "src/cats.controller.ts": `import { Controller as C, Get as G, Post, Delete, Version } from '@nestjs/common';
    @C(['cats', 'kittens']) export class CatsController {
      @G(':id') one() {} @Post() create() {} @Delete(pathFromConfig) remove() {} @G('versioned') @Version('1') versioned() {}
    }
    @C(dynamicPrefix) class UnknownController { @G('x') unknown() {} }
    @C({path: 'dogs'}) class DogsController { @G(['', ':id']) dogs() {} }
    @C({path: 'hosted', host: ':tenant.example.com'}) class Hosted { @G() home() {} }`,
  "src/users.controller.ts": "import * as N from '@nestjs/common'; @N.Controller('users') class Users { @N.Get() all() {} }",
  "src/fake.controller.ts": "function Controller(p) {return p;} function Get(p) {return p;} @Controller('fake') class Fake { @Get('invented') nope() {} }",
  "src/cats.service.ts": "export class CatsService {}",
  "src/app.module.ts": "export class AppModule {}",
  "src/cat.entity.ts": "export class Cat {}",
  "src/main.ts": "import { NestFactory } from '@nestjs/core'; async function main() { const app = await NestFactory.create(AppModule); app.setGlobalPrefix('api'); await app.listen(3000); }",
};
const nest = await fixture({ "@nestjs/core": "11", react: "19" }, nestSources);
assert.equal(nest.adapter, "nestjs");
assert.deepEqual(nest.routes.map(({ method, path }) => [method, path]).sort(), [
  ["GET", "/api/cats/:id"], ["GET", "/api/kittens/:id"], ["POST", "/api/cats"], ["POST", "/api/kittens"],
  ["GET", "/api/dogs"], ["GET", "/api/dogs/:id"], ["GET", "/api/users"],
].sort());
assert.deepEqual(categoriesFor(nest.adapter).slice(0, 4).map((entry) => entry.label), ["Controllers", "Services", "Modules", "Entities"]);
assert.equal(nest.roles.filter((entry) => entry.role === "controller").length, 3);
for (const main of [
  "app.setGlobalPrefix(process.env.PREFIX);",
  "app['setGlobalPrefix'](process.env.PREFIX);",
  "app.setGlobalPrefix('api', {exclude: ['health']});",
  "app.enableVersioning();",
  "import { RouterModule as Router } from '@nestjs/core'; Router.register([{path: 'v1', module: AppModule}]);",
]) {
  const result = await fixture({ "@nestjs/core": "11" }, { ...nestSources, "src/main.ts": main });
  assert.equal(result.routes.length, 0, `Unrecoverable configuration must suppress routes: ${main}`);
}
const react = await fixture({ react: "19" }, { "src/button.tsx": "export const Button = () => <button />;", "src/useThing.ts": "export function useThing() {}" });
assert.equal(react.adapter, "react");
assert.deepEqual(react.roles.map((entry) => entry.role), ["component", "hook"]);
assert.equal(react.routes.length, 0);
const generic = await fixture({}, { "app/page.tsx": "export default function Page() {return <div />;}", "main.js": "export {};" });
assert.equal(generic.adapter, "generic");
assert.equal(generic.routes.length, 0);
assert.deepEqual(generic.roles.map((entry) => entry.role), ["typescript", "javascript"]);
assert.throws(() => validateParseResult({ ...nest, roles: nest.roles.slice(1) }), /roles/);
assert.throws(() => validateParseResult({ ...nest, routes: [{ file: 'missing.ts', method: 'GET', path: '/' }] }), /routes/);
const { roles: oldRoles, routes: oldRoutes, ...legacy } = generic;
assert(oldRoles && oldRoutes);
assert.deepEqual(validateParseResult(legacy).roles, generic.roles);
const invalidConfig = await fixture({ next: "16" }, {
  "app/page.tsx": "export default function Page() { return null; }",
  "next.config.ts": "const config = {}; config.basePath = process.env.BASE; export default config;",
});
assert.equal(invalidConfig.routes.length, 0);
const srcRoot = await fixture({ next: "16" }, {
  "src/app/page.tsx": "export default function Page() {return null;}",
  "src/pages/info.tsx": "export default function Info() {return null;}",
});
assert.deepEqual(srcRoot.routes.map((route) => route.path).sort(), ["/", "/info"]);
const shadowedSrc = await fixture({ next: "16" }, {
  "app/README.md": "The root app directory takes precedence even without source files.",
  "src/app/page.tsx": "export default function Page() {return null;}",
});
assert.equal(shadowedSrc.routes.length, 0);
const expressSources: Record<string, string> = {};
for (const [role, directories] of Object.entries({
  router: ["route", "routes", "router", "routers"],
  controller: ["controller", "controllers"], service: ["service", "services"],
  model: ["model", "models"], middleware: ["middleware", "middlewares"],
  configuration: ["config", "configs"], utility: ["util", "utils", "utility", "utilities"],
})) {
  for (const directory of directories) expressSources[`src/${directory}/nested/${role}.js`] = "module.exports = {};";
}
expressSources["app.js"] = "const app = require('express')(); app.get('/literal', () => {}); module.exports = app;";
expressSources["src/constructor/javascript.js"] = "module.exports = {};";
expressSources["src/controllers-other/javascript.js"] = "module.exports = {};";
const express = await fixture({ express: "5" }, expressSources);
assert.equal(express.adapter, "express");
assert.deepEqual(express.routes, [], "Even literal Express routes remain absent.");
assert(express.files.every((file) => file.module === file.path.slice(0, file.path.lastIndexOf("/")) || file.module === "."));
for (const entry of express.roles) {
  assert.equal(entry.role, entry.file === "app.js" ? "javascript" : entry.file.split("/").pop()?.replace(".js", ""));
}
assert.deepEqual(categoriesFor("express").slice(0, 4).map((entry) => entry.label), ["Routers", "Controllers", "Services", "Models"]);
for (const [dependency, expected] of [["next", "nextjs"], ["@nestjs/core", "nestjs"], ["react", "react"]]) {
  assert.equal((await fixture({ express: "5", [dependency]: "1" }, { "app.js": "module.exports = {};" })).adapter, expected);
}
console.log("Adapter checks passed: detection order, exact syntax, roles, route omissions, configuration, generic fallback and legacy snapshots.");
