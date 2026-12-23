import { posix } from "node:path";
import type { RepositoryAdapter } from "../parser/adapter.mts";
import { configurationFile } from "./syntax.mts";

const directoryRoles: Readonly<Record<string, string>> = {
  route: "router", routes: "router", router: "router", routers: "router",
  controller: "controller", controllers: "controller",
  service: "service", services: "service",
  model: "model", models: "model",
  middleware: "middleware", middlewares: "middleware",
  config: "configuration", configs: "configuration",
  util: "utility", utils: "utility", utility: "utility", utilities: "utility",
};

export const expressAdapter: RepositoryAdapter = {
  name: "express",
  moduleForFile: (file) => posix.dirname(file.path),
  inspectFile(file) {
    // The closest recognised ancestor describes nested files without flattening modules.
    const directory = posix.dirname(file.path).split("/").reverse().find((part) => Object.hasOwn(directoryRoles, part));
    const role = configurationFile(file.path) ? "configuration" : directory ? directoryRoles[directory] : file.language;
    return { role, routes: [] };
  },
};
