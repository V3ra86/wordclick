$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$element = [System.Windows.Automation.AutomationElement]::FocusedElement
$originId = $element.Current.ProcessId
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
for ($level = 0; $element -and $level -lt 5; $level++) {
    if ($element.Current.IsPassword) { exit }
    $pattern = $null
    if ($element.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) {
        $ranges = $pattern.GetSelection()
        if ($ranges.Count -eq 1) {
            $range = $ranges[0]
            $selected = $range.GetText(1000)
            if ($selected -and $selected.Trim()) {
                $start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
                $end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End
                $character = [System.Windows.Automation.Text.TextUnit]::Character
                $before = $range.Clone()
                $before.MoveEndpointByRange($end, $range, $start)
                $null = $before.MoveEndpointByUnit($start, $character, -350)
                $after = $range.Clone()
                $after.MoveEndpointByRange($start, $range, $end)
                $null = $after.MoveEndpointByUnit($end, $character, 350)
                $source = Get-Process -Id $originId -ErrorAction SilentlyContinue
                @{ appName = $source.ProcessName; windowTitle = $source.MainWindowTitle; text = $selected; before = $before.GetText(400); after = $after.GetText(400) } | ConvertTo-Json -Compress
                exit
            }
        }
    }
    $element = $walker.GetParent($element)
}
