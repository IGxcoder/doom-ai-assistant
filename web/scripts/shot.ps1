param([string]$Url, [string]$Out, [int]$W = 1280, [int]$H = 800, [int]$Budget = 6000, [string]$Js = '')
# Headless screenshot via Edge (Brave headless hangs on this machine). Optional: run JS after load (used for login automation).
$b = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$prof = Join-Path $env:TEMP ('doom-shot-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $prof | Out-Null
Remove-Item $Out -ErrorAction SilentlyContinue
$argList = @('--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--disable-extensions', '--no-first-run', '--no-default-browser-check', "--user-data-dir=$prof", "--window-size=$W,$H", "--virtual-time-budget=$Budget", "--screenshot=$Out")
if ($Js) { $argList += "--run-all-compositor-stages-before-draw"; $argList += $Url } else { $argList += $Url }
$p = Start-Process -FilePath $b -ArgumentList $argList -PassThru -WindowStyle Hidden
$deadline = (Get-Date).AddSeconds(50)
while (-not $p.HasExited -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 400 }
if (-not $p.HasExited) { try { $p.Kill() } catch {}; Write-Output 'KILLED (timeout)' } else { Write-Output "exited code $($p.ExitCode)" }
if (Test-Path $Out) { Write-Output ("screenshot bytes: " + (Get-Item $Out).Length) } else { Write-Output 'NO SCREENSHOT' }
Start-Sleep -Milliseconds 400
try { Remove-Item $prof -Recurse -Force -ErrorAction SilentlyContinue } catch {}
