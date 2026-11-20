// @effect-diagnostics nodeBuiltinImport:off globalProcess:off -- Fork isolation must precede Electron, Clerk and the Effect runtime.
const meCodePath = require("node:path");
const meCodeOS = require("node:os");
if (process.resourcesPath && !process.env.ME_CODE_TWIG_EXECUTABLE) {
  process.env.ME_CODE_TWIG_EXECUTABLE = meCodePath.join(process.resourcesPath, "bin", "git-twig");
}
process.env.T3CODE_HOME =
  process.env.ME_CODE_HOME?.trim() || meCodePath.join(meCodeOS.homedir(), ".me-code");
process.env.T3CODE_DISABLE_AUTO_UPDATE = "true";
process.env.T3CODE_TELEMETRY_ENABLED = "false";
delete process.env.T3CODE_PORT;
delete process.env.VITE_DEV_SERVER_URL;
require("./compileCache.cjs");
require("./main.cjs");
