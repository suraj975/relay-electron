# Only query process identity and console visibility. Never inspect shell contents.
$ErrorActionPreference = 'Stop'
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$names = "Name='WindowsTerminal.exe' OR Name='OpenConsole.exe' OR Name='powershell.exe' OR Name='pwsh.exe' OR Name='cmd.exe'"
$items = Get-CimInstance Win32_Process -Filter "SessionId=$session AND ($names)" -Property Name,ProcessId,ParentProcessId,CreationDate,SessionId -OperationTimeoutSec 3
if (-not $items) { return }

# ConPTY's hidden HWND is not proof of a visible terminal. Report the parent
# identity as well so the adapter can recognize direct Windows Terminal tabs.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RelayConsole {
    [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    public static string Probe(uint pid) {
        FreeConsole();
        if (!AttachConsole(pid)) return null;
        try {
            IntPtr h = GetConsoleWindow();
            if (h == IntPtr.Zero) return null;
            return IsWindowVisible(h) ? h.ToString() : "hidden";
        } finally { FreeConsole(); }
    }
}
'@
$rows = foreach ($p in ($items | Select-Object -First 256)) {
    if ($p.ProcessId -eq $PID -or !$p.CreationDate) { continue }
    try {
        $owner = Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid -ErrorAction Stop
        if ($owner.ReturnValue -ne 0 -or $owner.Sid -ne $sid) { continue }
        $console = $null
        if ($p.Name -match '^(cmd|powershell|pwsh)\.exe$') {
            $console = [RelayConsole]::Probe($p.ProcessId)
        }
        [pscustomobject]@{
            name = $p.Name.ToLowerInvariant()
            pid = $p.ProcessId
            parent = $p.ParentProcessId
            started = ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds()
            console = $console
        }
    } catch { continue } # Shell exited during enumeration or access was denied.
}
ConvertTo-Json -InputObject @($rows) -Compress
