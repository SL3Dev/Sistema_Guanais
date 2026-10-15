@echo off
REM ============================================================
REM agendar_backup.bat - Alternativa manual ao botao do sistema.
REM
REM O normal e ativar o backup automatico em:
REM   Configuracoes > Backup na Nuvem (somente administradores)
REM
REM Use este arquivo apenas se o sistema nao conseguir criar a
REM tarefa sozinho (ex.: Apache rodando como servico do Windows).
REM A tarefa roda a cada 30 min; o sistema decide se ja e hora do
REM backup, de acordo com o horario configurado na tela.
REM
REM Para remover:  schtasks /delete /tn "Backup Sistema Guanais" /f
REM ============================================================

set "PHP=%~dp0..\..\php\php.exe"
if not exist "%PHP%" set "PHP=C:\xampp\php\php.exe"

schtasks /create /f /tn "Backup Sistema Guanais" /sc minute /mo 30 ^
  /tr "\"%PHP%\" \"%~dp0api\backup_agendado.php\""

if errorlevel 1 (
    echo.
    echo ERRO ao criar a tarefa. Tente "Executar como administrador".
    pause
    exit /b 1
)
echo.
echo Tarefa criada. Configure horario e destinos no sistema:
echo   Configuracoes ^> Backup na Nuvem
pause
