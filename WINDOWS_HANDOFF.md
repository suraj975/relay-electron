# Relay Desktop on Windows

Work in [suraj975/relay-electron](https://github.com/suraj975/relay-electron/tree/feature/windows-integrations) on `feature/windows-integrations`. Keep changes on this branch. Leave `main` and the native macOS repository alone.

The starting build can display local Claude Code and Codex sessions, preview structured questions and read opt-in terminal feeds. Both features below still need implementation and live Windows testing.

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
