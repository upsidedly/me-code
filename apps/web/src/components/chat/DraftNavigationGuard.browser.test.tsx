import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import {
  Link,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import {
  COMPOSER_DRAFT_STORAGE_KEY,
  DraftId,
  flushComposerDraftStorage,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { DraftNavigationGuard } from "./DraftNavigationGuard";

it("keeps an unsent chat on cancel and commits the draft before leaving on save", async () => {
  const draftId = DraftId.make("draft-to-save");
  const projectRef = scopeProjectRef(EnvironmentId.make("local"), ProjectId.make("project"));
  const initial = useComposerDraftStore.getState();
  using _restore = {
    [Symbol.dispose]: () => {
      useComposerDraftStore.setState(initial, true);
      flushComposerDraftStorage();
    },
  };
  initial.setProjectDraftThreadId(projectRef, draftId, { threadId: ThreadId.make("unstarted") });

  const root = createRootRoute({
    component: () => (
      <>
        <DraftNavigationGuard />
        <Link to="/">Other chat</Link>
      </>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
      createRoute({ getParentRoute: () => root, path: "/draft/$draftId" }),
    ]),
    history: createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }),
  });
  // This test needs real draft route params and navigation history.
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  await act(() => initial.setPrompt(draftId, "Pick this up tomorrow"));
  const otherChat = screen.getByRole("link", { name: "Other chat" });
  const dialog = page.getByRole("alertdialog", { name: "Save as Draft?" });

  await otherChat.click();
  await expect.element(dialog).toBeVisible();
  expect(router.state.location.pathname).toBe(`/draft/${draftId}`);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(initial.getComposerDraft(draftId)?.prompt).toBe("Pick this up tomorrow");

  await otherChat.click();
  await dialog.getByRole("button", { name: "Save as Draft", exact: true }).click();
  await expect.poll(() => router.state.location.pathname).toBe("/");
  expect(JSON.parse(localStorage.getItem(COMPOSER_DRAFT_STORAGE_KEY) ?? "{}")).toHaveProperty(
    ["state", "draftsByThreadKey", draftId, "prompt"],
    "Pick this up tomorrow",
  );
});
