# Compila flash-server.cpp e lo collega agli oggetti del frontend e alle librerie gia' compilate del
# target infernix_mistral5_run. Non lancia ninja e non scrive nella build ne' nel repo di infernix.
# uso: powershell -NoProfile -ExecutionPolicy Bypass -File build-flash.ps1 [-AllowStale]
# Nano: aggiungere -Nano -Out C:\AI\infernix\bin-m5\flash-server-nano.exe
param(
  [string]$BuildDir = 'F:\infernix-build\mistral5',
  [string]$Source   = 'C:\AI\infernix\mistral5',
  [string]$Out      = 'C:\AI\infernix\bin-m5\flash-server.exe',
  [string]$Work     = 'F:\infernix-tmp\flash-server',
  [switch]$AllowStale,  # collega anche se gli header sono piu' recenti delle librerie
  [switch]$Nano         # definisce PLANCIA_NANO; BuildDir, Source e Work passano ai valori Nano
)
$ErrorActionPreference = 'Stop'
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'

if ($Nano) {
  if (-not $PSBoundParameters.ContainsKey('BuildDir')) { $BuildDir = 'F:\infernix-build\mistral5-nano' }
  if (-not $PSBoundParameters.ContainsKey('Source')) { $Source = 'C:\AI\infernix\src' }
  if (-not $PSBoundParameters.ContainsKey('Work')) { $Work = 'F:\infernix-tmp\flash-server-nano' }
  # Percorsi assoluti, per non farsi ingannare da "..", barre "/" o percorsi relativi.
  $Out, $Work = $Out, $Work | ForEach-Object {
    [IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($_))
  }
  # Il prefisso "flash-server-" tiene il server Nano visibile ai controlli GPU di Plancia.
  if ((Split-Path $Out) -ne 'C:\AI\infernix\bin-m5' -or (Split-Path $Out -Leaf) -notmatch '^flash-server-[\w.-]+\.exe$') {
    throw "-Nano requires -Out C:\AI\infernix\bin-m5\flash-server-<name>.exe (got $Out)"
  }
  if ($Work.TrimEnd('\') -eq 'F:\infernix-tmp\flash-server') { throw '-Nano requires a -Work folder other than the Flash one' }
}

# Variabili di un blocco "build <uscita>: ..." di build.ninja, piu' gli ingressi espliciti ("in").
function Get-NinjaBlock([string[]]$Lines, [string]$Output) {
  $start = -1
  for ($i = 0; $i -lt $Lines.Count; $i++) {
    if ($Lines[$i].StartsWith("build ${Output}: ", [StringComparison]::OrdinalIgnoreCase)) { $start = $i; break }
  }
  if ($start -lt 0) { throw "build.ninja does not contain $Output" }
  $block = @{}
  # Dopo la regola: ingressi espliciti fino al primo "|". "$:" e "$ " sono gli escape di ninja.
  $rest = $Lines[$start].Substring("build ${Output}: ".Length) -replace '\s\|.*$', ''
  $names = [regex]::Split($rest, '(?<!\$) +') | Where-Object { $_ }
  $block['in'] = @($names | Select-Object -Skip 1 | ForEach-Object { $_ -replace '\$([: $])', '$1' })
  for ($i = $start + 1; $i -lt $Lines.Count -and $Lines[$i] -match '^\s+(\w+) = (.*)$'; $i++) {
    $block[$Matches[1]] = $Matches[2] -replace '\$([: $])', '$1'
  }
  return $block
}

$cpp     = Join-Path $PSScriptRoot 'flash-server.cpp'
$target  = 'tests\CMakeFiles\infernix_mistral5_run.dir'
$runObj  = "$target\models\mistral5\run.cpp.obj"
$ninja   = [IO.File]::ReadAllLines((Join-Path $BuildDir 'build.ninja'))
$compile = Get-NinjaBlock $ninja $runObj
$link    = Get-NinjaBlock $ninja 'tests\infernix_mistral5_run.exe'
foreach ($name in 'DEFINES', 'FLAGS', 'INCLUDES') { if (-not $compile[$name]) { throw "build.ninja: missing $name for $runObj" } }
foreach ($name in 'LINK_FLAGS', 'LINK_PATH', 'LINK_LIBRARIES') { if (-not $link[$name]) { throw "build.ninja: missing $name for the target" } }

# Frontend: gli oggetti del target tranne run.cpp, che ha il proprio main.
$objects = @($link['in'] | Where-Object { $_ -like '*.obj' -and $_ -ne $runObj })
if ($objects.Count -lt 2) { throw 'build.ninja: frontend objects missing' }
$libs  = @([regex]::Matches($link['LINK_LIBRARIES'], '(?<!\S)src\\\S+\.lib') | ForEach-Object { $_.Value })
if ($libs.Count -eq 0) { throw 'build.ninja: infernix libraries missing' }
$missing = @($objects + $libs | Where-Object { -not (Test-Path -LiteralPath (Join-Path $BuildDir $_)) })
if ($missing.Count) { throw "Missing files (build infernix_mistral5_run first): $($missing -join ', ')" }

# Alcuni target collegano gia' mtp.cpp (Nano): in quel caso non va ricompilato ne' collegato due volte.
$builtMtp = $objects | Where-Object { $_ -like '*\models\mistral5\mtp.cpp.obj' }

# Un header cambiato dopo la libreria puo' spostare i campi di ProgramOptions: il collegamento
# riuscirebbe comunque, e il server leggerebbe opzioni sbagliate.
$pairs = @(
  @{ Headers = 'src\models\mistral5\*.h'; Built = 'src\models\infernix_mistral5.lib' }
  @{ Headers = 'src\models\mistral5\frontend\chat.h'; Built = ($objects | Where-Object { $_ -like '*chat.cpp.obj' }) }
  @{ Headers = 'src\models\mistral5\frontend\tekken.h'; Built = ($objects | Where-Object { $_ -like '*tekken.cpp.obj' }) }
  @{ Headers = 'src\core\device*.h'; Built = 'src\core\infernix_core.lib' }
)
if ($builtMtp) { $pairs += @{ Headers = 'src\models\mistral5\mtp.*'; Built = $builtMtp } }
$stale = @(foreach ($pair in $pairs) {
  $built = (Get-Item -LiteralPath (Join-Path $BuildDir $pair.Built)).LastWriteTimeUtc
  Get-ChildItem -Path (Join-Path $Source $pair.Headers) | Where-Object { $_.LastWriteTimeUtc -gt $built } |
    ForEach-Object { "$($_.Name) e' piu' recente di $($pair.Built)" }
})
if ($stale.Count) {
  $text = "Rebuild these libraries first: $($stale -join '; ')"
  if ($AllowStale) { Write-Warning $text } else { throw "$text. Use -AllowStale to continue with stale objects." }
}

# L'ambiente di Visual Studio stampa a volte un errore innocuo su un file batch.
$ErrorActionPreference = 'Continue'
$vs = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
Import-Module "$vs\Common7\Tools\Microsoft.VisualStudio.DevShell.dll"
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64' | Out-Null
$ErrorActionPreference = 'Stop'
$cl     = (Get-Command cl.exe).Source
$linker = Join-Path (Split-Path $cl) 'link.exe'   # non il "link" di Git

New-Item -ItemType Directory -Force -Path $Work, (Split-Path $Out) | Out-Null
$env:TEMP = $Work; $env:TMP = $Work
$obj = Join-Path $Work 'flash-server.obj'
$exe = Join-Path $Work 'flash-server.exe'
$ansi = [Text.Encoding]::Default

$defines = $compile['DEFINES']
if ($Nano) { $defines += ' /DPLANCIA_NANO' }
$clRsp = Join-Path $Work 'compile.rsp'
[IO.File]::WriteAllLines($clRsp, [string[]]@(
  '/nologo /TP /c /bigobj', $defines, $compile['INCLUDES'], $compile['FLAGS'],
  "/Fo`"$obj`"", "`"$cpp`""), $ansi)
if (-not $builtMtp) {
  $mtpCpp = Join-Path $Source 'src\models\mistral5\mtp.cpp'
  $mtpObj = Join-Path $Work 'flash-mtp.obj'
  $mtpRsp = Join-Path $Work 'mtp.rsp'
  [IO.File]::WriteAllLines($mtpRsp, [string[]]@(
    '/nologo /TP /c /bigobj', $defines, $compile['INCLUDES'], $compile['FLAGS'],
    "/Fo`"$mtpObj`"", "`"$mtpCpp`""), $ansi)
  $objects += $mtpObj
}
$linkRsp = Join-Path $Work 'link.rsp'
[IO.File]::WriteAllLines($linkRsp, [string[]](@(
  '/nologo', "`"$obj`"") + @($objects | ForEach-Object { "`"$_`"" }) + @(
  "/out:`"$exe`"", $link['LINK_FLAGS'], $link['LINK_PATH'], $link['LINK_LIBRARIES'], 'ws2_32.lib',
  '/MANIFEST:EMBED')), $ansi)

# I percorsi delle librerie sono relativi alla cartella di build, usata in sola lettura.
Push-Location $BuildDir
try {
  if (-not $builtMtp) {
    & $cl "@$mtpRsp"
    if ($LASTEXITCODE -ne 0) { throw "MTP compilation failed ($LASTEXITCODE)" }
  }
  & $cl "@$clRsp"
  if ($LASTEXITCODE -ne 0) { throw "Compilation failed ($LASTEXITCODE)" }
  & $linker "@$linkRsp"
  if ($LASTEXITCODE -ne 0) { throw "Link failed ($LASTEXITCODE)" }
} finally { Pop-Location }

# Copia solo a collegamento riuscito; fallisce, senza toccarlo, se il server e' acceso.
Copy-Item -LiteralPath $exe -Destination $Out -Force
Write-Output "OK $Out ($([math]::Round((Get-Item -LiteralPath $Out).Length / 1MB)) MB)"
