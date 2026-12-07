@echo off
setlocal
title Goethe A1 Studio
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on PATH. Please install Node.js 22+ to launch Goethe A1 Studio.
  pause
  exit /b 1
)

node "%~dp0scripts\serve-studio.mjs"
if errorlevel 1 (
  echo.
  echo Server exited unexpectedly.
  pause
)
