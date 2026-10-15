@echo off
REM Testes automaticos do Sistema Guanais.
REM Usam um banco descartavel (criado e apagado a cada execucao): os dados reais nao sao tocados.
REM Requisito: MySQL do XAMPP ligado.
set "PHP=%~dp0..\..\..\php\php.exe"
if not exist "%PHP%" set "PHP=C:\xampp\php\php.exe"
"%PHP%" "%~dp0run_tests.php"
set "RESULTADO=%ERRORLEVEL%"
echo.
pause
exit /b %RESULTADO%
