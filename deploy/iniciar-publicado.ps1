# Sobe o Mentary compilado no Windows para uso pelo Tailscale (veja docs/PUBLICAR-NA-WEB.md).
# Uso, na pasta do projeto:  powershell -ExecutionPolicy Bypass -File deploy\iniciar-publicado.ps1
# Use -SemCompilar para pular o build quando o código não mudou.
param([switch]$SemCompilar)
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

if (-not (Test-Path ".env")) { throw "Crie o arquivo .env a partir do .env.example antes de publicar." }
$envTexto = Get-Content ".env" -Raw
if ($envTexto -notmatch "(?m)^MENTARY_ALLOWED_HOSTS=\S*\.ts\.net") {
  Write-Warning "MENTARY_ALLOWED_HOSTS no .env não tem o endereço .ts.net. Pelo Tailscale a API vai responder 'Endereço não reconhecido'."
}
if ($envTexto -notmatch "(?m)^MENTARY_HTTPS=true") {
  Write-Warning "MENTARY_HTTPS=true não está no .env."
}

Write-Host "1/3 Banco e backup (Docker)..."
docker compose --profile server up -d postgres backup
if ($LASTEXITCODE -ne 0) { throw "O Docker não subiu. Abra o Docker Desktop e tente de novo." }

if (-not $SemCompilar) {
  Write-Host "2/3 Compilando interface e API..."
  Push-Location "src\frontend"; npm run build; if ($LASTEXITCODE -ne 0) { throw "Falha no build da interface." }; Pop-Location
  Push-Location "src\backend"; npm run build; if ($LASTEXITCODE -ne 0) { throw "Falha no build da API." }; Pop-Location
} else {
  Write-Host "2/3 Build pulado (-SemCompilar)."
}

Write-Host "3/3 Iniciando o Mentary em http://127.0.0.1:3000 (feche esta janela ou Ctrl+C para parar)..."
Set-Location "src\backend"
$env:NODE_ENV = "production"
npm start
