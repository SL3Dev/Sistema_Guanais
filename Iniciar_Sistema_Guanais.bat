@echo off
setlocal
title Inicializador - Sistema Guanais
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-guanais.ps1"
if errorlevel 1 pause
exit /b %errorlevel%
