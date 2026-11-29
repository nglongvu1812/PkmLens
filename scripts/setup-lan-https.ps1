param([Parameter(Mandatory=$true)][string]$LanIp)
$ErrorActionPreference = 'Stop'
$parsed = $null
if (-not [Net.IPAddress]::TryParse($LanIp, [ref]$parsed) -or $parsed.AddressFamily -ne 'InterNetwork' -or
    -not (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $LanIp -ErrorAction SilentlyContinue)) {
    throw 'LanIp must be an IPv4 address assigned to this computer.'
}
$project = Split-Path $PSScriptRoot -Parent
$tlsDir = Join-Path $project 'data/lan/tls'
New-Item -ItemType Directory -Path $tlsDir -Force | Out-Null
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
& icacls.exe $tlsDir /inheritance:r /grant:r "*$($identity.User.Value):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict certificate directory permissions.' }
$stateFile = Join-Path $tlsDir 'state.json'
$state = if (Test-Path $stateFile) { Get-Content $stateFile -Raw | ConvertFrom-Json } else { $null }
$store = 'Cert:\CurrentUser\My'
if ($state) {
    $ca = Get-Item "$store\$($state.ca_thumbprint)" -ErrorAction Stop
    if (-not $ca.HasPrivateKey -or $ca.NotAfter -le (Get-Date).AddDays(2)) {
        throw 'Local CA is missing its signing key or expiring. Renew the CA and re-trust it on test devices.'
    }
    $leaf = Get-Item "$store\$($state.server_thumbprint)" -ErrorAction SilentlyContinue
    if ($state.ip -eq $LanIp -and $leaf -and $leaf.NotAfter -gt (Get-Date).AddDays(1) -and
        (Test-Path (Join-Path $tlsDir 'server.pfx')) -and (Test-Path (Join-Path $tlsDir 'server-password.txt'))) {
        Write-Output "Reusing HTTPS certificate for $LanIp"
        exit 0
    }
} else {
    $ca = New-SelfSignedCertificate -Type Custom -Subject 'CN=PkmLens Local Test CA' -FriendlyName 'PkmLens Local Test CA' `
        -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyExportPolicy NonExportable `
        -KeyUsage CertSign,CRLSign -CertStoreLocation $store -NotAfter (Get-Date).AddYears(1) `
        -TextExtension @('2.5.29.19={critical}{text}ca=TRUE&pathlength=0')
}
$expires = (Get-Date).AddDays(90)
if ($ca.NotAfter -lt $expires) { $expires = $ca.NotAfter }
$leaf = New-SelfSignedCertificate -Type Custom -Subject "CN=$LanIp" -FriendlyName 'PkmLens LAN HTTPS' -Signer $ca `
    -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyExportPolicy Exportable `
    -KeyUsage DigitalSignature,KeyEncipherment -CertStoreLocation $store -NotAfter $expires `
    -TextExtension @("2.5.29.17={text}IPAddress=$LanIp&IPAddress=127.0.0.1&DNS=localhost",
                     '2.5.29.37={text}1.3.6.1.5.5.7.3.1', '2.5.29.19={critical}{text}ca=FALSE')
$password = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
Export-PfxCertificate -Cert $leaf -FilePath (Join-Path $tlsDir 'server.pfx') `
    -Password (ConvertTo-SecureString $password -AsPlainText -Force) | Out-Null
Set-Content -LiteralPath (Join-Path $tlsDir 'server-password.txt') -Value $password -Encoding UTF8
Export-Certificate -Cert $ca -FilePath (Join-Path $tlsDir 'pkmlens-local-ca.cer') -Type CERT | Out-Null
$pem = "-----BEGIN CERTIFICATE-----" + [Environment]::NewLine +
    [Convert]::ToBase64String($ca.RawData, [Base64FormattingOptions]::InsertLineBreaks) +
    [Environment]::NewLine + "-----END CERTIFICATE-----"
Set-Content -LiteralPath (Join-Path $tlsDir 'pkmlens-local-ca.pem') -Value $pem -Encoding ASCII
@{ ip=$LanIp; ca_thumbprint=$ca.Thumbprint; server_thumbprint=$leaf.Thumbprint; expires=$leaf.NotAfter.ToUniversalTime().ToString('o') } |
    ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
Write-Output "Created HTTPS certificate for $LanIp. Public CA: $tlsDir/pkmlens-local-ca.cer"
Write-Output 'No trusted-root store was changed. Install the public CA on each test device.'
