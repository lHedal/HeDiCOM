/**
 * HeDiCOM — Main Application Controller
 * Orchestrates modules and feature flags for course mode.
 */

class App {
    constructor() {
        this.viewer = null;
        this.toolManager = null;
        this.panelManager = null;
        this.pacsConnector = null;
        this.aiAgent = null;
        this.fhirClient = null;
        this.segmentationManager = null;
        this.volumeRenderer = null;
        this.studyManager = null;
        this.isInitialized = false;
        this.appConfig = {
            app: { name: 'HeDiCOM' },
            ai: { enabled: false },
            segmentation: { enabled: false }
        };

        /** Raw File objects of the currently loaded DICOM study (kept in memory for AI) */
        this._currentDicomFiles = null;
    }

    /**
     * Initialize the entire application
     */
    async init() {
        this.appConfig = await this.loadAppConfig();
        console.log(`[App] Starting ${this.appConfig.app?.name || 'HeDiCOM'}...`);

        try {
            // Show splash
            this.showSplash();
            this.applyFeatureVisibility();

            // Initialize modules (order matters: viewer first, then tools, then panels)
            this.viewer = new DicomViewer();
            this.toolManager = new ToolManager(this.viewer);
            this.panelManager = new PanelManager(this.viewer, this.toolManager);
            this.pacsConnector = new PACSConnector(this.viewer);
            this.fhirClient = new FHIRClient(this.viewer);
            if (this.isAIEnabled()) {
                this.aiAgent = new AIAgent(this.viewer);
            }
            if (this.isSegmentationEnabled()) {
                this.segmentationManager = new SegmentationManager(this.viewer);
            }
            this.volumeRenderer = new VolumeRenderer(this.viewer);
            this.studyManager = new StudyManager(this.viewer, this.panelManager);

            await this.viewer.initialize();
            this.toolManager.initialize();
            this.panelManager.initialize();
            this.pacsConnector.initialize();
            this.fhirClient.initialize();
            if (this.aiAgent) this.aiAgent.initialize();
            if (this.segmentationManager) this.segmentationManager.initialize();
            this.volumeRenderer.initialize();
            await this.studyManager.initialize();

            // Wire up UI
            this.setupToolbarButtons();
            this.setupToolButtons();
            this.setupLayoutButtons();
            this.setupPresetDropdown();
            this.setupFileInput();
            this.setupDragAndDrop();
            this.setupKeyboardShortcuts();
            this.setupModals();
            this.setupExport();
            this.setupWindowEvents();
            this.setupStatusBar();
            this.setupCineControls();
            this.setupRightPanelControls();
            this.setupSettings();

            this.isInitialized = true;
            console.log('[App] Initialization complete');
            Helpers.setStatus('Listo — Cargue un archivo DICOM');

            // Hide splash after short delay
            setTimeout(() => this.hideSplash(), 1800);

        } catch (error) {
            console.error('[App] Initialization error:', error);
            this.hideSplash();
            Helpers.showToast('Error al inicializar la aplicación: ' + error.message, 'error');
        }
    }

    // ─── Splash ─────────────────────────────────

    async loadAppConfig() {
        const fallback = {
            app: { name: 'HeDiCOM' },
            ai: { enabled: false },
            segmentation: { enabled: false }
        };

        try {
            const resp = await fetch('config/settings.json', { cache: 'no-store' });
            if (!resp.ok) return fallback;
            const fileConfig = await resp.json();
            return {
                ...fallback,
                ...fileConfig,
                app: { ...fallback.app, ...(fileConfig.app || {}) },
                ai: { ...fallback.ai, ...(fileConfig.ai || {}) },
                segmentation: { ...fallback.segmentation, ...(fileConfig.segmentation || {}) }
            };
        } catch (error) {
            console.warn('[App] Could not load settings.json, using defaults:', error);
            return fallback;
        }
    }

    isAIEnabled() {
        return !!this.appConfig?.ai?.enabled;
    }

    isSegmentationEnabled() {
        return !!this.appConfig?.segmentation?.enabled;
    }

    applyFeatureVisibility() {
        if (!this.isAIEnabled()) {
            document.getElementById('btn-ai-agent')?.remove();
            document.getElementById('ai-panel')?.remove();
        }

        if (!this.isSegmentationEnabled()) {
            const tabBtn = document.querySelector('.panel-tab[data-tab="segmentation-tab"]');
            const tabContent = document.getElementById('segmentation-tab');
            tabBtn?.remove();
            tabContent?.remove();
        }
    }

    showSplash() {
        const splash = document.getElementById('splash-screen');
        if (splash) splash.style.display = 'flex';
    }

    hideSplash() {
        const splash = document.getElementById('splash-screen');
        if (splash) {
            splash.style.opacity = '0';
            setTimeout(() => splash.style.display = 'none', 600);
        }
    }

    // ─── Toolbar Buttons (non-tool actions) ─────

    setupToolbarButtons() {
        // File operations — HTML: id="btn-open-file", id="btn-open-folder", id="btn-export"
        document.getElementById('btn-open-file')?.addEventListener('click', () => {
            document.getElementById('file-input')?.click();
        });

        document.getElementById('btn-open-folder')?.addEventListener('click', () => {
            document.getElementById('folder-input')?.click();
        });

        // Image manipulation — these IDs match HTML
        document.getElementById('btn-invert')?.addEventListener('click', () => this.viewer.invertImage());
        document.getElementById('btn-rotate-left')?.addEventListener('click', () => this.viewer.rotateImage(-90));
        document.getElementById('btn-rotate-right')?.addEventListener('click', () => this.viewer.rotateImage(90));
        document.getElementById('btn-flip-h')?.addEventListener('click', () => this.viewer.flipHorizontal());
        document.getElementById('btn-flip-v')?.addEventListener('click', () => this.viewer.flipVertical());
        document.getElementById('btn-reset')?.addEventListener('click', () => this.viewer.resetImage());

        // Clear annotations — HTML: id="btn-clear-annotations"
        document.getElementById('btn-clear-annotations')?.addEventListener('click', () => {
            this.toolManager.clearAll();
        });

        // Fullscreen — HTML: id="btn-fullscreen"
        document.getElementById('btn-fullscreen')?.addEventListener('click', () => this.toggleFullscreen());

        // PACS — HTML: id="btn-pacs"
        document.getElementById('btn-pacs')?.addEventListener('click', () => {
            this.showModal('pacs-modal');
        });

        // AI Agent — HTML: id="btn-ai-agent"
        if (this.aiAgent) {
            document.getElementById('btn-ai-agent')?.addEventListener('click', () => {
                this.aiAgent.toggle();
            });
        }

        // Settings — HTML: id="btn-settings"
        document.getElementById('btn-settings')?.addEventListener('click', () => {
            this.showModal('settings-modal');
        });

        // 3D Volume — HTML: id="btn-3d-volume"
        document.getElementById('btn-3d-volume')?.addEventListener('click', () => {
            this.volumeRenderer.open();
        });

        // Metadata — HTML: id="btn-metadata"
        document.getElementById('btn-metadata')?.addEventListener('click', () => {
            this.panelManager.showMetadataModal();
        });

        // Export modal — HTML: id="btn-export"
        document.getElementById('btn-export')?.addEventListener('click', () => {
            this.panelManager.showExportModal();
        });
    }

    // ─── Tool Buttons (from data-tool attributes) ─

    setupToolButtons() {
        // HTML uses class="tool-btn" with data-tool="Wwwc" etc. — bind them all generically
        document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
            btn.addEventListener('click', () => {
                const toolName = btn.dataset.tool;
                if (toolName) {
                    this.toolManager.activateTool(toolName);
                }
            });
        });
    }

    // ─── Layout Buttons ─────────────────────────

    setupLayoutButtons() {
        document.querySelectorAll('.layout-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const layout = btn.dataset.layout;  // e.g. "1x1", "2x2"
                if (layout) {
                    // setLayout() takes a single string parameter
                    this.viewer.setLayout(layout);
                    document.querySelectorAll('.layout-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                }
            });
        });
    }

    // ─── Preset Dropdown ────────────────────────

    setupPresetDropdown() {
        // Window/Level preset mapping (preset name → { ww, wc })
        const presetMap = {
            'CT-Abdomen':       { ww: 400, wc: 40 },
            'CT-Pulmon':        { ww: 1500, wc: -600 },
            'CT-Hueso':         { ww: 2500, wc: 500 },
            'CT-Cerebro':       { ww: 80, wc: 40 },
            'CT-Mediastino':    { ww: 350, wc: 50 },
            'CT-Higado':        { ww: 150, wc: 30 },
            'CT-Tejido-Blando': { ww: 375, wc: 40 },
            'RX-Torax':         { ww: 2000, wc: -500 },
            'RX-Hueso':         { ww: 2500, wc: 500 },
            'MR-T1':            { ww: 500, wc: 250 },
            'MR-T2':            { ww: 600, wc: 300 },
            'MR-FLAIR':         { ww: 1400, wc: 700 }
        };

        // HTML: btn-presets toggles id="presets-menu", items are .dropdown-item[data-preset]
        const presetBtn = document.getElementById('btn-presets');
        const dropdown = document.getElementById('presets-menu');

        if (presetBtn && dropdown) {
            presetBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                dropdown.classList.toggle('show');
            });

            document.addEventListener('click', () => {
                dropdown.classList.remove('show');
            });

            dropdown.querySelectorAll('.dropdown-item[data-preset]').forEach(item => {
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const presetName = item.dataset.preset;
                    const preset = presetMap[presetName];
                    if (preset) {
                        this.viewer.applyPreset(preset.ww, preset.wc);
                        // Update WW/WC inputs in the right panel
                        const wwInput = document.getElementById('input-ww');
                        const wcInput = document.getElementById('input-wc');
                        if (wwInput) wwInput.value = preset.ww;
                        if (wcInput) wcInput.value = preset.wc;
                    }
                    dropdown.classList.remove('show');
                });
            });
        }
    }

    // ─── File Input ─────────────────────────────

    setupFileInput() {
        // HTML: id="file-input" and id="folder-input"
        const fileInput = document.getElementById('file-input');
        if (fileInput) {
            fileInput.addEventListener('change', async (e) => {
                if (e.target.files.length > 0) {
                    const files = Array.from(e.target.files);
                    await this._loadAndPersist(files);
                    e.target.value = '';
                }
            });
        }

        const folderInput = document.getElementById('folder-input');
        if (folderInput) {
            folderInput.addEventListener('change', async (e) => {
                if (e.target.files.length > 0) {
                    const files = Array.from(e.target.files);
                    await this._loadAndPersist(files);
                    e.target.value = '';
                }
            });
        }
    }

    /**
     * Load files into viewer AND persist to IndexedDB via StudyManager
     */
    async _loadAndPersist(files) {
        // Load into viewer first (viewer sorts by numeric filename)
        await this.viewer.loadFiles(files);

        // Re-sort raw File objects in the SAME order the viewer uses,
        // so that _currentDicomFiles[N] matches viewer slice N.
        const fileArray = Array.from(files);
        fileArray.sort((a, b) => {
            const numA = parseInt(a.name.replace(/\D/g, '')) || 0;
            const numB = parseInt(b.name.replace(/\D/g, '')) || 0;
            return numA - numB || a.name.localeCompare(b.name);
        });
        this._currentDicomFiles = fileArray;
        console.log(`[App] Stored ${this._currentDicomFiles.length} DICOM files in memory for AI (sorted to match viewer)`);

        // Persist the study for reload survival
        if (this.studyManager) {
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.isLoaded && vp.metadata) {
                await this.studyManager.persistStudy(files, vp.metadata, vp.imageIds);
            }
        }
    }

    // ─── Drag & Drop ────────────────────────────

    setupDragAndDrop() {
        const viewportArea = document.getElementById('viewport-container');
        const dropzone = document.getElementById('drop-zone');

        if (!viewportArea) return;

        viewportArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (dropzone) dropzone.classList.add('active');
        });

        viewportArea.addEventListener('dragleave', (e) => {
            e.preventDefault();
            if (dropzone) dropzone.classList.remove('active');
        });

        viewportArea.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (dropzone) dropzone.classList.remove('active');

            const files = [];
            if (e.dataTransfer.items) {
                for (let i = 0; i < e.dataTransfer.items.length; i++) {
                    const item = e.dataTransfer.items[i];
                    if (item.kind === 'file') {
                        files.push(item.getAsFile());
                    }
                }
            } else {
                for (let i = 0; i < e.dataTransfer.files.length; i++) {
                    files.push(e.dataTransfer.files[i]);
                }
            }

            if (files.length > 0) {
                this._loadAndPersist(files);
            }
        });

        // Also accept drop on the entire document as fallback
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => e.preventDefault());
    }

    // ─── Keyboard Shortcuts ─────────────────────

    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            // Don't interfere with input fields
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
                return;
            }

            const key = e.key.toUpperCase();
            const ctrl = e.ctrlKey || e.metaKey;
            const shift = e.shiftKey;

            // Ctrl shortcuts
            if (ctrl) {
                switch (key) {
                    case 'O':
                        e.preventDefault();
                        document.getElementById('file-input')?.click();
                        return;
                    case 'E':
                        e.preventDefault();
                        this.panelManager.showExportModal();
                        return;
                    case 'M':
                        e.preventDefault();
                        this.panelManager.showMetadataModal();
                        return;
                }

                if (ctrl && shift) {
                    switch (key) {
                        case 'A':
                            e.preventDefault();
                            if (this.aiAgent) {
                                this.aiAgent.toggle();
                            }
                            return;
                    }
                }
                return;
            }

            // Single key shortcuts
            switch (key) {
                case 'W':
                    this.toolManager.activateTool('Wwwc');
                    break;
                case 'P':
                    this.toolManager.activateTool('Pan');
                    break;
                case 'Z':
                    this.toolManager.activateTool('Zoom');
                    break;
                case 'S':
                    this.toolManager.activateTool('StackScroll');
                    break;
                case 'M':
                    this.toolManager.activateTool('Magnify');
                    break;
                case 'D':
                    this.toolManager.activateTool('Length');
                    break;
                case 'A':
                    this.toolManager.activateTool('Angle');
                    break;
                case 'E':
                    this.toolManager.activateTool('EllipticalRoi');
                    break;
                case 'R':
                    this.viewer.resetImage();
                    break;
                case 'F':
                    this.viewer.setZoom('fit');
                    break;
                case 'I':
                    this.viewer.invertImage();
                    break;
                case 'DELETE':
                case 'BACKSPACE':
                    this.toolManager.activateTool('Eraser');
                    break;
                case 'F11':
                    e.preventDefault();
                    this.toggleFullscreen();
                    break;
                case 'ESCAPE':
                    this.closeAllModals();
                    break;
            }
        });
    }

    // ─── Modals ─────────────────────────────────

    setupModals() {
        // Close buttons — HTML uses class="modal-close"
        document.querySelectorAll('.modal-close').forEach(btn => {
            btn.addEventListener('click', () => {
                const modal = btn.closest('.modal-overlay');
                if (modal) this.hideModal(modal.id);
            });
        });

        // Click outside to close
        document.querySelectorAll('.modal-overlay').forEach(overlay => {
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) {
                    this.hideModal(overlay.id);
                }
            });
        });

        // Cancel buttons in modals that have data-modal attribute
        document.querySelectorAll('.btn-secondary[data-modal]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.hideModal(btn.dataset.modal);
            });
        });
    }

    showModal(id) {
        const modal = document.getElementById(id);
        if (modal) {
            modal.style.display = 'flex';
            setTimeout(() => modal.classList.add('active'), 10);
        }
    }

    hideModal(id) {
        const modal = document.getElementById(id);
        if (modal) {
            modal.classList.remove('active');
            setTimeout(() => modal.style.display = 'none', 300);
        }
    }

    closeAllModals() {
        document.querySelectorAll('.modal-overlay').forEach(m => {
            this.hideModal(m.id);
        });

        // Also close AI panel
        if (this.aiAgent && this.aiAgent.isOpen) {
            this.aiAgent.toggle();
        }
    }

    // ─── Export ──────────────────────────────────

    setupExport() {
        // HTML: id="btn-do-export" (export image in export modal)
        document.getElementById('btn-do-export')?.addEventListener('click', () => {
            const format = document.getElementById('export-format')?.value || 'png';
            const quality = (parseInt(document.getElementById('export-quality')?.value) || 95) / 100;
            const includeAnnotations = document.getElementById('export-include-annotations')?.checked ?? true;
            this.viewer.exportImage(format, quality, includeAnnotations);
            this.hideModal('export-modal');
        });

        // HTML: id="metadata-export-btn" (in metadata modal)
        document.getElementById('metadata-export-btn')?.addEventListener('click', () => {
            this.panelManager.exportMetadata();
        });

        // Export quality slider display
        const qualitySlider = document.getElementById('export-quality');
        const qualityValue = document.getElementById('export-quality-value');
        if (qualitySlider && qualityValue) {
            qualitySlider.addEventListener('input', () => {
                qualityValue.textContent = qualitySlider.value + '%';
            });
        }

        // Show/hide JPEG quality based on format selection
        const formatSelect = document.getElementById('export-format');
        const qualityGroup = document.getElementById('export-quality-group');
        if (formatSelect && qualityGroup) {
            formatSelect.addEventListener('change', () => {
                qualityGroup.style.display = formatSelect.value === 'jpeg' ? '' : 'none';
            });
        }
    }

    // ─── Cine Controls ──────────────────────────

    setupCineControls() {
        // HTML: cine-first, cine-prev, cine-play, cine-next, cine-last, cine-slider, cine-fps
        document.getElementById('cine-play')?.addEventListener('click', () => this.viewer.cinePlay());
        document.getElementById('cine-first')?.addEventListener('click', () => this.viewer.cineFirst());
        document.getElementById('cine-last')?.addEventListener('click', () => this.viewer.cineLast());

        // Previous/Next frame navigation
        document.getElementById('cine-prev')?.addEventListener('click', () => {
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.isLoaded) {
                this.viewer.scrollStack(this.viewer.activeViewportIndex, -1);
            }
        });

        document.getElementById('cine-next')?.addEventListener('click', () => {
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.isLoaded) {
                this.viewer.scrollStack(this.viewer.activeViewportIndex, 1);
            }
        });

        // Cine slider — jump to specific frame
        const cineSlider = document.getElementById('cine-slider');
        if (cineSlider) {
            cineSlider.addEventListener('input', () => {
                const vp = this.viewer.getActiveViewport();
                if (vp && vp.isLoaded && vp.imageIds.length > 1) {
                    const targetIndex = parseInt(cineSlider.value);
                    if (targetIndex !== vp.currentImageIndex) {
                        vp.currentImageIndex = targetIndex;
                        cornerstone.loadImage(vp.imageIds[targetIndex]).then(image => {
                            cornerstone.displayImage(vp.element, image);
                            const pos = document.getElementById('cine-position');
                            if (pos) pos.textContent = `${targetIndex + 1}/${vp.imageIds.length}`;
                        });
                    }
                }
            });
        }

        // FPS input
        const fpsInput = document.getElementById('cine-fps');
        if (fpsInput) {
            fpsInput.addEventListener('change', (e) => {
                // FPS is read directly from the input each time cinePlay() is called
                // so no extra action needed here
            });
        }
    }

    // ─── Right Panel Controls ───────────────────

    setupRightPanelControls() {
        // WW/WC controls — HTML has input-ww, input-wc (number inputs) + btn-apply-wl button
        const wwInput = document.getElementById('input-ww');
        const wcInput = document.getElementById('input-wc');
        const applyBtn = document.getElementById('btn-apply-wl');

        if (applyBtn && wwInput && wcInput) {
            applyBtn.addEventListener('click', () => {
                const ww = parseInt(wwInput.value) || 400;
                const wc = parseInt(wcInput.value) || 40;
                this.viewer.setWindowLevel(ww, wc);
            });
        }

        // Also apply on Enter key in WW/WC inputs
        [wwInput, wcInput].forEach(input => {
            if (input) {
                input.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter') {
                        const ww = parseInt(wwInput.value) || 400;
                        const wc = parseInt(wcInput.value) || 40;
                        this.viewer.setWindowLevel(ww, wc);
                    }
                });
            }
        });

        // Zoom slider — HTML: id="zoom-slider", id="zoom-value"
        const zoomSlider = document.getElementById('zoom-slider');
        const zoomValue = document.getElementById('zoom-value');
        if (zoomSlider) {
            zoomSlider.addEventListener('input', () => {
                const zoom = parseInt(zoomSlider.value);
                this.viewer.setZoom(zoom);
                if (zoomValue) zoomValue.textContent = zoom + '%';
            });
        }

        // Zoom preset buttons (data-zoom attribute)
        document.querySelectorAll('[data-zoom]').forEach(btn => {
            btn.addEventListener('click', () => {
                const val = btn.dataset.zoom;
                if (val === 'fit') {
                    this.viewer.setZoom('fit');
                } else {
                    const zoom = parseInt(val);
                    if (!isNaN(zoom)) {
                        this.viewer.setZoom(zoom);
                        if (zoomSlider) zoomSlider.value = zoom;
                        if (zoomValue) zoomValue.textContent = zoom + '%';
                    }
                }
            });
        });

        // Colormap — HTML: id="colormap-select"
        const colormapSelect = document.getElementById('colormap-select');
        if (colormapSelect) {
            colormapSelect.addEventListener('change', () => {
                this.viewer.applyColorMap(colormapSelect.value);
            });
        }

        // Measurement actions — HTML: id="btn-clear-measurements", id="btn-export-measurements"
        document.getElementById('btn-clear-measurements')?.addEventListener('click', () => {
            this.toolManager.clearAll();
        });

        document.getElementById('btn-export-measurements')?.addEventListener('click', () => {
            this.toolManager.exportMeasurements();
        });
    }

    // ─── Settings ───────────────────────────────

    setupSettings() {
        // HTML: id="btn-save-settings"
        document.getElementById('btn-save-settings')?.addEventListener('click', () => {
            this.saveSettings();
        });
    }

    saveSettings() {
        const settings = {
            interpolation: document.getElementById('setting-interpolation')?.checked ?? true,
            overlay: document.getElementById('setting-overlay')?.checked ?? true,
            orientation: document.getElementById('setting-orientation')?.checked ?? false,
            workers: parseInt(document.getElementById('setting-workers')?.value) || 4,
            cineFps: parseInt(document.getElementById('setting-cine-fps')?.value) || 15,
            exportFormat: document.getElementById('setting-export-format')?.value || 'png',
            exportAnnotations: document.getElementById('setting-export-annotations')?.checked ?? true
        };

        localStorage.setItem('dicom_viewer_settings', JSON.stringify(settings));
        Helpers.showToast('Configuración guardada', 'success');
        this.hideModal('settings-modal');
    }

    // ─── Window Events ──────────────────────────

    setupWindowEvents() {
        window.addEventListener('resize', Helpers.debounce(() => {
            if (this.viewer) this.viewer.resize();
        }, 200));

        // Prevent context menu on viewports
        document.getElementById('viewport-container')?.addEventListener('contextmenu', (e) => {
            e.preventDefault();
        });
    }

    // ─── Status Bar ─────────────────────────────

    setupStatusBar() {
        Helpers.updateStatusItem('status-memory', this.getMemoryUsage());

        setInterval(() => {
            Helpers.updateStatusItem('status-memory', this.getMemoryUsage());
        }, 5000);
    }

    getMemoryUsage() {
        if (performance.memory) {
            const mb = (performance.memory.usedJSHeapSize / 1048576).toFixed(0);
            return `${mb} MB`;
        }
        return 'N/A';
    }

    // ─── Fullscreen ─────────────────────────────

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => {});
        } else {
            document.exitFullscreen().catch(() => {});
        }
    }
}

// ─── Bootstrap ──────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    window.app = new App();
    window.app.init();
});
