@echo off
setlocal EnableExtensions
title 快速词典 启动器

set "ROOT=%~dp0"
set "APP=%ROOT%app"
set "URL=http://127.0.0.1:8765"
set "NO_BROWSER=0"
set "CHECK_ONLY=0"
set "NEED_BUILD=0"
set "SRC_STATE=missing"
set "RUNNING=0"

if exist "D:\tmp" (
  if not exist "D:\tmp\npmcache" mkdir "D:\tmp\npmcache"
  if not exist "D:\tmp\temp" mkdir "D:\tmp\temp"
  set "npm_config_cache=D:\tmp\npmcache"
  set "TMP=D:\tmp\temp"
  set "TEMP=D:\tmp\temp"
)
set "QD_TMP=%TEMP%\quickdict"
if not exist "%QD_TMP%" mkdir "%QD_TMP%"

:parse
if "%~1"=="" goto parsed
if /I "%~1"=="--no-browser" set "NO_BROWSER=1"
if /I "%~1"=="--check" set "CHECK_ONLY=1"
shift
goto parse
:parsed

echo 快速词典 启动器
echo.

if not exist "%APP%\package.json" (
  echo [错误] 找不到 "%APP%\package.json"，请把本脚本放在词典根目录
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 goto fallback_node
goto node_ok

:fallback_node
if not exist "D:\Program Files (x86)\NodeJS\node.exe" goto no_node
set "PATH=D:\Program Files (x86)\NodeJS;%PATH%"
echo [提示] node 不在 PATH，已临时改用 D:\Program Files (x86)\NodeJS
goto node_ok

:no_node
echo [错误] 找不到 node。请先安装 Node.js 24（数据库用到内置 node:sqlite）
exit /b 1

:node_ok
set "NODE_V="
for /f "delims=" %%V in ('node -v 2^>nul') do set "NODE_V=%%V"
if not defined NODE_V (
  echo [错误] node 无法运行
  exit /b 1
)
echo [环境] node %NODE_V%

if exist "%APP%\node_modules" goto deps_ok
if "%CHECK_ONLY%"=="1" goto deps_missing_check
echo [步骤] 缺少 node_modules，正在安装依赖…
pushd "%APP%"
call npm install
if errorlevel 1 goto install_failed
popd
goto deps_ok

:deps_missing_check
echo [自检] 缺少 node_modules，需要先运行 npm install
exit /b 1

:install_failed
echo [错误] 依赖安装失败，请看上面的报错
exit /b 1

:deps_ok
if not exist "%APP%\dist\index.html" goto build_decided
node -e "const fs=require('fs'),p=require('path');const app=process.argv[1];let newest=0;const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=p.join(d,e.name);if(e.isDirectory()){walk(f);}else{const t=fs.statSync(f).mtimeMs;if(t>newest)newest=t;}}};for(const d of ['src','public']){const dir=p.join(app,d);if(fs.existsSync(dir))walk(dir);}for(const f of ['index.html','vite.config.ts']){const fp=p.join(app,f);if(fs.existsSync(fp)){const t=fs.statSync(fp).mtimeMs;if(t>newest)newest=t;}}const dist=p.join(app,'dist','index.html');const dt=fs.existsSync(dist)?fs.statSync(dist).mtimeMs:0;console.log(newest>dt?'newer':'ok');" "%APP%" > "%QD_TMP%\build-check.txt" 2>nul
set "SRC_STATE="
set /p SRC_STATE=<"%QD_TMP%\build-check.txt"
if not defined SRC_STATE set "SRC_STATE=unknown"

:build_decided
if /I "%SRC_STATE%"=="ok" set "NEED_BUILD=0"
if /I "%SRC_STATE%"=="newer" set "NEED_BUILD=1"
if /I "%SRC_STATE%"=="missing" set "NEED_BUILD=1"
if /I "%SRC_STATE%"=="unknown" set "NEED_BUILD=1"

curl -s -m 2 "%URL%/api/health" > "%QD_TMP%\health.txt" 2>nul
findstr /C:"ok" "%QD_TMP%\health.txt" >nul 2>nul && set "RUNNING=1"

if "%CHECK_ONLY%"=="1" goto report

if "%NEED_BUILD%"=="0" goto skip_build
echo [步骤] 正在构建前端（类型检查 + 打包），可能要几十秒…
pushd "%APP%"
call npm run build
if errorlevel 1 goto build_failed
popd
goto skip_build

:build_failed
echo [错误] 构建失败，请看上面的报错
exit /b 1

:skip_build
if "%RUNNING%"=="1" goto already
echo [步骤] 启动本地服务…
pushd "%APP%"
start "快速词典 服务" cmd /k npm start
popd
set /a TRIES=0

:wait
ping -n 2 127.0.0.1 >nul
curl -s -m 2 "%URL%/api/health" > "%QD_TMP%\health.txt" 2>nul
findstr /C:"ok" "%QD_TMP%\health.txt" >nul 2>nul && goto ready
set /a TRIES+=1
if %TRIES% LSS 30 goto wait
echo [错误] 服务 30 秒内没有就绪，请看服务窗口里的报错
exit /b 1

:ready
echo [完成] 已就绪：%URL%
if "%NO_BROWSER%"=="0" start "" "%URL%"
exit /b 0

:already
echo [提示] 服务已在运行：%URL%
if "%NO_BROWSER%"=="0" start "" "%URL%"
exit /b 0

:report
echo [自检] node：%NODE_V%
echo [自检] 前端源码与构建产物：%SRC_STATE%（ok=产物是最新的；newer=源码更新；missing=没有构建产物；unknown=判断失败）
echo [自检] 是否需要构建：%NEED_BUILD%
echo [自检] 服务是否已在运行：%RUNNING%（1=已在 %URL% 运行）
echo [自检] 参数：--check 只自检；--no-browser 启动后不开浏览器
exit /b 0
