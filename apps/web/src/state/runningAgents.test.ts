import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { countRunningAgents } from "./runningAgents";

it("counts running threads and native subagents once and excludes blocked or queued work", () => {
  const rootId = ThreadId.make("root");
  const running = {
    creationSource: "web",
    lineage: {
      rootThreadId: rootId,
      parentThreadId: null,
      relationshipToParent: null,
    },
    status: "running",
    pendingRuntimeRequest: null,
    runningNativeSubagentCount: 0,
  } as const satisfies Parameters<typeof countRunningAgents>[0][number];
  const child = {
    ...running,
    lineage: { ...running.lineage, parentThreadId: rootId, relationshipToParent: "subagent" },
  } as const;
  const request = {
    id: RuntimeRequestId.make("request"),
    kind: "user_input",
    createdAt: DateTime.makeUnsafe(0),
  } as const;

  expect(
    countRunningAgents([
      { ...running, activityRunStatus: "running", status: "queued", runningNativeSubagentCount: 1 },
      { ...child, creationSource: "provider", runningNativeSubagentCount: 1 },
      child,
      {
        ...running,
        delegatedFrom: {
          environmentId: EnvironmentId.make("remote"),
          threadId: rootId,
          title: "Root",
        },
      },
      { ...running, status: "completed", runningNativeSubagentCount: 1 },
      { ...running, status: "queued" },
      { ...running, status: "waiting" },
      { ...running, blockedOnThreadWait: true },
      { ...running, pendingRuntimeRequest: request },
      { ...running, pendingRuntimeRequest: { ...request, blocking: false } },
    ]),
  ).toEqual({ agents: 2, subagents: 5, partial: false });
  expect(countRunningAgents([{ ...running, runningNativeSubagentCount: undefined }])).toEqual({
    agents: 1,
    subagents: 0,
    partial: true,
  });
});
