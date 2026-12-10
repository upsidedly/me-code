import { EnvironmentId, MessageId, ProjectId, RunId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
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
          sourceThreadId: otherThreadId,
          targetMessageId: MessageId.make("unrelated"),
          task: "Unrelated handoff.",
        },
        {
          ...receipt,
          sourceThreadId: otherThreadId,
          targetMessageId: MessageId.make("active"),
          status: "running",
          result: null,
          task: "Active handoff.",
        },
      ],
    },
  })) as never,
}));

const projectId = ProjectId.make("project");
const environmentId = EnvironmentId.make("local");
const sourceThreadId = ThreadId.make("source");
const otherThreadId = ThreadId.make("different-session");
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
  const trigger = screen.getByRole("button", { name: "Handoffs 1" });
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  const target = screen.getByRole("link", { name: "Sapling" });
  await expect.element(target).toHaveAttribute("href", "/local/assigned-thread");
  await expect.element(screen.getByText("Check the integration.")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Unrelated handoff.");
  await screen.getByText("Result", { exact: true }).click();
  await expect.element(screen.getByText("The integration is ready.")).toBeVisible();
});

it("keeps completed handoffs dismissed after reopening the session", async () => {
  const threadRef = { environmentId: EnvironmentId.make("dismiss-all"), threadId: sourceThreadId };
  {
    await using screen = await render(<BotHandoffs threadRef={threadRef} projectId={projectId} />);
    await screen.getByRole("button", { name: "Dismiss completed handoffs" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Handoffs 1" }))
      .not.toBeInTheDocument();
  }
  await using reopened = await render(<BotHandoffs threadRef={threadRef} projectId={projectId} />);
  await expect
    .element(reopened.getByRole("button", { name: "Handoffs 1" }))
    .not.toBeInTheDocument();
});

it("leaves a running handoff visible when completed handoffs are dismissed", async () => {
  await using screen = await render(
    <BotHandoffs
      threadRef={{ environmentId: EnvironmentId.make("dismiss-mixed"), threadId: otherThreadId }}
      projectId={projectId}
    />,
  );
  await screen.getByRole("button", { name: "Dismiss completed handoffs" }).click();
  await screen.getByRole("button", { name: "Handoffs 1" }).click();
  await expect.element(screen.getByText("Active handoff.")).toBeVisible();
  await expect.element(screen.getByText("Unrelated handoff.")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Dismiss completed handoffs" }))
    .not.toBeInTheDocument();
});
