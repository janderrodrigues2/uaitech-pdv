# Define as senhas do PDV direto no Cloudflare e republica. Nada é salvo em arquivo.
$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object Text.UTF8Encoding $false  # senhas com acento
$env:Path = "$env:ProgramFiles\nodejs;$env:Path"
$env:WRANGLER_SEND_METRICS = 'false'
$env:CLOUDFLARE_API_TOKEN = [Environment]::GetEnvironmentVariable('CLOUDFLARE_API_TOKEN', 'User')
$env:CLOUDFLARE_ACCOUNT_ID = [Environment]::GetEnvironmentVariable('CLOUDFLARE_ACCOUNT_ID', 'User')
Set-Location "$PSScriptRoot\..\pdv"

function Read-Senha($quem) {
    while ($true) {
        $a = [Net.NetworkCredential]::new('', (Read-Host "Senha do usuario $quem (minimo 8 caracteres)" -AsSecureString)).Password
        $b = [Net.NetworkCredential]::new('', (Read-Host 'Repita a senha' -AsSecureString)).Password
        if ($a.Length -ge 8 -and $a -ceq $b) { return $a }
        Write-Host 'Senhas diferentes ou curtas. Tente de novo.' -ForegroundColor Yellow
    }
}
function Set-Segredo($nome, $valor) {
    $valor | npx.cmd --yes wrangler@4 pages secret put $nome --project-name uaitech-pdv
    if ($LASTEXITCODE -ne 0) { throw "Falhou ao gravar $nome" }
}

$loja = Read-Senha 'LOJA'
$dono = Read-Senha 'DONO'
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
Set-Segredo 'SENHA_LOJA' $loja
Set-Segredo 'SENHA_DONO' $dono
Set-Segredo 'SESSAO_SEGREDO' ([Convert]::ToBase64String($bytes))
npx.cmd --yes wrangler@4 pages deploy --branch main
if ($LASTEXITCODE -ne 0) { throw 'Falhou ao republicar' }
Write-Host 'Pronto. Entre em https://uaitech-pdv.pages.dev' -ForegroundColor Green
