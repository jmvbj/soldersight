<#
.SYNOPSIS
  一键脚本:调用 Parser 从 .kicad_pcb 生成 board.json 与 board_data.ts,并准备 remote_config.local.ts。

.PARAMETER Pcb
  Source_PCB 路径(.kicad_pcb)。

.PARAMETER Side
  导出的板面,F.Cu 或 B.Cu,缺省 B.Cu。

.PARAMETER OutDir
  输出目录,缺省为 Assets\SolderSight\data。

.EXAMPLE
  .\scripts\setup.ps1 D:\boards\my.kicad_pcb -Side B.Cu

.NOTES
  退出码:0 成功;1 运行失败(路径不存在、找不到 Python、Parser 失败等);2 参数非法。
  Parser 先写入临时目录,成功后才替换已有文件;失败时不改动已有的 board.json 与 board_data.ts。
#>
param(
    [Parameter(Position = 0)]
    [string]$Pcb,
    [string]$Side = 'B.Cu',
    [string]$OutDir
)

$ErrorActionPreference = 'Stop'

function Fail([string]$Message, [int]$Code = 1) {
    [Console]::Error.WriteLine("[setup] 错误:$Message")
    exit $Code
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$ParserPath = Join-Path $RepoRoot 'tools\parse_pcb.py'
$ConfigDir = Join-Path $RepoRoot 'Assets\SolderSight\config'
if (-not $OutDir) { $OutDir = Join-Path $RepoRoot 'Assets\SolderSight\data' }

# 1. 参数检查
if (-not $Pcb) {
    Fail "缺少 Source_PCB 路径。用法:.\scripts\setup.ps1 <路径\xxx.kicad_pcb> [-Side F.Cu|B.Cu] [-OutDir <目录>]" 2
}
if ($Side -ne 'F.Cu' -and $Side -ne 'B.Cu') {
    Fail "Side 只能是 F.Cu 或 B.Cu,当前为 '$Side'。" 2
}
if (-not (Test-Path -LiteralPath $Pcb -PathType Leaf)) {
    Fail "找不到 PCB 文件:$Pcb"
}
if ([IO.Path]::GetExtension($Pcb).ToLowerInvariant() -ne '.kicad_pcb') {
    Fail "输入文件扩展名应为 .kicad_pcb:$Pcb"
}
if (-not (Test-Path -LiteralPath $ParserPath -PathType Leaf)) {
    Fail "找不到 Parser:$ParserPath"
}

# 2. 查找 Python(python / python3 / py -3)
$PythonExe = $null
$PythonPrefix = @()
foreach ($cand in @('python', 'python3')) {
    $cmd = Get-Command $cand -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) {
        & $cmd.Source -c 'import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)' 2>$null
        if ($LASTEXITCODE -eq 0) { $PythonExe = $cmd.Source; break }
    }
}
if (-not $PythonExe) {
    $py = Get-Command 'py' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($py) { $PythonExe = $py.Source; $PythonPrefix = @('-3') }
}
if (-not $PythonExe) {
    Fail "未找到 Python 3。请先安装 Python 3 并加入 PATH。"
}

# 3. Parser 先写入临时目录
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$TmpDir = Join-Path $OutDir ('.setup_tmp_' + [Guid]::NewGuid().ToString('N'))
$exitCode = 0
try {
    New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
    $TmpJson = Join-Path $TmpDir 'board.json'
    $TmpTs = Join-Path $TmpDir 'board_data.ts'

    $env:PYTHONUTF8 = '1'
    & $PythonExe @PythonPrefix $ParserPath $Pcb -o $TmpJson --side $Side --ts-out $TmpTs
    $parserExit = $LASTEXITCODE
    if ($parserExit -ne 0) {
        Fail "Parser 返回非零退出码 $parserExit,已有的 board.json 与 board_data.ts 未被改动。"
    }
    foreach ($f in @($TmpJson, $TmpTs)) {
        if (-not (Test-Path -LiteralPath $f -PathType Leaf) -or (Get-Item -LiteralPath $f).Length -eq 0) {
            Fail "Parser 未生成有效输出:$f,已有文件未被改动。"
        }
    }

    # 4. 替换目标文件
    Move-Item -LiteralPath $TmpJson -Destination (Join-Path $OutDir 'board.json') -Force
    Move-Item -LiteralPath $TmpTs -Destination (Join-Path $OutDir 'board_data.ts') -Force
    Write-Host "[setup] 已生成 $(Join-Path $OutDir 'board.json')"
    Write-Host "[setup] 已生成 $(Join-Path $OutDir 'board_data.ts')"
}
catch {
    [Console]::Error.WriteLine("[setup] 错误:$($_.Exception.Message)")
    $exitCode = 1
}
finally {
    if (Test-Path -LiteralPath $TmpDir) {
        Remove-Item -LiteralPath $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
if ($exitCode -ne 0) { exit $exitCode }

# 5. remote_config.local.ts 不存在时从示例复制(已存在则不覆盖)
$ConfigExample = Join-Path $ConfigDir 'remote_config.example.ts'
$ConfigLocal = Join-Path $ConfigDir 'remote_config.local.ts'
if (Test-Path -LiteralPath $ConfigLocal) {
    Write-Host "[setup] remote_config.local.ts 已存在,保持不变。"
}
elseif (Test-Path -LiteralPath $ConfigExample) {
    Copy-Item -LiteralPath $ConfigExample -Destination $ConfigLocal
    Write-Host "[setup] 已从示例创建 $ConfigLocal,请填写你自己的云端地址与匿名密钥(该文件已被 .gitignore 排除)。"
}
else {
    Fail "找不到配置示例:$ConfigExample"
}
exit 0
