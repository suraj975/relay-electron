# Runs after terminals.ps1 only on an explicit click. Titles stay in this
# process and are used only to match the selected console to an accessible tab.
$target = $rows | Where-Object { $_.pid -eq $targetPid -and $_.started -eq $targetStart }
if (!$target.console) { return }

function Test-SameProcess($row) {
    $process = Get-Process -Id $row.pid -ErrorAction Stop
    return ($process.SessionId -eq $session -and ([DateTimeOffset]$process.StartTime).ToUnixTimeMilliseconds() -eq $row.started)
}
if (!(Test-SameProcess $target)) { return }
if ($target.console -match '^[1-9][0-9]*$') {
    if ([RelayConsole]::Probe($targetPid) -eq $target.console -and [RelayConsole]::Activate([IntPtr]([long]$target.console))) {
        'focused'
    }
    return
}

function Find-Terminal($shell) {
    $parent = $rows | Where-Object { $_.pid -eq $shell.parent -and $_.started -le $shell.started }
    if ($parent.name -eq 'openconsole.exe') {
        $consoleHost = $parent
        $parent = $rows | Where-Object { $_.pid -eq $consoleHost.parent -and $_.started -le $consoleHost.started }
    }
    if ($parent.name -eq 'windowsterminal.exe') { return $parent }
}

$terminal = Find-Terminal $target
if (!$terminal -or !(Test-SameProcess $terminal)) { return }
$title = [RelayConsole]::Title($targetPid)
if ([string]::IsNullOrWhiteSpace($title)) { return }
# Never infer tab order from process order. Refuse ambiguous shell titles,
# including tabs whose displayed name may have been overridden.
foreach ($other in $rows) {
    if ($other.pid -eq $targetPid -or $other.console -ne 'hidden') { continue }
    if ((Find-Terminal $other).pid -eq $terminal.pid -and [RelayConsole]::Title($other.pid) -ceq $title) { return }
}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::RootElement
$hostFilter = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$terminal.pid)
$tabFilter = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem)
$windows = $root.FindAll([Windows.Automation.TreeScope]::Children, $hostFilter)
$candidate = $null
foreach ($window in $windows) {
    foreach ($tab in $window.FindAll([Windows.Automation.TreeScope]::Descendants, $tabFilter)) {
        if ($tab.Current.Name -cne $title) { continue }
        if ($candidate) { return }
        $candidate = $tab
        $handle = $window.Current.NativeWindowHandle
    }
}
if (!$candidate -or !(Test-SameProcess $target) -or !(Test-SameProcess $terminal)) { return }
if ($candidate.Current.Name -cne [RelayConsole]::Title($targetPid)) { return }
$selection = $candidate.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern)
$selection.Select()
if ($selection.Current.IsSelected -and [RelayConsole]::Activate([IntPtr]$handle)) { 'focused' }
