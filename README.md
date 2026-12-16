# Relay Desktop · Electron preview

[![Desktop tests](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml/badge.svg?branch=main)](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml?query=branch%3Amain)

**Windows preview** · Sign in to GitHub, open the latest successful [build from main](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml?query=branch%3Amain+event%3Apush), and download **RelayDesktop-Windows-x64** under Artifacts. Extract the entire ZIP and launch `RelayDesktop.exe`. This portable build is unsigned. The ZIP expires after 14 days. See [Windows verification and remaining live checks](WINDOWS_HANDOFF.md).

Follow local Claude Code and Codex sessions from a single window. Filter by project, see who needs input, and open supported sessions in the original tool. This is a separate Electron app for macOS, Windows and Linux. The [native Mac edition](https://github.com/suraj975/relay-macos) also offers direct approval routing and deeper terminal integration.

![Relay overview using only fictional sessions](docs/overview.png)

## Try it

Install Git and Node.js 22.12 or newer. Node 24 is recommended. A network connection is needed to download Electron and dependencies.

```sh
git clone https://github.com/suraj975/relay-electron.git
cd relay-electron
npm ci
npm run demo
```

Demo mode uses fictional sessions without reading provider history. Quit the demo and run `npm start` to discover sessions on this computer. For an AI-assisted setup, ask your agent to follow [SKILL.md](SKILL.md).

## Make a desktop build

```sh
npm test
npm run smoke
npm run package
```

Run packaging on the target OS. Each build creates a runnable application folder under `dist/`. It replaces the previous output for that target. Keep the folder together. On macOS, drag RelayDesktop.app to Applications. On Windows, open RelayDesktop.exe. On Linux, run the RelayDesktop executable from the extracted folder. These are local builds, without publisher signing or Apple notarization. The graphical smoke test requires a desktop session.

## Studio

**Windows startup** leaves Relay in the tray with the side dock. Studio opens only on demand. Minimize or close Studio to hide it again. Choose **All sessions** on the dock gear or tray menu, or launch Relay again, to bring Studio back. **Quit Relay** exits. Start with `--studio` or `--switcher` to show Studio or quick search immediately.

**Quick search** opens from the dock counter, the Windows tray icon or Ctrl or Command + Shift + J. Type to search sessions and recent history, use ↑ and ↓ to select, Enter to open and Escape to dismiss. The inbox count opens **Needs you**. **All sessions** opens Studio with your search.

**Overview** groups by status. A question is visible in the session detail panel. Select a row to see the project, provider and available link. The app can open a session when the host registers the matching URL scheme. Use Ctrl or Command + F to search in Studio.

**Opening minimized sessions.** On macOS and Windows, Relay asks the registered Claude or Codex app to open the session once, then attempts to restore its window on the original monitor. Windows skips the extra step when no single matching app process can be identified. The provider controls tab selection and the OS can restrict focus changes.

**Rooms** places agents in a shared loft with lighting based on local time. Use the page arrows to see more sessions.

![Night room with fictional projects](docs/rooms.png)

**Timeline** shows observed changes over the last 30 minutes, starting when Relay opens. Select a current entry to see its session.

![Timeline with synthetic session events](docs/timeline.png)

## Floating dock

On Windows, close Studio with **X** to keep the dock running in the tray. Click a robot to open its linked session directly, or click the counter to search all sessions.

<p align="center">
  <img src="docs/dock.png" width="82" alt="Floating dock with one running session, five idle sessions and 14 more sessions">
  &nbsp;
  <img src="docs/quick-search.png" width="505" alt="Quick search showing the same fictional sessions and their running or idle status">
</p>

Use **Show dock** in Studio or press **Ctrl+Shift+D** (**⌘⇧D** on Mac) while Relay is running. The gear in Studio or the dock opens **Floating dock** settings. The Windows tray menu also includes these settings. Drag the dotted grip between displays or edges and double-click to center. Relay remembers your position. If a monitor disconnects it uses the main display until the saved monitor returns.

Choose **Expand on hover** (default), **Always expanded** or **Compact only** in **Floating dock → Expansion**. **Hover delay** sets how long to pause before expanding or previewing, from 0 to 1.5 seconds (default 0.3). **Freeze order while hovering** is on by default. It keeps click targets in place while statuses change and restores request priority when the pointer leaves the dock and card.

A blue dot marks a recent **Finished** result you haven't opened through Relay. Hover to preview without clearing it. Open the result from Relay or choose **Mark as read** to clear the dot. Returning to work resets the marker for the next completion. Relay keeps up to 400 session IDs and completion timestamps locally. It can't tell whether you read the result directly in another app.

The timer measures how long Relay has observed the current run. The preview can show Codex tool activity, reported plan steps or a short excerpt of the final reply. Details depend on the provider. A progress bar appears only with known counts. These details can be visible during screen sharing. Screenshots below use fictional sessions and sample progress.

<p>
  <img src="docs/dock-expanded.png" width="280" alt="Expanded dock with a waiting session and unread results">
  <img src="docs/dock-live.png" width="280" alt="Live preview with reported steps and progress">
  <img src="docs/dock-result.png" width="280" alt="Finished preview with Mark as read">
</p>

- The dock and quick search put pending approvals and questions first. New or updated work moves just below those requests. Finishing or becoming idle leaves a session in place. Quick search includes the last 30 minutes of completions before you type.
- Choose **Labeled** or **Compact**, a display and an edge. **All** includes completions from the last 30 minutes. **Active** shows running, waiting and failed sessions. **Alerts** keeps waiting and failed sessions. These filters apply only to the dock.
- **Auto-hide** leaves an edge handle. Hover or click to expand. New matching sessions, resumed work and alerts temporarily reveal it. New questions can surface again while the session is still waiting. Turning off **Animate robots** or enabling reduced motion disables the arrival effect.
- Codex robots use the thread title. A green arc around a question means work is continuing while a question is open. The preview shows **Running · Question**. Relay uses timestamps from the thread events because Windows can delay updating the file modification time until the writer closes it.
- Hover to preview the project, status, question and choices. Click to open a linked session or review a permission request in Studio. Right-click for details. The separate **Open in provider** button hands a request back without a decision.
- Scroll to browse or click the counter to search all sessions. It shows extra sessions or an amber waiting count. **Reset to defaults** restores a visible, centered, labeled dock on the left.

## Windows permissions (optional preview)

Permission buttons are off by default. Only use this feature with trusted software under your Windows account. A process with access to your private Relay files can act as a hook. Review the full action in the details panel before deciding. Action text may contain sensitive data.

From the source checkout with Node.js 22.12+ installed, run just the command for the provider you want. Keep Node installed for the portable app too. This setup targets the default user profiles.

```powershell
npm.cmd run permissions -- claude enable
npm.cmd run permissions -- codex enable
```

Setup adds a command to `~/.claude/settings.json` or `~/.codex/hooks.json` and stores a versioned client and a per-provider key under `~/.relay/permissions`. Restart Relay and the provider. Inspect the hook in the provider and use Codex CLI's `/hooks` to review and trust it. Repeat setup after updating the hook or moving Node. To revoke access, replace `enable` with `disable` for that provider and restart both apps. This removes the hook and key. Inactive client scripts can remain on disk.

The preview handles [Claude Code PermissionRequest](https://code.claude.com/docs/en/hooks#permissionrequest) for Bash, PowerShell, Write and Edit, and [Codex PermissionRequest](https://developers.openai.com/codex/hooks/#permissionrequest) for Bash and apply_patch. Codex needs a matching session and current turn with an explicit user reviewer in a local transcript. Missing, ambiguous or automatic review stays in Codex. Requests over 256 KiB, unsupported tools and unverifiable turns also stay in the provider.

Open **Needs you** in Overview or the dock. **Allow once** and **Deny** answer only that request. **Open in provider** hands it back before attempting a deep link. **Review in provider** hands it back when no link is known. On exit, disconnect or a 45-second timeout Relay sends no decision. Closing the detail panel leaves the request pending. The main process keeps requests in memory and authenticates the local named pipe. Demo mode never connects.

## Windows terminals

Relay periodically checks shell process names, start times, owners, parent IDs and console visibility for your current Windows session. It recognizes PowerShell and Command Prompt in visible consoles and identifiable Windows Terminal tabs. **Unknown** means Relay can see the shell but cannot tell whether it is busy. No shell history, command lines, environment or screen contents are collected. Clicking a discovered terminal or choosing **Focus terminal** attempts to activate a classic console or select a Windows Terminal tab. Relay rechecks the process owner and start time. On a tab click, the local helper compares console titles with accessible tab names in that terminal process. Titles stay in the helper. Matching is best effort. Duplicate, overridden or inaccessible titles and Windows focus restrictions can prevent a jump. Relay falls back to details on failure. Split-pane selection, WSL and remote shells are unsupported. Restricted CIM access, hidden windows and other terminal hosts can prevent discovery.

## Local data and limits

- Sign in through Claude Code or Codex. Relay has no account, cloud service or telemetry. Live mode reads Claude Code process records from `~/.claude/sessions` and recent Codex thread metadata and logs under `~/.codex`. It needs local file access. Provider formats can change. Missing sessions, status estimates, and delayed or missed prompts are possible.
- Only the first field of a structured Codex question is previewed. Answer questions in the provider. Questions and project names may be visible when screen sharing. Only the explicit permission setup commands edit provider settings.
- Windows users running tools inside WSL or anyone using a remote host may have a different home directory. Relay monitors the home of the account that started it.
- Other tools and terminal jobs can publish one JSON file per job in `~/.relay/providers/` with an ID, title, status, working directory and Unix timestamp in seconds. Replace the timestamp below with the current time and refresh before the TTL expires. A Terminal feed with the exact ID `win-<pid>-<creation time in Unix milliseconds>` replaces its automatic shell row while fresh.

```json
{"provider":"Terminal","id":"build-12","title":"Compile assets","status":"running","cwd":"/projects/demo","updatedAt":1797150000,"ttl":120}
```

Custom providers can optionally include a short `activity` label, `steps` (completed step names), numeric `completed` and `total`, and a `result` summary with optional `filesChanged` and `testsPassed` counts. The card shows up to two completed steps. Keep sensitive data out of these fields.

This preview was exercised locally on Apple silicon. The workflow tests the catalog and packages on all three operating systems. CI cannot verify your host tool integration, URL handlers, or display placement.
