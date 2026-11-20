# Me Code

Me Code is a private fork of T3 Code.

- Base: nightly `v0.1.10-nightly.20261116.4761`
- Commit: `6b7027b1f43eebc4c7edf5304236a0775b2d8928`
- The installed native T3 app has not been replaced.

## Run from source

```sh
PATH="$PWD/node_modules/.bin:$PATH" volta run --node 26.13.1 -- node scripts/dev-runner.ts dev --home-dir './.t3' --no-seed
```

This sandbox keeps its data in `./.t3`, apart from the installed T3 app's data. Real conversations are not copied or migrated automatically.

## Bots

- **Make project bot:** in a conversation's context menu, this makes the conversation the current project's bot. Each project has one bot. An existing project bot can't be replaced.
- **Roster:** the Bots footer opens the roster.
- **Manage:** rename, retire, reactivate, and choose species and growth.
- **Sessions:** session history and **New session** keep the bot's stable ID and memory. New session resets working context only. Reactivating continues the current session. It does not start a new one.
- **Workers:** target-specific fixes use the existing `delegate_task` workers and their completion behavior. There is no new execution runtime.

## Memory

- Editable in the bot panel. Up to 64 entries, 6000 characters each.
- A limited set of relevant notes is recalled on each ordinary turn.
- Slash and native commands are passed through unchanged, so they don't get automatic recall.
- Don't store secrets or raw transcripts.

## Bot tools

- `bot_list`: compact status of bots.
- `bot_read`: a bot's memory, workers and history.
- `bot_send`: target by exact bot name, project name, folder or stable ID. Resolves to the target's current session and uses the caller's existing permissions. Includes the sender's identity. Returns a receipt right away. It doesn't wait for, or automatically deliver, the other bot's final answer. To reply, call `bot_send` to the sender bot.
- `bot_memory`: writes the current bot's own memory. Needs the expected revisions.

For cross-project work, `bot_send` with `handoff: true` and a stable
`clientRequestId` queues its own run. Expand **Handoffs** in the sending chat
to see the assigned bot, the task, links, and the result once the run completes.

## Browser takeover

When an agent requests help in a server-managed tab, open the request from its
chat or **Needs you**. Choose **Take control**, complete the step in the browser,
then choose **Return to agent**. The agent picks up in the same tab. Before you
take control, **Cancel request** returns a cancellation to the agent.

## Move to project

- Idle conversations only. Moves are rejected during active work or when the worktree is incompatible.
- The new working folder is shown before you confirm.
- History is kept. Bound schedules move with the conversation.
- **No project** keeps the conversation’s current working folder. Drop an idle conversation there from the sidebar, or choose it in **Move to project**.

## Folder picker

Picking an existing subfolder registers it as a project, named after the folder. No folders or source files are moved.

## Pikminions appearance

- First-class bridge to the Pikminions source. The static SVG choices are exported from the original vector source, with provenance, MPL and Nintendo notices, in `apps/web/public/me-code/pikminions`.
- Bots have native stable identity and appearance, and the server pushes a compact roster.
- Ordinary threads and older servers fall back to the shell.

Worktree backend: Automatic (the default) uses Me Code's pinned, bundled Twig helper on supported systems. This build adds Me Code's creation-lock support. If the helper isn't present, Me Code uses built-in Git. Twig passes revisions and repository layouts it doesn't support to stock Git. Your private edits and ignored outputs, such as build caches, stay in the source checkout and aren't copied into the new worktree. If Twig fails after it starts, Me Code shows the error and doesn't retry, because a partial worktree may remain. To always use the existing Git and cache path, set Settings → Worktrees → Worktree backend to Git only. The backend applies to all agents.

## Local nightly updates

The macOS updater follows T3's nightly source tags and builds the pinned Me Code
overlay in a disposable worktree. The About panel uses **Build Update** and then
**Restart**. The build log is in `~/.me-code/runtime/nightly/build.log`.

To enable the flow on the first packaged app, build the desktop and web sources,
then run `scripts/me-code/configure_nightly.py` against the staged app's
`Contents/Resources` directory. Provide the upstream base commit, the current
upstream nightly version, and the absolute Node and pnpm paths. Sign the bundle
after writing the configuration. Pin a new overlay after reviewing changes to
the fork, including resolutions for new upstream conflicts. The installed
config keeps using the same overlay until a maintainer pins another one.

The builder needs the checkout, Git, Node, pnpm, Cargo, and the macOS build tools.
Restart validates the staged bundle and retains the previous app and a SQLite
backup in the nightly runtime directory. The build uses no binary feed.

## Local macOS signing

Sign staged Me Code updates with `scripts/me-code/local_signing.py`, passing the
candidate bundle and `/Applications/Me Code.app`. It reuses the installed app's
signer from the login Keychain. The nightly installer checks the same signing
requirement before exchanging bundles. A new ad-hoc signature changes the app's
identity and can make macOS request folder and Keychain approvals again.

Use `--initialize` only for the first transition from an ad-hoc build. macOS may
ask you to authorize the signing key once during that transition.
