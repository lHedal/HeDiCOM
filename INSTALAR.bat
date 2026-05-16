@echo off
chcp 65001 >nul 2>&1
title HeDiCOM — Instalador
color 0E

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║       HeDiCOM — Instalador de Primera Vez            ║
echo  ╚══════════════════════════════════════════════════════╝
echo.
echo  Este instalador preparará todo lo necesario para
echo  ejecutar HeDiCOM en este equipo.
echo.
echo  Requisitos previos:
echo    - XAMPP instalado (https://www.apachefriends.org)
echo    - Python 3.12+ instalado (https://www.python.org)
echo      (marcar "Add Python to PATH" durante instalación)
echo.
echo  ¿Desea continuar con la instalación?
echo.
choice /C SN /M "  Continuar (S=Si, N=No)"
if errorlevel 2 exit /b

set "APP_DIR=%~dp0"
set "APP_DIR=%APP_DIR:~0,-1%"

:: ───────────────────────────────────────────────────────
:: 1. Verificar Python
:: ───────────────────────────────────────────────────────
echo.
echo  [1/4] Verificando Python...

where python >nul 2>&1
if errorlevel 1 (
    echo.
    echo  [ERROR] Python no está instalado o no está en el PATH.
    echo.
    echo  Pasos para instalar Python:
    echo    1. Vaya a https://www.python.org/downloads/
    echo    2. Descargue Python 3.12 o superior
    echo    3. Al instalar, MARQUE "Add Python to PATH"
    echo    4. Reinicie esta ventana y ejecute de nuevo
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('python --version') do set PY_VER=%%i
echo  [OK] %PY_VER%

:: ───────────────────────────────────────────────────────
:: 2. Crear entorno virtual
:: ───────────────────────────────────────────────────────
echo.
echo  [2/4] Creando entorno virtual de Python...

if exist "%APP_DIR%\.venv\Scripts\python.exe" (
    echo  [OK] Entorno virtual ya existe
) else (
    python -m venv "%APP_DIR%\.venv"
    if errorlevel 1 (
        echo  [ERROR] No se pudo crear el entorno virtual.
        pause
        exit /b 1
    )
    echo  [OK] Entorno virtual creado
)

set "PY=%APP_DIR%\.venv\Scripts\python.exe"

:: ───────────────────────────────────────────────────────
:: 3. Instalar dependencias
:: ───────────────────────────────────────────────────────
echo.
echo  [3/4] Instalando dependencias de Python...
echo         (esto puede tardar 10-20 minutos la primera vez)
echo.

"%PY%" -m pip install --upgrade pip

echo.
echo  Instalando paquetes base...
"%PY%" -m pip install fastapi uvicorn[standard] python-multipart pydantic httpx aiofiles

echo.
echo  Instalando procesamiento DICOM...
"%PY%" -m pip install pydicom numpy Pillow scikit-image SimpleITK nibabel dicom2nifti scipy

echo.
echo  Instalando PyTorch (CPU)...
"%PY%" -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu

echo.
echo  Instalando IA médica (MONAI + TotalSegmentator)...
"%PY%" -m pip install monai TotalSegmentator

:: Verificar instalación
echo.
echo  Verificando instalación...
"%PY%" -c "import fastapi; import torch; import SimpleITK; print('Dependencias base: OK')"
if errorlevel 1 (
    echo  [AVISO] Algunas dependencias podrían no haberse instalado correctamente.
) else (
    echo  [OK] Todas las dependencias instaladas
)

"%PY%" -c "from totalsegmentator.python_api import totalsegmentator; print('TotalSegmentator: OK')" 2>nul
if errorlevel 1 (
    echo  [AVISO] TotalSegmentator podría necesitar descargar modelos en la primera ejecución.
) else (
    echo  [OK] TotalSegmentator disponible
)

:: ───────────────────────────────────────────────────────
:: 4. Verificar XAMPP
:: ───────────────────────────────────────────────────────
echo.
echo  [4/4] Verificando XAMPP...

set "XAMPP_OK=0"
for %%P in (C D E F) do (
    if exist "%%P:\xampp\xampp-control.exe" (
        set "XAMPP_OK=1"
        set "XAMPP_DIR=%%P:\xampp"
    )
)

if "%XAMPP_OK%"=="1" (
    echo  [OK] XAMPP encontrado en %XAMPP_DIR%
) else (
    echo  [AVISO] XAMPP no encontrado.
    echo          Instale XAMPP desde: https://www.apachefriends.org
)

:: ───────────────────────────────────────────────────────
:: Resumen
:: ───────────────────────────────────────────────────────
echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║           ¡Instalación completada!                   ║
echo  ╠══════════════════════════════════════════════════════╣
echo  ║                                                      ║
echo  ║  Para iniciar la aplicación:                         ║
echo  ║    → Haga doble clic en INICIAR.bat                  ║
echo  ║                                                      ║
echo  ║  Modo curso: IA desactivada por defecto.             ║
echo  ║  Puede reactivarla luego desde configuración          ║
echo  ║  (ver LEEME.txt).                                    ║
echo  ║                                                      ║
echo  ╚══════════════════════════════════════════════════════╝
echo.
pause
