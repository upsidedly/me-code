// @effect-diagnostics nodeBuiltinImport:off -- The packaged app launches its local update helper.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import { app } from "electron";
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as ElectronUpdater from "../electron/ElectronUpdater.ts";

interface NightlyOffer {
  readonly version: string;
  readonly sha: string;
  readonly releaseNotes: string;
  readonly releaseName: string;
}

function decodeOffer(value: unknown): NightlyOffer {
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    typeof value.version !== "string" ||
    !/^\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/.test(value.version) ||
    !("sha" in value) ||
    typeof value.sha !== "string" ||
    !/^[a-f0-9]{7,40}$/.test(value.sha) ||
    !("releaseNotes" in value) ||
    typeof value.releaseNotes !== "string" ||
    !("releaseName" in value) ||
    typeof value.releaseName !== "string"
  ) {
    throw new Error("The local update helper returned an invalid release.");
  }
  return {
    version: value.version,
    sha: value.sha,
    releaseNotes: value.releaseNotes,
    releaseName: value.releaseName,
  };
}

export const make = Effect.gen(function* () {
  const platform = yield* HostProcess.Platform;
  const resources = process.resourcesPath;
  const script = NodePath.join(resources, "me-code-nightly.py");
  const config = NodePath.join(resources, "me-code-nightly.json");
  if (
    platform !== "darwin" ||
    !app.isPackaged ||
    !NodeFS.existsSync(script) ||
    !NodeFS.existsSync(config)
  ) {
    return ElectronUpdater.make;
  }

  const installed = NodePath.dirname(NodePath.dirname(NodePath.dirname(app.getPath("exe"))));
  const configuredHome = yield* Config.String("T3CODE_HOME").pipe(Config.withDefault(""));
  const base = configuredHome || NodePath.join(app.getPath("home"), ".me-code");
  const runtime = NodePath.join(base, "runtime", "nightly");
  const events = new NodeEvents.EventEmitter();
  let offer: NightlyOffer | null = null;
  let built: NightlyOffer | null = null;

  const invoke = (
    operation: "check" | "build" | "install",
    args: ReadonlyArray<string>,
    signal: AbortSignal,
  ) =>
    new Promise<unknown>((resolve, reject) => {
      NodeChildProcess.execFile(
        "/usr/bin/env",
        ["python3", script, config, runtime, installed, base, operation, ...args],
        {
          signal,
          env: { ...process.env, PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" },
          timeout: operation === "build" ? 60 * 60 * 1000 : 90 * 1000,
          maxBuffer: 128 * 1024,
        },
        (error, stdout, stderr) => {
          if (error) {
            reject(new Error(stderr.trim() || error.message));
            return;
          }
          try {
            resolve(JSON.parse(stdout));
          } catch (cause) {
            reject(cause);
          }
        },
      );
    });

  const ignoreUpdateSetting = Effect.fn("MeCodeNightlyUpdater.ignoreUpdateSetting")(
    () => Effect.void,
  );
  return ElectronUpdater.ElectronUpdater.of({
    localBuild: true,
    setFeedURL: ignoreUpdateSetting,
    setAutoDownload: ignoreUpdateSetting,
    setAutoInstallOnAppQuit: ignoreUpdateSetting,
    setChannel: ignoreUpdateSetting,
    setAllowPrerelease: ignoreUpdateSetting,
    allowDowngrade: Effect.succeed(false),
    setAllowDowngrade: ignoreUpdateSetting,
    setFullChangelog: ignoreUpdateSetting,
    setDisableDifferentialDownload: ignoreUpdateSetting,
    checkForUpdates: Effect.tryPromise({
      try: async (signal) => {
        events.emit("checking-for-update");
        const next = await invoke("check", [], signal);
        offer = next === null ? null : decodeOffer(next);
        if (built) events.emit("update-available", built);
        else if (offer) events.emit("update-available", offer);
        else events.emit("update-not-available");
      },
      catch: (cause) =>
        new ElectronUpdater.ElectronUpdaterCheckForUpdatesError({ channel: "nightly", cause }),
    }),
    downloadUpdate: Effect.tryPromise({
      try: async (signal) => {
        const target = offer;
        if (!target) throw new Error("Check for the latest nightly before building.");
        await invoke("build", [target.version, target.sha], signal);
        built = target;
        events.emit("update-downloaded", target);
      },
      catch: (cause) =>
        new ElectronUpdater.ElectronUpdaterDownloadUpdateError({ channel: "nightly", cause }),
    }),
    quitAndInstall: Effect.fn("MeCodeNightlyUpdater.quitAndInstall")((options) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!built) throw new Error("Build the nightly before restarting.");
          await invoke("install", [built.version], signal);
          app.relaunch({ execPath: NodePath.join(installed, "Contents", "MacOS", "Me Code") });
          app.quit();
        },
        catch: (cause) =>
          new ElectronUpdater.ElectronUpdaterQuitAndInstallError({
            ...options,
            channel: "nightly",
            cause,
          }),
      }),
    ),
    on: Effect.fn("MeCodeNightlyUpdater.on")((name, listener) => {
      const callback = listener as (...args: ReadonlyArray<unknown>) => void;
      return Effect.acquireRelease(
        Effect.sync(() => events.on(name, callback)),
        () =>
          Effect.sync(() => {
            events.removeListener(name, callback);
          }),
      ).pipe(Effect.asVoid);
    }),
  });
});
