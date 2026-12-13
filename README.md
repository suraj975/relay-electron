# Relay Desktop · Electron preview

[![Desktop tests](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml/badge.svg?branch=feature%2Fwindows-integrations)](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml?query=branch%3Afeature%2Fwindows-integrations)

**Windows development branch** · [Agent handoff and acceptance tests](WINDOWS_HANDOFF.md). Direct Allow/Deny and automatic terminal discovery are still open. To try the current preview, sign in to GitHub, open the latest successful [branch build](https://github.com/suraj975/relay-electron/actions/workflows/desktop.yml?query=branch%3Afeature%2Fwindows-integrations), and download **RelayDesktop-Windows-x64** under Artifacts. Extract the entire ZIP and launch `RelayDesktop.exe`. This portable build is unsigned. The ZIP expires after 14 days.

Follow local Claude Code and Codex sessions from a single window. Filter by project, see who needs input, and open supported sessions in the original tool. This is a separate Electron app for macOS, Windows and Linux. The [native Mac edition](https://github.com/suraj975/relay-macos) also offers direct approval routing and deeper terminal integration.

![Relay overview using only fictional sessions](docs/overview.png)

## Try it

Install Git and Node.js 22.12 or newer. Node 24 is recommended. A network connection is needed to download Electron and dependencies.

```sh
git clone --branch feature/windows-integrations https://github.com/suraj975/relay-electron.git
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

**Overview** groups by status. A question is visible in the session detail panel. Select a row to see the project, provider and available link. The app can open a session when the host registers the matching URL scheme. Use Ctrl or Command + F to search and Ctrl or Command + Shift + J to bring the window forward while the live app is running.

**Rooms** places agents in a shared loft with lighting based on local time. Use the page arrows to see more sessions.

![Night room with fictional projects](docs/rooms.png)

**Timeline** shows observed changes over the last 30 minutes, starting when Relay opens. Select a current entry to see its session.

![Timeline with synthetic session events](docs/timeline.png)

**Show dock** opens a small floating session list. Drag the dotted handle to either side. Choose a robot to return to its details. Window positioning depends on your desktop environment.

## Local data and limits

- Sign in through Claude Code or Codex. Relay has no account, cloud service or telemetry. Live mode reads Claude Code process records from `~/.claude/sessions` and recent Codex thread metadata and logs under `~/.codex`. It needs local file access. Provider formats can change. Missing sessions, status estimates, and delayed or missed prompts are possible.
- Only the first field of a structured Codex question is previewed. Answer questions and grant or deny permissions in the provider. This preview never edits provider settings. Questions and project names may be visible when screen sharing.
- Windows users running tools inside WSL or anyone using a remote host may have a different home directory. Relay monitors the home of the account that started it.
- Other tools and terminal jobs can publish one JSON file per job in `~/.relay/providers/` with an ID, title, status, working directory and Unix timestamp in seconds. Example fields follow. Replace the timestamp with the current time and refresh before the TTL expires. Terminal discovery in this build requires this opt-in feed.

```json
{"provider":"Terminal","id":"build-12","title":"Compile assets","status":"running","cwd":"/projects/demo","updatedAt":1797150000,"ttl":120}
```

This preview was exercised locally on Apple silicon. The workflow tests the catalog and packages on all three operating systems. CI cannot verify your host tool integration, URL handlers, or display placement.
