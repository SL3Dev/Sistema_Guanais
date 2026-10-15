# configurar_https.ps1
# Gera um certificado HTTPS para este computador e configura o Apache do XAMPP.
#
# Por que: o XAMPP vem com um certificado genérico de "localhost". Acessando pela rede
# (ex.: https://192.168.1.7/Sistema_Guanais) o navegador mostra "site não seguro".
# Este script cria uma autoridade certificadora (CA) própria da clínica e um certificado
# válido para o nome e os IPs deste computador.
#
# O que faz:
#   1. Cria a CA "Espaco Guanais CA" (uma vez; reaproveita se já existir)
#   2. Emite o certificado do servidor (nome do PC, IPs da rede, localhost), válido por 2 anos
#   3. Faz backup e substitui conf\ssl.crt\server.crt e conf\ssl.key\server.key do Apache
#   4. Exporta certificado_clinica_CA.crt: instale-o em cada computador/celular da clínica
#      (duplo clique > Instalar > Computador local > "Autoridades de Certificação Raiz Confiáveis")
#   5. Se rodar como Administrador, já instala a CA neste computador
#
# Rode de novo se o IP do computador mudar. Depois reinicie o Apache no painel do XAMPP.
#   powershell -ExecutionPolicy Bypass -File configurar_https.ps1

param([string]$XamppDir = 'C:\xampp')
$ErrorActionPreference = 'Stop'

try {
    $openssl = Join-Path $XamppDir 'apache\bin\openssl.exe'
    $confDir = Join-Path $XamppDir 'apache\conf'
    if (!(Test-Path $openssl)) { throw "openssl.exe não encontrado em $openssl" }

    # A CA fica fora do htdocs (nunca acessível pela web)
    $caDir = Join-Path $XamppDir 'apache\conf\guanais-ca'
    New-Item -ItemType Directory -Force $caDir | Out-Null
    $tmp = Join-Path $env:TEMP ('guanais-ssl-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force $tmp | Out-Null
    $env:OPENSSL_CONF = Join-Path $tmp 'vazio.cnf'
    Set-Content $env:OPENSSL_CONF -Value '' -Encoding ASCII

    $caKey = Join-Path $caDir 'ca.key'
    $caCrt = Join-Path $caDir 'ca.crt'
    if (!(Test-Path $caKey) -or !(Test-Path $caCrt)) {
        Write-Host 'Criando a autoridade certificadora da clínica...'
        & $openssl req -x509 -new -nodes -newkey rsa:2048 -sha256 -days 3650 -keyout $caKey -out $caCrt -subj '/CN=Espaco Guanais CA/O=Espaco Guanais'
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar a CA' }
    }

    # Nomes e IPs deste computador
    $nomes = @('localhost', $env:COMPUTERNAME, "$($env:COMPUTERNAME).local") | Select-Object -Unique
    $ips = @('127.0.0.1') + @(Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress) | Select-Object -Unique
    $san = (($nomes | ForEach-Object { "DNS:$_" }) + ($ips | ForEach-Object { "IP:$_" })) -join ','
    Write-Host "Certificado para: $san"

    $ext = Join-Path $tmp 'ext.cnf'
    Set-Content $ext -Encoding ASCII -Value @"
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$san
"@
    $srvKey = Join-Path $tmp 'server.key'
    $srvCsr = Join-Path $tmp 'server.csr'
    $srvCrt = Join-Path $tmp 'server.crt'
    & $openssl req -new -nodes -newkey rsa:2048 -keyout $srvKey -out $srvCsr -subj "/CN=$($env:COMPUTERNAME)/O=Espaco Guanais"
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar a chave do servidor' }
    & $openssl x509 -req -in $srvCsr -CA $caCrt -CAkey $caKey -CAcreateserial -out $srvCrt -days 825 -sha256 -extfile $ext
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao assinar o certificado' }

    # Backup e substituição no Apache
    $carimbo = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($par in @(@('ssl.crt\server.crt', $srvCrt), @('ssl.key\server.key', $srvKey))) {
        $destino = Join-Path $confDir $par[0]
        if (Test-Path $destino) { Copy-Item $destino "$destino.bak-$carimbo" }
        Copy-Item $par[1] $destino -Force
    }

    # CA para instalar nos outros computadores
    $saida = Join-Path $PSScriptRoot 'certificado_clinica_CA.crt'
    Copy-Item $caCrt $saida -Force

    $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($admin) {
        Import-Certificate -FilePath $caCrt -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
        Write-Host 'CA instalada como confiável neste computador.'
    } else {
        Write-Host 'Para confiar neste computador também: rode este script como Administrador, ou instale certificado_clinica_CA.crt manualmente.' -ForegroundColor Yellow
    }

    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host ''
    Write-Host 'Pronto. Agora:' -ForegroundColor Green
    Write-Host '  1. Reinicie o Apache no painel do XAMPP (Stop / Start).'
    Write-Host "  2. Nos outros computadores, instale $saida"
    Write-Host '     (duplo clique > Instalar certificado > Máquina local > Autoridades de Certificação Raiz Confiáveis).'
    Write-Host "  3. Acesse: https://$($ips | Where-Object { $_ -ne '127.0.0.1' } | Select-Object -First 1)/Sistema_Guanais"
    exit 0
} catch {
    Write-Host ('ERRO: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
