<p align="center">
  <img src="apps/web/public/icon-192x192.png" alt="Me Code" width="96" height="96">
</p>

# Me Code

Me Code is my personal fork of [T3 Code](https://github.com/pingdotgg/t3code). I use it across a lot of small projects. I wanted each project to have an assistant that remembers where we left off and can hand work to the others without me copying context between chats.

## What I added

- **One bot per project.** Bots keep editable memory and session history. Start a fresh session when the chat gets crowded, delegate a focused fix to a worker, or retire a bot to clear it from the sidebar.
- **Cross-project handoffs.** Find bots in search or mention them in chat. When one bot hands a task to another, the sending chat keeps the request and the eventual result together.
- **Needs You.** See what’s waiting for you across chats. If an agent needs help in a browser tab, take over, finish the step, and hand back the same tab.
- **Routines.** Agents can propose scheduled work for you to review before it runs.
- **Drafts and sidebar.** Save unsent chats for later. Move idle conversations between projects, or drag one to **No project** to take it out of a bot’s sidebar group while keeping its working folder.
- **Local nightly builds.** The macOS updater pulls T3’s nightly source and rebuilds the fork locally. It keeps the previous app and a database backup for rollback.

Bots have little animated robot avatars, because I like them.

## Changes from stock T3 Code

Based on T3 Code's nightly source from December 6, 2026 (commit `f418582c7f8`), released locally as `0.1.15-nightly.20261206.5812`.

### Bots

- One bot per project. In a conversation's context menu, **Make project bot** makes it the project's bot. If the conversation has no project yet, a project is created for it.
- A Bots roster in the sidebar footer, plus a bot panel with **Memory**, **Sessions**, **Workers**, **Routines** and **Appearance** tabs. You can rename, retire and reactivate bots.
- Editable bot memory: up to 64 entries of 6,000 characters each. Relevant entries, the bot's identity and a roster of other bots are added to each ordinary turn. Slash and native commands are passed through unchanged.
- **New session** starts a fresh conversation for the bot. It keeps the bot's ID, memory, model, mode and worktree. It works only while the current session is idle.
- Workers: subagents a bot delegates count as its workers. Forks and sibling conversations stay independent.
- MCP tools for agents: `bot_list`, `bot_read`, `bot_send` (including `handoff: true` for queued cross-project tasks), `bot_memory` and `bot_promote`.
- A **Handoffs** divider in the sending chat, styled like the model-switch divider, shows the assigned bot, the task, links, and the result once it completes. Completed handoffs can be dismissed.
- Bots appear in the command palette, @-mentions and thread context chips, with generated animated robot avatars.
- The Bots button in the sidebar footer shows how many agents are running. Its tooltip splits the count into agents and subagents.
- Bot data lives in separate `me_code_*` SQLite tables. Upstream's migration numbering is untouched.

### Chats and sidebar

- **Needs you:** a sidebar view of everything waiting on you across chats.
- **Browser takeover:** agents can hand a server-managed browser tab to you with the new `preview_handoff` tool. Choose **Take control**, finish the step, then **Return to agent**. The agent continues in the same tab, or **Cancel request** declines.
- **Move to project:** move an idle conversation to another project, or drag it to **No project** to keep its working folder outside any bot group. History and bound schedules move with it.
- Picking an existing subfolder in the folder picker registers it as a project. No files are moved.
- Unsent drafts: leaving a chat with unsent text asks **Save as Draft?**, and saved drafts can be picked up later.
- Bot sidebar headers and status icons for working, waiting and failed bots.
- Fenced `verification` blocks in agent replies render as collapsible run-evidence cards labeled Dev, Installed, Preview or Production.
- Thread links in Markdown recognize both Me Code and T3 link formats.
- Conversations can have a custom icon and a P1–P4 priority label in the sidebar.
- The OpenCode model picker shows each model's brand logo, with the OpenCode icon for unrecognized models.
- A price next to a skill mention, like `$2 ($review)`, no longer renders as math.
- Browser-completion markers show as their title instead of leaking raw directive text into the transcript.

### Routines

- Agents can propose scheduled tasks. A proposal stays **Awaiting confirmation** until you choose **Confirm routine** in the chat.
- Scheduled tasks keep a short history of recent runs, shown in the bot's **Routines** tab.

### Worktrees

- A bundled [git-twig](https://github.com/leostera/git-twig) helper (v0.3.0, MIT, with a small creation-lock patch) creates worktrees that share file data on APFS and Linux reflink filesystems instead of copying it.
- **Settings → Worktrees → Worktree backend** chooses Automatic (Twig when available, falling back to Git) or Git only.

### Desktop app

- Named **Me Code**, with bundle ID `dev.upsided.me-code` and a monochrome T3 icon. It installs alongside T3 Code without sharing its data.
- Stores data in `~/.me-code` (override with `ME_CODE_HOME`) and its own Electron user-data folder.
- Doesn't register the `t3code://` URL scheme, so it doesn't take over T3 Code's links.
- Telemetry is off. T3's auto-updater is replaced by a local nightly builder. **Build Update** rebuilds the fork from T3's nightly source on your Mac, then **Restart** swaps the bundle. The previous app and a database backup are kept for rollback.
- Scripts in `scripts/me-code/` cover nightly configuration and updates, local code signing with the installed app's identity, building Twig, and exporting the icon.

### Privacy and telemetry

- Product analytics, OpenTelemetry tracing and metrics, defect reports, relay request tracing, mobile crash reporting, and the task-cache savings telemetry are removed. So are the Telemetry export settings and the telemetry docs. The privacy policy page drops the sections about that data.
- The server still sends the tracing flags that stock T3 mobile clients expect, all set to off, so the iPhone app can connect.

### Remote access

- **Settings → Sharing & access → Repair tunnel** (host only) reprovisions a saved T3 Connect link when the tunnel goes offline. The toast tells you if it came back.
- The local nightly builder passes T3 Connect's public production configuration, so a saved managed link reprovisions on launch.

### Smaller changes

- A fade-only motion option for dialogs.
- User docs cover bot routines and math rendering.
- An MCP eval case for the bot tools.

[ME-CODE.md](ME-CODE.md) covers running from source, bot tools, the worktree backend, and macOS signing. Most of the app is the work of Theo, Julius, and the [T3 Code contributors](https://github.com/pingdotgg/t3code/graphs/contributors).
