@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   KHO HANG - HE THONG TRA CUU & QUAN LY VI TRI O
echo ===================================================
echo Dang khoi dong may chu tai http://127.0.0.1:8765 ...
start "" http://127.0.0.1:8765
python server.py
pause
