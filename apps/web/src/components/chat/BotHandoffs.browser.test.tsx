import { EnvironmentId, MessageId, ProjectId, RunId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { BotHandoffs } from "./BotHandoffs";

vi.mock(import("../../state/bots"), async (original) => ({
  ...(await original()),
  useProjectBots: (() => ({ data: { bots: [{ id: "source", projectId }] } })) as never,
}));
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({
    data: {
      handoffs: [
        receipt,
        {
          ...receipt,
          sourceThreadId: ThreadId.make("different-session"),
          targetMessageId: MessageId.make("unrelated"),
          task: "Unrelated handoff.",
        },
      ],
    },
  })) as never,
}));

const projectId = ProjectId.make("project");
const environmentId = EnvironmentId.make("local");
const sourceThreadId = ThreadId.make("source");
const receipt = {
  targetBotId: "target",
  targetName: "Sapling",
  sourceThreadId,
  sourceLink: "t3://thread/source",
  targetThreadId: ThreadId.make("assigned-thread"),
  targetMessageId: MessageId.make("dispatched-task"),
  runId: RunId.make("assigned"),
  status: "completed",
  task: "Check the integration.",
  result: "The integration is ready.",
  createdAt: "2026-11-18T12:00:00Z",
};

it("shows the assigned bot and result only in the source session", async () => {
  await using screen = await render(
    <BotHandoffs threadRef={{ environmentId, threadId: sourceThreadId }} projectId={projectId} />,
  );
  await screen.getByText(/^Handoffs/).click();
  const target = screen.getByRole("link", { name: "Sapling" });
  await expect.element(target).toHaveAttribute("href", "/local/assigned-thread");
  await expect.element(screen.getByText("Check the integration.")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Unrelated handoff.");
  await screen.getByText("Result", { exact: true }).click();
  await expect.element(screen.getByText("The integration is ready.")).toBeVisible();
});
