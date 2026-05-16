════════════════════════════════════════════════════════════
                           HeDiCOM — Guía de Instalación
                Visor de Imágenes Médicas para Docencia
════════════════════════════════════════════════════════════


    ¿QUÉ ES ESTO?
    ──────────────
   HeDiCOM es un visor de imágenes médicas (CT,
   Rayos X, RM, etc.) optimizado para docencia
   y revisión clínica de estudios DICOM.


    REQUISITOS DEL SISTEMA
    ──────────────────────
    ✓ Windows 10 o superior
    ✓ 8 GB de RAM mínimo (16 GB recomendado)
    ✓ 5 GB de espacio en disco
    ✓ Conexión a internet (solo para instalación)
    

    PASO 1 — INSTALAR XAMPP
    ───────────────────────
    1. Descargue XAMPP de: https://www.apachefriends.org
    2. Ejecute el instalador
    3. Instale en la ruta por defecto (C:\xampp)
    4. Solo necesita el módulo "Apache"


    PASO 2 — INSTALAR PYTHON
    ────────────────────────
    1. Descargue Python de: https://www.python.org/downloads/
    2. Ejecute el instalador
    3. ¡IMPORTANTE! Marque la casilla:
       ☑ "Add Python to PATH"
    4. Haga clic en "Install Now"


    PASO 3 — COPIAR LA APLICACIÓN
    ─────────────────────────────
    Copie TODA esta carpeta dentro de:
    
        C:\xampp\htdocs\
    
    La ruta final debe verse así:
    
      C:\xampp\htdocs\HeDiCOM\
            ├── INICIAR.bat        ← Archivo para abrir la app
            ├── INSTALAR.bat       ← Instalador (solo 1 vez)
            ├── index.html
            ├── ai-service\
            ├── js\
            ├── css\
            └── ...


    PASO 4 — INSTALAR DEPENDENCIAS (solo la primera vez)
    ─────────────────────────────────────────────────────
    1. Haga doble clic en:  INSTALAR.bat
    2. Espere a que termine (puede tardar 10-20 minutos)
    3. Solo necesita hacer esto UNA VEZ


    PASO 5 — INICIAR LA APLICACIÓN
    ──────────────────────────────
    1. Haga doble clic en:  INICIAR.bat
    2. Se abrirá automáticamente en su navegador
    3. Si aparece advertencia de certificado SSL:
       → Haga clic en "Avanzado"
       → Haga clic en "Continuar al sitio"
    

    USO BÁSICO
    ──────────
    • Arrastre archivos DICOM (.dcm) al visor
    • Use la rueda del ratón para navegar entre cortes
      • Use herramientas de ventana/nivel, zoom y medición
         para navegar y explicar casos durante clase
      • Segmentación IA y Agente IA están ocultos en modo curso
         para una interfaz más limpia


    PARA CERRAR
    ───────────
    Presione cualquier tecla en la ventana negra de INICIAR.bat
    Esto cerrará la sesión de la aplicación.


    REACTIVAR IA Y SEGMENTACIÓN (CUANDO LO NECESITE)
    ─────────────────────────────────────────────────
    1. Abra config\settings.json
    2. Cambie:
       "ai": { "enabled": true }
       "segmentation": { "enabled": true }
    3. (Opcional) En INICIAR.bat cambie:
       set "ENABLE_AI=1"
    4. Guarde y vuelva a abrir la aplicación


    SOLUCIÓN DE PROBLEMAS
    ─────────────────────
    ❌ "Python no encontrado"
       → Reinstale Python marcando "Add Python to PATH"
       → Reinicie el PC después de instalar

    ❌ "Apache no pudo iniciar"
       → Abra XAMPP Control Panel (C:\xampp\xampp-control.exe)
       → Haga clic en "Start" junto a Apache
       → Si el puerto 80/443 está ocupado, cierre Skype u 
         otro programa que lo use

    ❌ "No aparece la IA o Segmentación"
       → Verifique en config\settings.json:
         ai.enabled = true
         segmentation.enabled = true
       → Si usa IA local, active ENABLE_AI=1 en INICIAR.bat

    ❌ "La página no carga"
       → Verifique que Apache esté corriendo (XAMPP → Start)
      → Intente: https://localhost/HeDiCOM/


════════════════════════════════════════════════════════════
