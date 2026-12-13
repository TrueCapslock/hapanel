param(
  [string]$Share = '\\HOMEASSISTANT\share',
  [pscredential]$Credential
)

$ErrorActionPreference = 'Stop'
$projectRoot = Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')
$distPath = Join-Path $projectRoot 'dist'
$entryPoint = Join-Path $distPath 'index.html'
if (-not (Test-Path -LiteralPath $entryPoint -PathType Leaf)) {
  throw 'Missing dist/index.html. Run npm run build first.'
}

if (-not $Credential -and $env:HAPANEL_DEPLOY_USERNAME -and $env:HAPANEL_DEPLOY_PASSWORD) {
  $password = ConvertTo-SecureString $env:HAPANEL_DEPLOY_PASSWORD -AsPlainText -Force
  $Credential = [pscredential]::new($env:HAPANEL_DEPLOY_USERNAME, $password)
}
$driveOptions = @{ Name = 'HAPDeploy'; PSProvider = 'FileSystem'; Root = $Share }
if ($Credential) {
  $driveOptions.Credential = $Credential
}

New-PSDrive @driveOptions | Out-Null
try {
  $target = 'HAPDeploy:\htdocs'
  if (-not (Test-Path -LiteralPath $target -PathType Container)) {
    throw 'Target folder HAPDeploy:\htdocs does not exist'
  }

  Get-ChildItem -LiteralPath $distPath -Force |
    Where-Object { $_.Name -ne 'index.html' } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force }
  Copy-Item -LiteralPath $entryPoint -Destination $target -Force
  'HAPanel deployed.'
} finally {
  Remove-PSDrive -Name HAPDeploy
}
