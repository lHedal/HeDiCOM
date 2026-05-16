@echo off
chcp 65001 >nul 2>&1
title HeDiCOM — Iniciador
color 0B

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║          HeDiCOM — Visor de Imágenes Médicas         ║
echo  ║                 Iniciador Automático                 ║
echo  ╚══════════════════════════════════════════════════════╝
echo.

:: Modo curso por defecto: IA desactivada
:: Cambie a 1 para volver a iniciar el servidor IA automáticamente.
set "ENABLE_AI=0"

:: ───────────────────────────────────────────────────────
:: 1. Detectar dónde estamos
:: ───────────────────────────────────────────────────────
set "APP_DIR=%~dp0"
set "APP_DIR=%APP_DIR:~0,-1%"

:: Intentar localizar XAMPP automáticamente
set "XAMPP_DIR="
if exist "C:\xampp\xampp-control.exe"    set "XAMPP_DIR=C:\xampp"
if exist "D:\xampp\xampp-control.exe"    set "XAMPP_DIR=D:\xampp"
if exist "%APP_DIR%\..\..\..\xampp-control.exe" (
    pushd "%APP_DIR%\..\..\..\"
    set "XAMPP_DIR=%CD%"
    popd
)
:: Si el APP_DIR contiene 'htdocs', extraemos la raíz de XAMPP
for %%A in ("%APP_DIR%") do (
    set "_check=%%~dpA"
)
if exist "%_check%\..\xampp-control.exe" (
    pushd "%_check%\.."
    set "XAMPP_DIR=%CD%"
    popd
)

if not defined XAMPP_DIR (
    echo  [!] No se encontró XAMPP automáticamente.
    echo      Buscando en ubicaciones comunes...
    for %%P in (C D E F) do (
        if exist "%%P:\xampp\xampp-control.exe" (
            set "XAMPP_DIR=%%P:\xampp"
            goto :found_xampp
        )
    )
    echo.
    echo  [ERROR] No se encontró XAMPP en este equipo.
    echo          Instale XAMPP desde: https://www.apachefriends.org
    echo.
    pause
    exit /b 1
)
:found_xampp
echo  [OK] XAMPP encontrado en: %XAMPP_DIR%

:: ───────────────────────────────────────────────────────
:: 2. Verificar que la app está en htdocs
:: ───────────────────────────────────────────────────────
echo %APP_DIR% | findstr /i "htdocs" >nul
if errorlevel 1 (
    echo.
    echo  [AVISO] Esta carpeta no parece estar dentro de htdocs.
    echo          La aplicación debe estar en: %XAMPP_DIR%\htdocs\
    echo          Copie toda la carpeta allí e intente de nuevo.
    echo.
    pause
    exit /b 1
)
echo  [OK] Carpeta de aplicación: %APP_DIR%

:: Calcular la ruta relativa para la URL
set "HTDOCS=%XAMPP_DIR%\htdocs\"
call set "URL_PATH=%%APP_DIR:%HTDOCS%=%%"
set "URL_PATH=%URL_PATH:\=/%

:: ───────────────────────────────────────────────────────
:: 3. Iniciar Apache (si no está corriendo)
:: ───────────────────────────────────────────────────────
echo.
echo  [2/5] Verificando Apache...

tasklist /FI "IMAGENAME eq httpd.exe" 2>nul | findstr /i "httpd.exe" >nul
if errorlevel 1 (
    echo         Iniciando Apache...
    start "" "%XAMPP_DIR%\apache\bin\httpd.exe"
    timeout /t 3 /nobreak >nul
    tasklist /FI "IMAGENAME eq httpd.exe" 2>nul | findstr /i "httpd.exe" >nul
    if errorlevel 1 (
        echo  [AVISO] Apache no pudo iniciar. Intente iniciar XAMPP manualmente.
        echo          Abra %XAMPP_DIR%\xampp-control.exe y presione Start en Apache.
    ) else (
        echo  [OK] Apache iniciado correctamente
    )
) else (
    echo  [OK] Apache ya está en ejecución
)

:: ───────────────────────────────────────────────────────
:: 4. Verificar Python y entorno virtual
:: ───────────────────────────────────────────────────────
echo.
echo  [3/5] Verificando entorno de IA...

if "%ENABLE_AI%"=="0" (
    echo  [INFO] Modo curso activo: IA desactivada por configuración.
    echo         Para reactivar IA, edite INICIAR.bat y cambie ENABLE_AI a 1.
    goto :skip_ai
)

set "VENV_PYTHON=%APP_DIR%\.venv\Scripts\python.exe"
set "HAS_PYTHON=0"
set "HAS_AI=0"

:: Primero buscar el venv local
if exist "%VENV_PYTHON%" (
    set "HAS_PYTHON=1"
    echo  [OK] Python (entorno virtual) encontrado
) else (
    :: Buscar Python en PATH
    where python >nul 2>&1
    if not errorlevel 1 (
        set "HAS_PYTHON=2"
        echo  [OK] Python del sistema encontrado
    ) else (
        echo  [AVISO] Python no encontrado — el servidor IA no estará disponible.
        echo          La aplicación funcionará sin segmentación automática.
        echo          Para instalar: https://www.python.org/downloads/
        goto :skip_ai
    )
)

:: ───────────────────────────────────────────────────────
:: 5. Instalar dependencias si no existen
:: ───────────────────────────────────────────────────────
if "%HAS_PYTHON%"=="1" (
    set "PY=%VENV_PYTHON%"
) else (
    set "PY=python"
)

:: Verificar si las dependencias principales están instaladas
"%PY%" -c "import fastapi, uvicorn, torch, SimpleITK" >nul 2>&1
if errorlevel 1 (
    echo.
    echo  [AVISO] Faltan dependencias de Python.
    echo          ¿Desea instalarlas ahora? (puede tardar varios minutos)
    echo.
    choice /C SN /M "  Instalar dependencias (S=Si, N=No)"
    if errorlevel 2 goto :skip_ai

    echo.
    echo  Instalando dependencias... (esto puede tardar 5-15 minutos)
    echo.

    if "%HAS_PYTHON%"=="2" (
        :: Crear entorno virtual si no existe
        if not exist "%APP_DIR%\.venv" (
            echo  Creando entorno virtual...
            python -m venv "%APP_DIR%\.venv"
            set "PY=%VENV_PYTHON%"
        )
    )

    "%PY%" -m pip install --upgrade pip >nul 2>&1
    "%PY%" -m pip install -r "%APP_DIR%\ai-service\requirements.txt"
    
    if errorlevel 1 (
        echo.
        echo  [AVISO] Hubo errores al instalar dependencias.
        echo          El servidor IA podría no funcionar correctamente.
    ) else (
        echo  [OK] Dependencias instaladas correctamente
    )
)

:: ───────────────────────────────────────────────────────
:: 6. Iniciar servidor IA (si no está corriendo)
:: ───────────────────────────────────────────────────────
echo.
echo  [4/5] Iniciando servidor de IA...

:: Verificar si el puerto 8000 ya está en uso
netstat -an | findstr ":8000.*LISTENING" >nul
if not errorlevel 1 (
    echo  [OK] Servidor IA ya está en ejecución (puerto 8000)
    goto :skip_ai
)

:: Iniciar el servidor en una ventana minimizada
start "HeDiCOM IA Server" /min "%PY%" -m uvicorn server:app --host 0.0.0.0 --port 8000 --timeout-keep-alive 600 --app-dir "%APP_DIR%\ai-service"

:: Esperar a que el servidor esté listo
echo         Esperando a que el servidor inicie...
set "AI_READY=0"
for /L %%i in (1,1,15) do (
    timeout /t 2 /nobreak >nul
    netstat -an | findstr ":8000.*LISTENING" >nul
    if not errorlevel 1 (
        set "AI_READY=1"
        goto :ai_check_done
    )
)
:ai_check_done
if "%AI_READY%"=="1" (
    echo  [OK] Servidor IA iniciado en puerto 8000
    set "HAS_AI=1"
) else (
    echo  [AVISO] El servidor IA tardó en iniciar.
    echo          Es posible que necesite más tiempo para cargar los modelos.
)

:skip_ai

:: ───────────────────────────────────────────────────────
:: 7. Abrir navegador
:: ───────────────────────────────────────────────────────
echo.
echo  [5/5] Abriendo aplicación en el navegador...
echo.

set "APP_URL=https://localhost/%URL_PATH%/"

:: Intentar abrir con el navegador predeterminado
start "" "%APP_URL%"

:: ───────────────────────────────────────────────────────
:: 8. Mostrar resumen
:: ───────────────────────────────────────────────────────
echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║              ¡Aplicación iniciada!                   ║
echo  ╠══════════════════════════════════════════════════════╣
echo  ║                                                      ║
echo  ║  Visor DICOM: %APP_URL%
if "%ENABLE_AI%"=="1" (
echo  ║  Servidor IA: http://localhost:8000                  ║
) else (
echo  ║  Servidor IA: desactivado (modo curso)               ║
)
echo  ║                                                      ║
echo  ║  NOTA: Si el navegador muestra advertencia de        ║
echo  ║  certificado SSL, haga clic en "Avanzado" y          ║
echo  ║  luego en "Continuar al sitio".                      ║
echo  ║                                                      ║
echo  ╠══════════════════════════════════════════════════════╣
echo  ║  NO CIERRE ESTA VENTANA mientras use la aplicación   ║
echo  ╚══════════════════════════════════════════════════════╝
echo.
echo  Presione cualquier tecla para DETENER todo y salir...
echo.
pause >nul

:: ───────────────────────────────────────────────────────
:: 9. Limpieza al cerrar
:: ───────────────────────────────────────────────────────
echo.
echo  Deteniendo servicios...

:: Detener servidor IA
taskkill /FI "WINDOWTITLE eq HeDiCOM IA Server*" /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq DICOM IA Server*" /F >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8000.*LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)

if "%ENABLE_AI%"=="1" (
    echo  [OK] Servidor IA detenido
) else (
    echo  [OK] Cierre de sesión completado
)
echo.
echo  NOTA: Apache sigue activo. Si desea detenerlo,
echo        use el Panel de Control de XAMPP.
echo.
timeout /t 3 >nul
