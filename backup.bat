@echo off
REM ============================================================
REM backup.bat - Backup imediato do banco espaco_guanais
REM Espaco Guanais - Sistema de Gestao Clinica
REM
REM Pastas de destino (OneDrive, Google Drive...), retencao,
REM senha do .zip e horario do backup automatico agora sao
REM configurados no proprio sistema:
REM   Configuracoes > Backup na Nuvem (somente administradores)
REM
REM Este arquivo apenas dispara um backup na hora, usando
REM essas mesmas configuracoes.
REM ============================================================

set "PHP=%~dp0..\..\php\php.exe"
if not exist "%PHP%" set "PHP=C:\xampp\php\php.exe"

"%PHP%" "%~dp0api\backup_agendado.php" --agora
if errorlevel 1 (
    echo.
    echo ERRO: o backup falhou. Veja a mensagem acima.
    exit /b 1
)
exit /b 0
