param([switch]$Reset, [string]$XamppDir = 'C:\xampp')
$ErrorActionPreference = 'Stop'
try {
    $source = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
    $destination = [IO.Path]::GetFullPath((Join-Path $XamppDir 'htdocs\Sistema_Guanais')).TrimEnd('\')
    $php = Join-Path $XamppDir 'php\php.exe'
    $mysql = Join-Path $XamppDir 'mysql\bin\mysqld.exe'
    $dump = Join-Path $XamppDir 'mysql\bin\mysqldump.exe'
    foreach ($file in @($php, $mysql, $dump, (Join-Path $XamppDir 'apache\bin\httpd.exe'), "$source\api\manutencao-local.php", "$source\sql\database.sql", "$source\index.html")) {
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Arquivo necessario nao encontrado: $file" }
    }
    if (!$Reset) {
        Write-Host '1 - Abrir / atualizar o sistema mantendo os dados (padrao)'
        Write-Host '2 - Zerar os dados desta maquina uma unica vez, com backup'
        $answer = Read-Host 'Escolha 1 ou 2'
        if ($answer -eq '2') { $Reset = $true }
        elseif ($answer -ne '' -and $answer -ne '1') { throw 'Opcao invalida. Nada foi alterado.' }
    }
    if ($Reset) {
        Write-Host "Sera zerado somente o banco espaco_guanais desta maquina ($env:COMPUTERNAME)."
        Write-Host 'Pacientes, atendimentos, financeiro, despesas e usuarios serao removidos do banco ativo.'
        Write-Host 'O backup ficara fora do htdocs. Feche as outras abas do sistema antes de continuar.'
        if ((Read-Host 'Digite ZERAR para continuar') -cne 'ZERAR') { Write-Host 'Cancelado.'; exit 0 }
    }
    if (!(Get-Process mysqld -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath $mysql -ArgumentList ('--defaults-file="{0}\mysql\bin\my.ini"' -f $XamppDir) -WindowStyle Hidden
    }
    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        $client = New-Object Net.Sockets.TcpClient
        try { $client.Connect('127.0.0.1', 3306); $ready = $true } catch {} finally { $client.Dispose() }
        if ($ready) { break }; Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'MySQL nao respondeu na porta 3306.' }
    $state = & $php "$source\api\manutencao-local.php" --check
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao verificar o banco. Nenhum dado foi apagado.' }
    if ($Reset) {
        $backup = Join-Path $XamppDir ('backups\Sistema_Guanais\antes-limpeza-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $backup | Out-Null
        if ($state -eq 'EXISTE') {
            # Se o MySQL tiver senha (definir_senha_mysql.ps1), as credenciais vêm do mysql_backup.cnf
            $cnf = Join-Path $destination 'api\mysql_backup.cnf'
            $defaultsArg = if (Test-Path -LiteralPath $cnf) { "--defaults-extra-file=$cnf" } else { '--no-defaults' }
            & $dump $defaultsArg --host=localhost --port=3306 --user=root --single-transaction --routines --events --triggers --add-drop-database --databases espaco_guanais "--result-file=$backup\banco.sql"
            if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$backup\banco.sql") -or (Get-Item -LiteralPath "$backup\banco.sql").Length -eq 0) { throw 'Backup falhou. Limpeza cancelada.' }
        }
        if (Test-Path -LiteralPath $destination) {
            & robocopy $destination "$backup\arquivos" /E /XJ /R:1 /W:1 /XD .git /NFL /NDL /NJH /NJS
            if ($LASTEXITCODE -ge 8) { throw 'Backup dos arquivos falhou. Limpeza cancelada.' }
        }
        Write-Host "Backup salvo em: $backup"
    }
    if ($source -ne $destination) {
        if ($source.StartsWith($destination + '\', [StringComparison]::OrdinalIgnoreCase) -or $destination.StartsWith($source + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Origem e destino nao podem estar um dentro do outro.' }
        # Atualiza o codigo sem apagar anexos nem substituir a identidade local.
        & robocopy $source $destination /E /XJ /R:1 /W:1 /XD .git .agents .codex output uploads /XF .installation-id Guanais-todas-as-imagens.zip /NFL /NDL /NJH /NJS
        if ($LASTEXITCODE -ge 8) { throw 'Falha ao copiar o sistema. O banco nao foi zerado.' }
    }
    if (!(Get-Process httpd -ErrorAction SilentlyContinue)) {
        Start-Process -FilePath (Join-Path $XamppDir 'apache\bin\httpd.exe') -WorkingDirectory (Join-Path $XamppDir 'apache') -WindowStyle Hidden
    }
    $url = 'http://localhost/Sistema_Guanais/'
    $serverId = [guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath "$destination\.guanais-start-id.txt" -Value $serverId -Encoding ASCII
    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        try {
            $response = Invoke-WebRequest ($url + '.guanais-start-id.txt?check=' + $serverId) -UseBasicParsing -TimeoutSec 2
            if ($response.Content.Trim() -ne $serverId) { throw 'Endereco atendido por outra instalacao.' }
            $ready = $true; break
        } catch { Start-Sleep -Seconds 1 }
    }
    if (!$ready) { throw 'Nao foi possivel verificar o sistema no Apache. Confira a porta 80 e o DocumentRoot do XAMPP.' }
    $mode = '--create'
    if ($Reset) { $mode = '--reset' }
    & $php "$destination\api\manutencao-local.php" $mode
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao inicializar o banco. Preserve o backup indicado acima para recuperacao.' }
    $query = 'v=' + [guid]::NewGuid().ToString('N')
    if ($Reset) { $query += '&reset=1' }
    Start-Process ($url + 'iniciar.html?' + $query)
    Write-Host 'Sistema aberto. Para banco novo: usuario admin, senha 0301. Altere a senha apos entrar.'
    exit 0
} catch {
    Write-Host ('ERRO: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
