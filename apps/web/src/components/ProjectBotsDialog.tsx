import { ThreadAutomationsPanel } from "./chat/ThreadAutomationsPanel";
import { BotAvatar } from "./BotAvatar";
import { PikminAvatar } from "./PikminAvatar";
import { canDetachThread } from "./Sidebar.logic";
import { ArrowLeftIcon, ChevronRightIcon } from "lucide-react";
import { openNewBotAgent } from "./NewBotAgentDialog";
import { meCodeAgentCopy } from "@t3tools/contracts";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { randomUUID, newProjectId } from "../lib/utils";
import { requestConfirmDialog } from "../confirmDialog";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { useEnvironment, useEnvironmentProviders } from "../state/environments";
import { useState } from "react";
import { create } from "zustand";
import { Link, useNavigate } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  CommandId,
  ProjectId,
  meCodeCopy as copy,
  meCodeExtraCopy as extra,
  type EnvironmentId,
  type ProjectBotCommand,
  type ProjectBotDetail,
  type ProjectBotMemory,
  type ProjectBotSummary,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { pikminSpecies } from "@t3tools/shared/pikminions";
import { buildThreadRouteParams } from "../threadRoutes";
import { botEnvironment, useProjectBots } from "../state/bots";
import { useEnvironmentQuery } from "../state/query";
import { useAtomCommand } from "../state/use-atom-command";
import { readThreadShell, useProjects } from "../state/entities";
import { useEnvironmentScope } from "../state/session";
import { filesystemEnvironment, useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Toggle, ToggleGroup } from "./ui/toggle-group";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "./ui/dialog";

type Request = {
  environmentId: EnvironmentId;
  threadRef?: ScopedThreadRef;
  mode?: "adopt" | "move";
  botId?: string;
  rename?: boolean;
};
const useRequest = create<{ request: Request | null }>(() => ({ request: null }));
export const openProjectBots = (request: Request) => useRequest.setState({ request });
const close = () => useRequest.setState({ request: null });
const format = (value: string, values: Record<string, string | number>) =>
  value.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));
const commandId = () => CommandId.make(`me-code:${randomUUID()}`);
const statusLabel = (phase: ProjectBotSummary["phase"]) =>
  ({
    ready: extra.statusReady,
    working: extra.statusWorking,
    waiting: extra.statusWaiting,
    failed: extra.statusFailed,
    retired: extra.statusRetired,
    unavailable: extra.statusUnavailable,
  })[phase];

export function ProjectBotsDialogHost() {
  const request = useRequest((state) => state.request);
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-w-xl" motion="fade">
        {request !== null && (
          <BotManager
            key={`${request.environmentId}:${request.mode ?? "roster"}:${request.threadRef?.threadId ?? ""}`}
            request={request}
          />
        )}
      </DialogPopup>
    </Dialog>
  );
}

function BotManager({ request }: { request: Request }) {
  const { environmentId } = request;
  const now = Date.parse(useNowMinute());
  const roster = useProjectBots(environmentId);
  const serverConfig = useEnvironment(environmentId)?.serverConfig;
  const providers = useEnvironmentProviders().get(environmentId) ?? [];
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const command = useAtomCommand(botEnvironment.command, { reportFailure: false });
  const [selected, setSelected] = useState<string | null>(request.botId ?? null);
  const [view, setView] = useState<"roster" | "projects" | "folder">(
    request.mode ? "projects" : "roster",
  );
  const [destination, setDestination] = useState<ProjectId | "scratch" | null>(() =>
    request.threadRef ? (readThreadShell(request.threadRef)?.projectId ?? null) : null,
  );
  const [rosterSearch, setRosterSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === environmentId &&
      !project.isScratch &&
      (request.mode !== "adopt" ||
        project.id === (request.threadRef ? readThreadShell(request.threadRef)?.projectId : null)),
  );
  const thread = request.threadRef ? readThreadShell(request.threadRef) : null;
  const canMoveToNoProject =
    request.mode === "move" &&
    thread !== null &&
    !!serverConfig?.scratchWorkspaceRoot &&
    canDetachThread(thread) &&
    projects.some((project) => project.id === thread.projectId) &&
    roster.data?.bots.some((bot) => bot.currentThreadId === thread.id) === false;
  const moveToNoProject = destination === "scratch" && canMoveToNoProject;
  const detail = useEnvironmentQuery(
    selected === null
      ? null
      : botEnvironment.detail({ environmentId, input: { target: selected } }),
  );
  const navigate = useNavigate();
  const openThread = (threadId: ThreadId) => {
    close();
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  };
  const run = async (input: ProjectBotCommand, open = false) => {
    if (busy || !canOperate) return false;
    setBusy(true);
    setError(null);
    try {
      const result = await command({ environmentId, input });
      if (result._tag === "Failure") {
        setError(String(squashAtomCommandFailure(result)));
        return false;
      }
      if (open && result.value.threadId !== null) openThread(result.value.threadId);
      else if (result.value.bot !== null) {
        setSelected(result.value.bot.id);
        setView("roster");
        detail.refresh();
      }
      return true;
    } finally {
      setBusy(false);
    }
  };
  const isRoster = view === "roster" && selected === null;
  const describedBot = view === "roster" && selected !== null ? detail.data?.bot : undefined;
  const heading =
    request.mode === "move"
      ? copy.projects.reassign
      : request.mode === "adopt"
        ? copy.bots.promoteToProjectBot
        : copy.bots.rosterHeading;
  const chosenProject = projects.find((project) => project.id === destination);
  const modelSelection =
    serverConfig && chosenProject
      ? resolveNewThreadModelSelection({
          defaultSelection:
            resolveProjectSettings(serverConfig.settings, chosenProject.id, chosenProject).settings
              .defaultModelSelection ??
            resolveProjectDefaultProviderModelSelection(
              providers,
              serverConfig.settings,
              chosenProject.id,
            ),
          fallbackSelection: serverConfig.settings.fallbackModelSelection ?? null,
          providers: providers,
          settings: serverConfig.settings,
          projectId: chosenProject.id,
          now,
        }).selection
      : null;
  return (
    <>
      <DialogHeader>
        {describedBot ? (
          <div className="flex min-w-0 items-center gap-2 pe-8">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={copy.common.back}
              onClick={() => setSelected(null)}
            >
              <ArrowLeftIcon />
            </Button>
            <BotAvatar
              bot={describedBot}
              className="size-10"
              portrait
              animated={!describedBot.retired && describedBot.phase !== "unavailable"}
            />
            <div className="min-w-0">
              <DialogTitle>{describedBot.name}</DialogTitle>
              <DialogDescription>
                {describedBot.name !== describedBot.projectTitle
                  ? `${describedBot.projectTitle} · `
                  : ""}
                {statusLabel(describedBot.phase)}
              </DialogDescription>
            </div>
          </div>
        ) : (
          <>
            <DialogTitle>{heading}</DialogTitle>
            <DialogDescription className={isRoster ? "sr-only" : undefined}>
              {request.mode === "move"
                ? format(extra.moveHelp, { bot: thread?.title ?? heading })
                : extra.createBotHelp}
            </DialogDescription>
          </>
        )}
        {isRoster && (roster.data?.bots.length ?? 0) > 0 ? (
          <Input
            type="search"
            aria-label={copy.routing.recipientPlaceholder}
            placeholder={copy.routing.recipientPlaceholder}
            value={rosterSearch}
            onChange={(event) => setRosterSearch(event.target.value)}
          />
        ) : null}
      </DialogHeader>
      <DialogPanel>
        {error !== null && (
          <div role="alert" className="space-y-1 text-sm text-destructive">
            <p>{error}</p>
            <Button
              variant="ghost"
              onClick={() => {
                detail.refresh();
                roster.refresh();
                setError(null);
              }}
            >
              {extra.retry}
            </Button>
          </div>
        )}
        {view === "folder" ? (
          <ProjectFolderBrowser
            environmentId={environmentId}
            initialPath={
              chosenProject?.workspaceRoot ??
              projects.find((p) => p.id === thread?.projectId)?.workspaceRoot ??
              "~/"
            }
            onRegistered={(id) => {
              setDestination(id);
              setView("projects");
            }}
            onBack={() => setView("projects")}
          />
        ) : view === "projects" ? (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setView("roster");
                setDestination(null);
              }}
            >
              {copy.common.back}
            </Button>
            <div className="space-y-1" aria-label={copy.routing.projectLabel}>
              {projects.length === 0 && (
                <p className="text-sm text-muted-foreground">{copy.projects.empty}</p>
              )}
              {projects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  aria-pressed={destination === project.id}
                  onClick={() => setDestination(project.id)}
                  className={`w-full rounded-lg border p-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${destination === project.id ? "border-ring bg-muted" : "border-transparent hover:bg-muted"}`}
                >
                  <span className="block text-sm font-medium">{project.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {project.workspaceRoot}
                  </span>
                </button>
              ))}
              {canMoveToNoProject && (
                <button
                  type="button"
                  aria-pressed={moveToNoProject}
                  onClick={() => setDestination("scratch")}
                  className={`w-full rounded-lg border p-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${moveToNoProject ? "border-ring bg-muted" : "border-transparent hover:bg-muted"}`}
                >
                  <span className="block text-sm font-medium">No project</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {copy.projects.keepWorkingFolder}
                  </span>
                </button>
              )}
            </div>
            {canOperate && request.mode !== "adopt" && (
              <Button variant="outline" onClick={() => setView("folder")}>
                {copy.projects.registerFolder}
              </Button>
            )}
            {request.mode === "move" && chosenProject && (
              <dl className="space-y-2 rounded-lg bg-muted p-3 text-sm">
                <dt className="text-muted-foreground">{copy.projects.reassignCurrentFolder}</dt>
                <dd className="break-all">
                  {thread?.worktreePath ??
                    projects.find((p) => p.id === thread?.projectId)?.workspaceRoot}
                </dd>
                <dt className="text-muted-foreground">{copy.projects.reassignNewFolder}</dt>
                <dd className="break-all">{chosenProject.workspaceRoot}</dd>
              </dl>
            )}
            <Button
              disabled={
                (!chosenProject && !moveToNoProject) ||
                busy ||
                !canOperate ||
                (request.mode !== "move" &&
                  (roster.data?.bots.some((bot) => bot.projectId === destination) ?? false))
              }
              onClick={() => {
                if (destination === "scratch") {
                  if (moveToNoProject && thread)
                    void run(
                      {
                        type: "move",
                        commandId: commandId(),
                        threadId: thread.id,
                        projectId: null,
                        expectedProjectId: thread.projectId,
                      },
                      true,
                    );
                  return;
                }
                if (!destination) return;
                if (request.mode === "move" && request.threadRef)
                  void run(
                    {
                      type: "move",
                      commandId: commandId(),
                      threadId: request.threadRef.threadId,
                      projectId: destination,
                    },
                    true,
                  );
                else
                  void run(
                    {
                      type: "create",
                      commandId: commandId(),
                      projectId: destination,
                      ...(modelSelection === null ? {} : { modelSelection }),
                      ...(request.mode === "adopt" && thread ? { threadId: thread.id } : {}),
                    },
                    true,
                  );
              }}
            >
              {busy
                ? copy.common.saving
                : request.mode === "move"
                  ? copy.projects.reassignAction
                  : request.mode === "adopt"
                    ? copy.bots.promoteToProjectBot
                    : copy.bots.createProjectBot}
            </Button>
          </>
        ) : selected !== null ? (
          <>
            {!describedBot && (
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                <ArrowLeftIcon />
                {copy.common.back}
              </Button>
            )}
            {detail.error && (
              <p role="alert" className="text-sm text-destructive">
                {detail.error}
              </p>
            )}
            {detail.data ? (
              <BotDetail
                rename={request.rename === true}
                key={detail.data.bot.id}
                detail={detail.data}
                environmentId={environmentId}
                canOperate={canOperate}
                busy={busy}
                run={run}
                openThread={openThread}
                newAgent={() => {
                  close();
                  openNewBotAgent({ environmentId, bot: detail.data!.bot });
                }}
              />
            ) : (
              <p className="text-sm text-muted-foreground">{copy.common.loading}</p>
            )}
          </>
        ) : (
          <>
            {roster.error && (
              <p role="alert" className="text-sm text-destructive">
                {roster.error}
              </p>
            )}
            {roster.isPending && roster.data === null && (
              <p className="text-sm text-muted-foreground">{copy.common.loading}</p>
            )}
            {roster.data?.bots.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {copy.bots.rosterEmpty}
              </p>
            )}
            {roster.data ? (
              <BotRoster bots={roster.data.bots} query={rosterSearch} onSelect={setSelected} />
            ) : null}
          </>
        )}
      </DialogPanel>
      {describedBot ? (
        <DialogFooter>
          <Button
            disabled={describedBot.phase === "unavailable"}
            onClick={() => openThread(describedBot.currentThreadId)}
          >
            {copy.workers.openThread}
          </Button>
        </DialogFooter>
      ) : isRoster && canOperate ? (
        <DialogFooter>
          <Button variant="outline" onClick={() => setView("projects")}>
            {copy.bots.createProjectBot}
          </Button>
        </DialogFooter>
      ) : null}
    </>
  );
}

function BotRoster({
  bots,
  query,
  onSelect,
}: {
  bots: ReadonlyArray<ProjectBotSummary>;
  query: string;
  onSelect: (botId: string) => void;
}) {
  const search = query.trim().toLowerCase();
  const matches = bots
    .filter(
      (bot) =>
        bot.name.toLowerCase().includes(search) || bot.projectTitle.toLowerCase().includes(search),
    )
    .sort(
      (a, b) =>
        (b.lastActivityAt ?? b.updatedAt).localeCompare(a.lastActivityAt ?? a.updatedAt) ||
        a.name.localeCompare(b.name),
    );
  const groups = [
    { title: copy.bots.pinnedSection, bots: matches.filter((bot) => bot.pinned && !bot.retired) },
    {
      title: copy.bots.activeSection,
      bots: matches.filter((bot) => bot.active && !bot.pinned && !bot.retired),
    },
    {
      title: copy.bots.inactiveSection,
      bots: matches.filter((bot) => !bot.active && !bot.pinned && !bot.retired),
    },
    { title: copy.bots.retiredHeading, bots: matches.filter((bot) => bot.retired) },
  ];

  if (bots.length > 0 && matches.length === 0) {
    return (
      <p role="status" className="py-6 text-center text-sm text-muted-foreground">
        {copy.routing.noMatches}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {groups.map((group) =>
        group.bots.length > 0 ? (
          <section key={group.title} aria-label={group.title}>
            <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group.title}</h3>
            <ul>
              {group.bots.map((bot) => (
                <li key={bot.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(bot.id)}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <BotAvatar bot={bot} animated={!bot.retired && bot.phase !== "unavailable"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{bot.name}</span>
                      {bot.name !== bot.projectTitle ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {bot.projectTitle}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {statusLabel(bot.phase)}
                    </span>
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3 shrink-0 text-muted-foreground/70"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}

type Run = (input: ProjectBotCommand, open?: boolean) => Promise<boolean>;
function BotDetail({
  detail,
  environmentId,
  canOperate,
  busy,
  run,
  openThread,
  newAgent,
  rename,
}: {
  detail: ProjectBotDetail;
  environmentId: EnvironmentId;
  canOperate: boolean;
  busy: boolean;
  run: Run;
  openThread: (id: ThreadId) => void;
  newAgent: () => void;
  rename: boolean;
}) {
  const { bot } = detail;
  const avatarStyle = useClientSettings((settings) => settings.botAvatarStyle);
  const [section, setSection] = useState<
    "memory" | "sessions" | "appearance" | "workers" | "routines"
  >(rename ? "appearance" : "memory");
  const [editing, setEditing] = useState<ProjectBotMemory | "new" | null>(null);
  const [renaming, setRenaming] = useState(rename);
  const [name, setName] = useState(bot.name);
  return (
    <div className="space-y-4">
      {bot.retired && <p className="text-sm text-muted-foreground">{extra.retiredHelp}</p>}
      <div className="overflow-x-auto">
        <ToggleGroup
          aria-label={copy.bots.rosterHeading}
          value={[section]}
          onValueChange={([value]) => {
            if (
              value === "memory" ||
              value === "workers" ||
              value === "sessions" ||
              value === "routines" ||
              value === "appearance"
            ) {
              setSection(value);
              setEditing(null);
            }
          }}
        >
          <Toggle value="memory">{copy.memory.heading}</Toggle>
          <Toggle value="workers">{copy.workers.heading}</Toggle>
          <Toggle value="sessions">{copy.sessions.historyHeading}</Toggle>
          <Toggle value="routines">Routines</Toggle>
          <Toggle value="appearance">{extra.appearance}</Toggle>
        </ToggleGroup>
      </div>
      {section === "routines" && (
        <ThreadAutomationsPanel
          environmentId={environmentId}
          threadId={bot.currentThreadId}
          sessionThreadIds={detail.sessions.map((session) => session.threadId)}
          onOpenSettings={close}
        />
      )}
      {section === "memory" && (
        <>
          <p className="text-sm text-muted-foreground">{copy.memory.help}</p>
          {editing !== null ? (
            <MemoryEditor
              key={editing === "new" ? "new" : editing.id}
              bot={bot}
              entry={editing === "new" ? null : editing}
              busy={busy}
              onCancel={() => setEditing(null)}
              current={
                editing === "new"
                  ? null
                  : (detail.memory.find((entry) => entry.id === editing.id) ?? null)
              }
              onSave={async (input) => {
                const saved = await run(input);
                if (saved) setEditing(null);
                return saved;
              }}
            />
          ) : (
            <>
              {detail.memory.length === 0 && (
                <p className="text-sm text-muted-foreground">{copy.memory.empty}</p>
              )}
              {detail.memory.map((entry) => (
                <article key={entry.id} className="space-y-2 rounded-lg border p-3">
                  <h3 className="text-sm font-medium">{entry.title}</h3>
                  <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {entry.content}
                  </p>
                  {canOperate && (
                    <div className="flex gap-1">
                      <Button variant="ghost" disabled={busy} onClick={() => setEditing(entry)}>
                        {copy.common.edit}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await requestConfirmDialog(
                              `${copy.memory.deleteConfirmTitle}\n${format(copy.memory.deleteConfirmBody, { bot: bot.name })}`,
                              { variant: "destructive" },
                            )
                          )
                            await run({
                              type: "memory.remove",
                              commandId: commandId(),
                              botId: bot.id,
                              id: entry.id,
                              expectedRevision: entry.revision,
                            });
                        }}
                      >
                        {copy.common.delete}
                      </Button>
                    </div>
                  )}
                </article>
              ))}
              {canOperate && (
                <Button
                  variant="outline"
                  disabled={busy || detail.memory.length >= 64}
                  onClick={() => setEditing("new")}
                >
                  {copy.memory.add}
                </Button>
              )}
            </>
          )}
        </>
      )}
      {section === "workers" && (
        <>
          {canOperate && (
            <Button
              variant="outline"
              disabled={busy || bot.retired || bot.phase === "unavailable"}
              onClick={newAgent}
            >
              {meCodeAgentCopy.newAgent}
            </Button>
          )}
          {detail.workers.length === 0 && (
            <p className="text-sm text-muted-foreground">{copy.workers.empty}</p>
          )}
          {detail.workers.map((worker) => (
            <button
              key={worker.threadId}
              type="button"
              onClick={() => openThread(worker.threadId)}
              className="flex w-full justify-between gap-2 rounded-lg p-3 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span>{worker.title}</span>
              <span className="text-muted-foreground">{statusLabel(worker.phase)}</span>
            </button>
          ))}
        </>
      )}
      {section === "sessions" && (
        <>
          <p className="text-sm text-muted-foreground">{copy.sessions.newSessionHelp}</p>
          {canOperate && (
            <Button
              variant="outline"
              disabled={busy || bot.retired || bot.phase === "working" || bot.phase === "waiting"}
              onClick={() =>
                void run({ type: "new-session", commandId: commandId(), botId: bot.id }, true)
              }
            >
              {copy.sessions.newSession}
            </Button>
          )}
          {detail.sessions.map((session) => (
            <button
              key={session.threadId}
              type="button"
              onClick={() => openThread(session.threadId)}
              className="block w-full rounded-lg p-3 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {session.threadId === bot.currentThreadId
                ? extra.currentSession
                : new Date(session.createdAt).toLocaleString()}
            </button>
          ))}
        </>
      )}
      {section === "appearance" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{copy.bots.avatars}</p>
              <p className="text-xs text-muted-foreground">
                {avatarStyle === "pikmin" ? copy.bots.pikmins : "Open Bot Avatar"}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              render={<Link to="/settings/appearance" onClick={close} />}
            >
              Settings
            </Button>
          </div>
          {avatarStyle === "pikmin" && (
            <>
              <div aria-label={copy.bots.pikmins} className="grid grid-cols-3 gap-1 sm:grid-cols-5">
                {pikminSpecies.map((species) => (
                  <button
                    key={species}
                    type="button"
                    aria-pressed={bot.species === species}
                    disabled={!canOperate || busy}
                    onClick={() =>
                      void run({
                        type: "update",
                        commandId: commandId(),
                        botId: bot.id,
                        expectedRevision: bot.revision,
                        species,
                      })
                    }
                    className={`flex flex-col items-center gap-1 rounded-(--control-radius) border p-2 text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 ${bot.species === species ? "border-ring bg-muted" : "border-transparent hover:bg-muted"}`}
                  >
                    <PikminAvatar species={species} growth={bot.growth} className="size-7" />
                    {extra.species[species]}
                  </button>
                ))}
              </div>
              <fieldset>
                <legend className="mb-2 text-sm text-muted-foreground">{extra.growth}</legend>
                <div className="flex flex-wrap gap-1">
                  {(["reference", "leaf", "bud", "flower"] as const).map((growth) => (
                    <Button
                      key={growth}
                      size="sm"
                      aria-pressed={growth === bot.growth}
                      variant={growth === bot.growth ? "secondary" : "ghost"}
                      disabled={!canOperate || busy}
                      onClick={() =>
                        void run({
                          type: "update",
                          commandId: commandId(),
                          botId: bot.id,
                          expectedRevision: bot.revision,
                          growth,
                        })
                      }
                    >
                      {extra[growth]}
                    </Button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
        </div>
      )}
      {canOperate && (
        <div className="border-t pt-3">
          {renaming ? (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void run({
                  type: "update",
                  commandId: commandId(),
                  botId: bot.id,
                  expectedRevision: bot.revision,
                  name: name.trim(),
                }).then((saved) => {
                  if (saved) setRenaming(false);
                });
              }}
            >
              <Input
                aria-label={copy.bots.nameLabel}
                autoFocus
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
              />
              <Button type="submit" disabled={busy || !name.trim()}>
                {copy.common.save}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                {copy.common.cancel}
              </Button>
            </form>
          ) : (
            <div className="flex flex-wrap gap-1">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setName(bot.name);
                  setRenaming(true);
                }}
              >
                {copy.bots.rename}
              </Button>
              <Button
                variant="ghost"
                disabled={busy || (!bot.retired && ["working", "waiting"].includes(bot.phase))}
                onClick={() =>
                  void run({
                    type: "update",
                    commandId: commandId(),
                    botId: bot.id,
                    expectedRevision: bot.revision,
                    retired: !bot.retired,
                  })
                }
              >
                {bot.retired ? copy.bots.reactivate : copy.bots.retire}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MemoryEditor({
  bot,
  entry,
  current,
  busy,
  onSave,
  onCancel,
}: {
  bot: ProjectBotSummary;
  entry: ProjectBotMemory | null;
  current: ProjectBotMemory | null;
  busy: boolean;
  onSave: Run;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [content, setContent] = useState(entry?.content ?? "");
  const [revision, setRevision] = useState(entry?.revision ?? 0);
  const stale = entry !== null && revision !== (current?.revision ?? 0);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          type: "memory.put",
          commandId: commandId(),
          botId: bot.id,
          id: entry?.id ?? randomUUID(),
          title: title.trim(),
          content: content.trim(),
          expectedRevision: revision,
        });
      }}
    >
      {stale && (
        <div role="alert" className="rounded-lg border p-3 text-sm">
          <p>{copy.memory.conflict}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setTitle(current?.title ?? "");
              setContent(current?.content ?? "");
              setRevision(current?.revision ?? 0);
            }}
          >
            {copy.memory.conflictReload}
          </Button>
        </div>
      )}
      <Input
        aria-label={extra.memoryTitle}
        placeholder={extra.memoryTitle}
        maxLength={160}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Textarea
        aria-label={format(extra.memoryContent, { bot: bot.name })}
        placeholder={format(extra.memoryContent, { bot: bot.name })}
        maxLength={6000}
        value={content}
        onChange={(event) => setContent(event.target.value)}
      />
      <p className="text-xs text-muted-foreground">
        {format(extra.memoryLimit, { used: content.length, limit: 6000 })}
      </p>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || stale || !title.trim() || !content.trim()}>
          {copy.common.save}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          {copy.common.cancel}
        </Button>
      </div>
    </form>
  );
}

function ProjectFolderBrowser({
  environmentId,
  initialPath,
  onRegistered,
  onBack,
}: {
  environmentId: EnvironmentId;
  initialPath: string;
  onRegistered: (id: ProjectId) => void;
  onBack: () => void;
}) {
  const projects = useProjects().filter(
    (project) => project.environmentId === environmentId && !project.isScratch,
  );
  const [path, setPath] = useState(initialPath);
  const [draft, setDraft] = useState(initialPath);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const access = useFilesystemReadAccess(environmentId);
  const query = useEnvironmentQuery(
    access.canReadFiles
      ? filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: path.endsWith("/") || path.endsWith("\\") ? path : `${path}/` },
        })
      : null,
  );
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const go = (next: string) => {
    setPath(next);
    setDraft(next);
    setError(null);
  };
  const register = async () => {
    const folder = query.data?.parentPath;
    if (!folder || busy) return;
    const existing = projects.find(
      (project) => project.workspaceRoot.replace(/[\\/]+$/, "") === folder.replace(/[\\/]+$/, ""),
    );
    if (existing) {
      onRegistered(existing.id);
      return;
    }
    setBusy(true);
    setError(null);
    const id = newProjectId();
    try {
      const result = await createProject({
        environmentId,
        input: {
          projectId: id,
          title:
            folder
              .replace(/[\\/]+$/, "")
              .split(/[\\/]/)
              .at(-1) || folder,
          workspaceRoot: folder,
        },
      });
      if (result._tag === "Failure") setError(String(squashAtomCommandFailure(result)));
      else onRegistered(id);
    } finally {
      setBusy(false);
    }
  };
  const parent = query.data?.parentPath.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]+$/, "") || "/";
  return (
    <div className="space-y-3">
      <Button variant="ghost" onClick={onBack}>
        {copy.common.back}
      </Button>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          go(draft);
        }}
      >
        <Input
          aria-label={copy.projects.folderLabel}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!draft.trim()}>
          {extra.browse}
        </Button>
      </form>
      {(error || query.error || access.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || query.error || access.error}
        </p>
      )}
      <Button variant="ghost" onClick={() => go(parent)}>
        {extra.parentFolder}
      </Button>
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {query.data?.entries
          .filter((entry) => !entry.name.startsWith("."))
          .map((entry) => (
            <button
              key={entry.fullPath}
              type="button"
              className="block w-full rounded-lg p-2 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() => go(entry.fullPath)}
            >
              {entry.name}
            </button>
          ))}
      </div>
      <Button disabled={busy || !query.data || query.isPending} onClick={() => void register()}>
        {busy ? copy.common.saving : copy.projects.registerFolder}
      </Button>
    </div>
  );
}
