@echo off
rem Starts DocXtractor Lab and opens the ABBYY FineReader page: upload a PDF and get Word, HTML and Markdown.
rem It uses start.bat, so a portable Node.js is downloaded into .tools if the system has none that is recent enough.
rem The engine is not part of this repository: the page uses a local copy kept in the folder vendor-abbyy (ignored
rem by git) or the engine of a machine with ELO installed. See "Direct conversion with ABBYY FineReader" in README.md.
setlocal
cd /d "%~dp0"
set "LAB_PAGE=finereader.html"
call "%~dp0start.bat"
exit /b %errorlevel%
