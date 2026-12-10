import { useState } from "react";
import type { EnvironmentId, ScheduledTask, ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Button } from "../ui/button";
import { scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

export function RoutineProposals({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const query = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  const proposals = query.data?.tasks.filter(
    (task) => task.threadId === threadId && task.pendingConfirmation,
  );
  if (!proposals?.length) return null;

  return (
    <div className="mb-1 max-h-48 space-y-1 overflow-y-auto" aria-label="Routine proposals">
      {proposals.map((task) => (
        <RoutineProposal
          key={task.id}
          task={task}
          environmentId={environmentId}
          timeZone={query.data?.timeZone}
        />
      ))}
    </div>
  );
}

function RoutineProposal({
  task,
  environmentId,
  timeZone,
}: {
  task: ScheduledTask;
  environmentId: EnvironmentId;
  timeZone: string | undefined;
}) {
  const canConfirm = useAtomValue(
    serverEnvironment.setScheduledTaskEnabled.permissionAtom(environmentId),
  );
  const enable = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "confirm routine",
  });
  const [busy, setBusy] = useState(false);
  const next = task.proposedNextRunAt;

  return (
    <section className="rounded-xl border border-border bg-background px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-medium">{task.title}</h3>
          <p className="text-xs text-muted-foreground">
            {scheduleLabel(task.schedule, "locale", timeZone, next)}
            {next ? (
              <>
                {" "}
                · First run{" "}
                <time dateTime={next}>
                  {new Date(next).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone,
                  })}
                  {timeZone ? ` (${timeZone})` : ""}
                </time>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="xs"
            variant="ghost"
            render={
              <Link to="/settings/scheduled-tasks" search={{ environmentId, taskId: task.id }} />
            }
          >
            Edit
          </Button>
          <Button
            size="xs"
            disabled={!canConfirm || busy || !next}
            onClick={async () => {
              setBusy(true);
              try {
                await enable({
                  environmentId,
                  input: {
                    id: task.id,
                    enabled: true,
                    confirmProposal: true,
                    expectedUpdatedAt: task.updatedAt,
                  },
                });
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm routine
          </Button>
        </div>
      </div>
      <details className="mt-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer">Prompt</summary>
        <p className="whitespace-pre-wrap break-words pt-1">{task.prompt}</p>
      </details>
    </section>
  );
}
