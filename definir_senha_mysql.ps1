# definir_senha_mysql.ps1
# Define uma senha para o usuario root do MySQL (XAMPP) e configura o sistema para usa-la.
#
# O que faz:
#   1. Pede a nova senha (digitada por voce, nao aparece na tela)
#   2. Aplica a senha ao root do MySQL
#   3. Grava api\config.local.php      (usado pelo sistema - fora do git e bloqueado na web)
#   4. Grava api\mysql_backup.cnf      (usado pelo backup.bat e pelo iniciador)
#   5. Faz o phpMyAdmin pedir login (em vez de entrar direto sem senha)
#
# Como rodar: clique com o botao direito > "Executar com o PowerShell"
#   ou no terminal:  powershell -ExecutionPolicy Bypass -File definir_senha_mysql.ps1

param([string]$XamppDir = 'C:\xampp')
$ErrorActionPreference = 'Stop'

function Ler-Senha($prompt) {
    $s = Read-Host $prompt -AsSecureString
    $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

try {
    $root = $PSScriptRoot
    $mysql = Join-Path $XamppDir 'mysql\bin\mysql.exe'
    if (!(Test-Path $mysql)) { throw "mysql.exe nao encontrado em $mysql" }

    Write-Host '== Senha do MySQL - Espaco Guanais ==' -ForegroundColor Cyan
    Write-Host 'Use pelo menos 12 caracteres. Guarde a senha em local seguro.'
    $atual = Ler-Senha 'Senha ATUAL do root (deixe em branco se nunca definiu)'
    $nova = Ler-Senha 'NOVA senha'
    $conf = Ler-Senha 'Confirme a NOVA senha'
    if ($nova -ne $conf) { throw 'As senhas nao conferem. Nada foi alterado.' }
    if ($nova.Length -lt 12) { throw 'A senha precisa ter pelo menos 12 caracteres. Nada foi alterado.' }

    # Credenciais atuais em arquivo temporario (nao vao para a linha de comando)
    $tmp = [IO.Path]::GetTempFileName()
    $esc = { param($v) $v.Replace('\', '\\').Replace('"', '\"') }
    Set-Content $tmp -Encoding ASCII -Value "[client]`nuser=root`npassword=`"$(& $esc $atual)`""

    $novaSql = $nova.Replace('\', '\\').Replace("'", "\'")
    $sql = @"
ALTER USER IF EXISTS 'root'@'localhost' IDENTIFIED BY '$novaSql';
ALTER USER IF EXISTS 'root'@'127.0.0.1' IDENTIFIED BY '$novaSql';
ALTER USER IF EXISTS 'root'@'::1' IDENTIFIED BY '$novaSql';
FLUSH PRIVILEGES;
"@
    try {
        $sql | & $mysql "--defaults-extra-file=$tmp" -h localhost
        if ($LASTEXITCODE -ne 0) { throw 'O MySQL recusou a alteracao (senha atual incorreta ou MySQL parado). Nada foi alterado.' }
    } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }

    # config.local.php
    $phpSenha = $nova.Replace('\', '\\').Replace("'", "\'")
    $php = "<?php`n// Gerado por definir_senha_mysql.ps1 - NAO versionar, NAO compartilhar.`ndefine('DB_PASS', '$phpSenha');`n"
    [IO.File]::WriteAllText((Join-Path $root 'api\config.local.php'), $php, (New-Object Text.UTF8Encoding($false)))

    # mysql_backup.cnf
    [IO.File]::WriteAllText((Join-Path $root 'api\mysql_backup.cnf'), "[client]`nuser=root`npassword=`"$(& $esc $nova)`"`n", (New-Object Text.ASCIIEncoding))

    # phpMyAdmin: pedir login
    $pma = Join-Path $XamppDir 'phpMyAdmin\config.inc.php'
    if (Test-Path $pma) {
        Copy-Item $pma "$pma.bak-guanais" -Force
        $c = [IO.File]::ReadAllText($pma)
        $c = [Regex]::Replace($c, "(\`$cfg\['Servers'\]\[\`$i\]\['auth_type'\]\s*=\s*)'config'", "`$1'cookie'")
        if ($c -notmatch "blowfish_secret'\]\s*=\s*'[^']{32,}'") {
            $segredo = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
            $c = [Regex]::Replace($c, "(\`$cfg\['blowfish_secret'\]\s*=\s*)'[^']*'", "`$1'$segredo'")
        }
        [IO.File]::WriteAllText($pma, $c)
        Write-Host 'phpMyAdmin agora pede usuario/senha (backup: config.inc.php.bak-guanais).'
    }

    Write-Host 'Senha aplicada. Sistema, backup e iniciador ja usam a nova senha.' -ForegroundColor Green
    exit 0
} catch {
    Write-Host ('ERRO: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
