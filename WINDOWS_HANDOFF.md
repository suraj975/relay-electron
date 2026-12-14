# Relay Desktop on Windows

Work in [suraj975/relay-electron](https://github.com/suraj975/relay-electron/tree/feature/windows-integrations) on `feature/windows-integrations`. Keep changes on this branch. Leave `main` and the native macOS repository alone.

The branch implements opt-in permission callbacks and automatic Windows terminal discovery. See [setup and removal](README.md#windows-permissions-optional-preview). The remaining acceptance work covers live providers, terminal focus and display behavior.

## Next Windows agent pass · floating dock

For layout reference see [dock settings](docs/dock-settings.png) and the [question preview](docs/dock-preview.png) captured in demo mode on macOS.

Start from the latest branch head. Preserve local work, check `git status -sb`, and fast-forward with `git pull --ff-only origin feature/windows-integrations` in a clean checkout. Run the build and verification commands below. Quit the existing tray copy before testing the updated executable.

1. Use the gear from both Studio and the dock. Check Labeled and Compact, All / Active / Alerts, Reset, Ctrl+Shift+D and the tray menu. Confirm Studio and quick search still include sessions filtered out of the dock.
2. Drag across two monitors at different scaling factors, choose each edge, double-click to center, disconnect a display and restart. Confirm saved placement, monitor fallback and visibility after quitting.
3. Enable auto-hide. Hover the edge handle and a robot. Check card placement on both edges, long question text, choices, and no focus theft. Check arrival animation and reduced motion. Trigger another question in the same waiting session. Confirm the dock expands again and scrolls to the alert.
4. With explicit user consent for live hooks, check **left-click** on a permission opens Studio review and leaves the request pending. Only the separate handoff action should defer. Check right-click details, ordinary session links and the live tests below.
5. Check Windows Terminal tabs with distinct console titles, duplicate titles, reordered tabs, closed shells and a standalone classic console. Validate correct targeting or fallback without guessing. The focus helper uses Windows UI Automation. Record any unsupported title or accessibility cases without disclosing private data.
6. Fix reproducible problems, rerun tests and packaged smoke, record results, then push only to this branch. Separate physical Windows verification from CI fixture results.

## Windows x64 dock verification

Tested with Node.js 22.24.0 and Electron 45.7.0. The machine had Claude Code 2.1.341 and Codex CLI 0.177.0 installed.

- All 26 tests passed. The regression suite simulates an open Codex file with a stale Windows modification time, resumed work, a pending question, an answer and completion.
- Development smoke and two consecutive packaged smoke runs passed with fictional sessions. They covered the first preview, a streaming timestamp update, a title change while hidden, a repeated question, filters, both edges, compact mode, reset and search.
- Live checks on the portable build showed two Claude conversations and one active Codex thread in the dock and search. Clicking each Claude robot selected the corresponding conversation heading. The Codex robot showed ongoing activity alongside a question. Its link matched the current thread ID and clicking it raised no extra Relay dialog. The final Codex pane was not independently verified.
- After the question was answered, the live dock showed the Codex thread as Running with no pending question. Studio stayed hidden on launch.
- Provider settings were unchanged. Real Allow once and Deny prompts, terminal tab focus and ordering, classic console focus, mixed-DPI display changes and physical monitor removal still need hands-on checks. The isolated tests do not establish these results.

## Previous Windows verification record

Local x64 checks used Node.js 22.24.0 and Electron 45.7.0. Installed CLI versions were Codex 0.177.0 and Claude Code 2.1.341. Version detection alone does not establish end-to-end support.

| Check | Result |
| --- | --- |
| Unit and integration suite | 14 passed, including temporary configuration round trips, authenticated callback routing, stale IDs, concurrency, cancellation, timeout, shutdown, reviewer changes, terminal identities and feed merging |
| Development and packaged smoke | Passed with fictional sessions, including demo isolation, filters, rooms, timeline and dock |
| Development and packaged Windows UI | Temporary user profiles and real Node hook processes with synthetic inputs. Both providers returned allow, deny and no decision on handoff. Dock decisions and repeated clicks were rejected. The external URL handler was stubbed. |
| Windows Terminal | Real Windows PowerShell and cmd tabs running timed jobs appeared in both builds. Separate adapter checks observed two shells, then one, then zero as tabs exited. |
| Outstanding | Signed-in CLI and desktop prompts, real file allow/deny, provider deep links, standalone classic consoles and restart with surviving tabs. Live settings were left untouched. WSL, remote sessions and pane focus are unsupported. |

The checklist below covers the remaining live checks and future regression runs. Use the named provider's opt-in command only after the user consents. Turn it off after testing unless the user requests otherwise.

## Set up the machine

For a quick preview, use the portable x64 ZIP linked from the [README](README.md). For development use Git for Windows, Node.js 24 with npm, and a regular Windows desktop account. The ZIP contains a packaged app. Edit the source checkout instead.

Run in PowerShell from a fresh parent directory. Skip the first two commands if already inside this branch's checkout. Preserve existing changes and any previous build you want to keep.

```powershell
git clone --branch feature/windows-integrations https://github.com/suraj975/relay-electron.git relay-windows
cd relay-windows
git status -sb
if ((git branch --show-current) -ne 'feature/windows-integrations') { throw 'Check the branch' }
node --version
npm.cmd ci
npm.cmd test
npm.cmd run smoke
npm.cmd run demo
```

Close the demo. For live checks, sign in to Claude Code and Codex separately on Windows and start a disposable session in each. Use Windows Terminal with PowerShell and Command Prompt. Run `npm.cmd start` from the checkout. Record provider versions and distinguish desktop, CLI and WSL support. Report unavailable hosts as untested. Keep credentials and private transcripts on the machine.

## 1. Direct Allow once and Deny

- Verify each installed provider's documented, supported permission callback and response format. Use opt-in setup per provider, preserve unrelated settings and provide removal. Test with temporary configurations first. Ask before changing live hook settings. Keep unsupported hosts on **Open in provider**.
- Use the [native permission handler](https://github.com/suraj975/relay-macos/blob/main/Sources/Inbox.swift) as a behavior reference. Require a live, identifiable permission request. A waiting status, a question, a tool invocation or a JSON feed alone must never grant decision authority. For Codex, match the session and turn and require explicit human review. If the reviewer is automatic, missing or ambiguous, defer to the host immediately.
- Keep decisions in the main process. Use a user-scoped local channel with authenticated, short-lived, single-use request IDs. Validate the sender and pending request on every action. Never run commands supplied by the renderer. Keep demo mode isolated.
- Show **Needs you** promptly in both Overview and the dock. In details show the provider, project, working directory and full requested action. Offer **Allow once**, **Deny** and an independent **↗ Open in provider** where supported. Opening the provider must relinquish the request without making a decision. Questions keep their own UI.
- Clear both surfaces on response, cancellation, disconnect or expiry. Defer to the provider without granting access if Relay is closed or times out. Reject stale or duplicate clicks. Avoid persisting payloads or including them in public logs.

## 2. Automatic terminal discovery

- Add a Windows-only adapter behind `app/worker.cjs`. Merge stable rows in `app/catalog.cjs` and retain the existing file feed. Use supported local metadata for the current user's interactive terminals. Avoid shell history, command lines, environment dumps and screen contents.
- Detect existing and newly opened PowerShell and cmd sessions, including Windows Terminal tabs where identifiable. Exclude background helpers and the scanner itself. Handle PID reuse and closed windows. Deduplicate when identities match. Mark uncertain activity honestly and avoid guessing a project or inventing a jump target.
- Keep scans bounded and off the UI thread. A failed or unavailable adapter must leave Claude Code, Codex and manual feeds usable. Document unsupported panes, WSL and remote sessions.

## Verification before pushing updates

Extend `tests/catalog.test.cjs` and add isolated adapter and permission tests. Exercise the UI in `app/ui.js`, `app/preload.cjs` and `app/main.cjs`. Repeat the following with the packaged executable as well as the development app.

| Check | Pass condition |
| --- | --- |
| Claude Code and Codex, separately | In a disposable folder, have the user allow one harmless test file creation and deny a second. Verify only the allowed file exists. |
| Review routing | Automatic review, ordinary output and structured questions never show permission buttons. Opening the host sends no decision. |
| Concurrent requests | Two simultaneous requests stay distinct. Cancelling, restarting, timing out or double clicking cannot approve a different request. |
| Terminal lifecycle | Open two tabs, launch a short job, close one, then restart Relay. Verify counts, removal, no duplicates and correct focus where supported. |
| Degraded mode | With a provider missing or discovery unavailable, other sessions still update. Demo mode uses fictional data only. |

```powershell
npm.cmd test
npm.cmd run smoke
npm.cmd run package
$exe = Resolve-Path '.\dist\RelayDesktop-win32-x64\RelayDesktop.exe' -ErrorAction Stop
$app = Start-Process -FilePath $exe.Path -ArgumentList '--smoke' -PassThru -Wait
if ($app.ExitCode -ne 0) { throw "Packaged smoke test exited with $($app.ExitCode)" }
Start-Process -FilePath $exe.Path
```

For x64 Windows keep the entire `dist\RelayDesktop-win32-x64` folder together. The build is unsigned. Packaging replaces that target folder. Close the previous copy first.

Update README, SKILL.md and this checklist with supported versions, verified results and gaps. Use only fictional examples and screenshots. Review the staged diff for local data. Push reviewed work only to `feature/windows-integrations`. Check the branch workflow and share the commit and fresh ZIP link. CI exercises fictional sessions. Record live results separately.
