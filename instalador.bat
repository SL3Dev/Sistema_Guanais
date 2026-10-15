@echo off
setlocal
title Instalacao limpa - Sistema Guanais
REM Distribua a pasta completa. A limpeza exige confirmacao e backup.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-guanais.ps1" -Reset
if errorlevel 1 pause
exit /b %errorlevel%
