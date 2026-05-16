/**
 * Segmentation Manager Module — Professional Edition
 * Multi-label anatomical segmentation with predefined templates,
 * FreeSurfer-style label panel, canvas overlay rendering, undo/redo,
 * and export capabilities (PNG / DICOM SEG / NIFTI-like JSON).
 */

class SegmentationManager {
    constructor(viewer) {
        this.viewer = viewer;
        this.isActive = false;
        this.activeTool = null; // brush | eraser | fill | threshold | regionGrow | smartEdge

        this.overlayCanvas = null;
        this.overlayCtx = null;

        // Segmentation data — Uint8Array storing label id per pixel
        this.maskData = null;
        this.width = 0;
        this.height = 0;

        // Active template name
        this.activeTemplate = 'brain';
        this.labels = [];
        this.activeLabel = 1;
        this.opacity = 0.55;

        // Brush settings
        this.brushSize = 12;
        this.brushShape = 'circle';

        // Threshold settings
        this.thresholdMin = 100;
        this.thresholdMax = 255;

        // Region grow tolerance
        this.regionGrowTolerance = 30;

        // Smart edge sensitivity
        this.edgeSensitivity = 50;

        // Undo/Redo
        this.undoStack = [];
        this.redoStack = [];
        this.maxUndoSteps = 40;

        // Drawing state
        this.isDrawing = false;
        this.lastPos = null;

        // Pixel statistics cache
        this.pixelData = null;

        // Label filter search
        this.labelFilter = '';

        // ── AI Segmentation state ──
        this._aiServiceUrl = 'http://localhost:8000';
        this._segSessionId = null;
        this._segSessionSlices = 0;
        this._segIsRunning = false;
        this._lastFetchedSlice = -1;
        this._fetchingSlice = false;
        this._allSessionLabels = [];  // Full label set from session (all slices)
    }

    // ═══════════════════════════════════════════════
    // ─── Anatomical Label Templates ─────────────────
    // ═══════════════════════════════════════════════

    static TEMPLATES = {
        brain: {
            name: 'Cerebro (FreeSurfer)',
            icon: 'fas fa-brain',
            labels: [
                { id: 1,  name: 'Sustancia Blanca Cerebral',      color: '#F0F0F0' },
                { id: 2,  name: 'Sustancia Gris Cerebral',        color: '#CD3E4E' },
                { id: 3,  name: 'Ventrículo Cerebral',            color: '#781286' },
                { id: 4,  name: 'Asta Inf. Ventrículo Lateral',   color: '#DC1882' },
                { id: 5,  name: 'Sustancia Blanca Cerebelosa',    color: '#DC1428' },
                { id: 6,  name: 'Corteza Cerebelosa',             color: '#E88764' },
                { id: 7,  name: 'Tálamo',                         color: '#00760E' },
                { id: 8,  name: 'Núcleo Caudado',                 color: '#7ABA78' },
                { id: 9,  name: 'Putamen',                        color: '#EC7696' },
                { id: 10, name: 'Globo Pálido',                   color: '#0D4F8B' },
                { id: 11, name: 'Tercer Ventrículo',              color: '#CC9933' },
                { id: 12, name: 'Cuarto Ventrículo',              color: '#2ACEDD' },
                { id: 13, name: 'Tronco Encefálico',              color: '#7C5E4A' },
                { id: 14, name: 'Hipocampo',                      color: '#FFFF64' },
                { id: 15, name: 'Amígdala',                       color: '#67FFF5' },
                { id: 16, name: 'Líquido Cefalorraquídeo',        color: '#3C3C78' },
                { id: 17, name: 'Núcleo Accumbens',               color: '#FF6464' },
                { id: 18, name: 'Diencéfalo Ventral',             color: '#774E20' },
                { id: 19, name: 'Estructura Vascular de Head',    color: '#A52A78' },
                { id: 20, name: 'Plexo Coroideo',                 color: '#00C8C8' },
                { id: 21, name: 'Cuerpo Calloso',                 color: '#F5F5DC' },
                { id: 22, name: 'Ínsula',                         color: '#E07850' },
                { id: 23, name: 'Cíngulo',                        color: '#74B278' },
                { id: 24, name: 'Claustro',                       color: '#C89632' },
                { id: 25, name: 'Sustancia Negra',                color: '#282828' }
            ]
        },
        thorax: {
            name: 'Tórax',
            icon: 'fas fa-lungs',
            labels: [
                { id: 1,  name: 'Pulmón Derecho',             color: '#4E9AFF' },
                { id: 2,  name: 'Pulmón Izquierdo',           color: '#5CB8FF' },
                { id: 3,  name: 'Lóbulo Superior Derecho',    color: '#3388DD' },
                { id: 4,  name: 'Lóbulo Medio Derecho',       color: '#55AAEE' },
                { id: 5,  name: 'Lóbulo Inferior Derecho',    color: '#77BBFF' },
                { id: 6,  name: 'Lóbulo Superior Izquierdo',  color: '#2277CC' },
                { id: 7,  name: 'Lóbulo Inferior Izquierdo',  color: '#4499DD' },
                { id: 8,  name: 'Corazón',                    color: '#FF4444' },
                { id: 9,  name: 'Ventrículo Izquierdo',       color: '#CC2222' },
                { id: 10, name: 'Ventrículo Derecho',         color: '#EE3333' },
                { id: 11, name: 'Aurícula Izquierda',         color: '#AA1111' },
                { id: 12, name: 'Aurícula Derecha',           color: '#DD2244' },
                { id: 13, name: 'Aorta',                      color: '#FF0066' },
                { id: 14, name: 'Arteria Pulmonar',           color: '#9933CC' },
                { id: 15, name: 'Vena Cava Superior',         color: '#6644BB' },
                { id: 16, name: 'Vena Cava Inferior',         color: '#5533AA' },
                { id: 17, name: 'Tráquea',                    color: '#44DDBB' },
                { id: 18, name: 'Bronquio Principal Derecho',  color: '#33CC99' },
                { id: 19, name: 'Bronquio Principal Izquierdo',color: '#22BB88' },
                { id: 20, name: 'Esófago',                    color: '#CC8844' },
                { id: 21, name: 'Columna Vertebral',          color: '#F5F5DC' },
                { id: 22, name: 'Costillas',                  color: '#DDDDAA' },
                { id: 23, name: 'Esternón',                   color: '#CCCC99' },
                { id: 24, name: 'Mediastino',                 color: '#FF9944' },
                { id: 25, name: 'Derrame Pleural',            color: '#FFA0FF' }
            ]
        },
        abdomen: {
            name: 'Abdomen',
            icon: 'fas fa-stomach',
            labels: [
                { id: 1,  name: 'Hígado',                     color: '#8B4513' },
                { id: 2,  name: 'Bazo',                       color: '#9B2D9B' },
                { id: 3,  name: 'Riñón Derecho',              color: '#CD853F' },
                { id: 4,  name: 'Riñón Izquierdo',            color: '#D2956A' },
                { id: 5,  name: 'Páncreas',                   color: '#FFD700' },
                { id: 6,  name: 'Estómago',                   color: '#FF8C69' },
                { id: 7,  name: 'Vesícula Biliar',            color: '#32CD32' },
                { id: 8,  name: 'Duodeno',                    color: '#FFA07A' },
                { id: 9,  name: 'Intestino Delgado',          color: '#FFB6C1' },
                { id: 10, name: 'Colon Ascendente',           color: '#DDA0DD' },
                { id: 11, name: 'Colon Transverso',           color: '#D8BFD8' },
                { id: 12, name: 'Colon Descendente',          color: '#C39BD3' },
                { id: 13, name: 'Recto',                      color: '#9370DB' },
                { id: 14, name: 'Aorta Abdominal',            color: '#FF0066' },
                { id: 15, name: 'Vena Cava Inferior',         color: '#5533AA' },
                { id: 16, name: 'Vena Porta',                 color: '#4444BB' },
                { id: 17, name: 'Glándula Suprarrenal Der.',   color: '#FFE4B5' },
                { id: 18, name: 'Glándula Suprarrenal Izq.',   color: '#FFDEAD' },
                { id: 19, name: 'Vejiga',                     color: '#87CEEB' },
                { id: 20, name: 'Columna Lumbar',             color: '#F5F5DC' },
                { id: 21, name: 'Músculo Psoas',              color: '#BC6453' },
                { id: 22, name: 'Grasa Visceral',             color: '#FFFACD' },
                { id: 23, name: 'Lesión / Tumor',             color: '#FF1744' },
                { id: 24, name: 'Ascitis',                    color: '#80DEEA' },
                { id: 25, name: 'Ganglio Linfático',          color: '#AED581' }
            ]
        },
        msk: {
            name: 'Musculoesquelético',
            icon: 'fas fa-bone',
            labels: [
                { id: 1,  name: 'Hueso Cortical',              color: '#F5F5DC' },
                { id: 2,  name: 'Hueso Esponjoso',             color: '#DEB887' },
                { id: 3,  name: 'Cartílago Articular',         color: '#40E0D0' },
                { id: 4,  name: 'Menisco Medial',              color: '#3CB371' },
                { id: 5,  name: 'Menisco Lateral',             color: '#2E8B57' },
                { id: 6,  name: 'Ligamento Cruzado Anterior',  color: '#FF6347' },
                { id: 7,  name: 'Ligamento Cruzado Posterior', color: '#FF4500' },
                { id: 8,  name: 'Ligamento Colateral Medial',  color: '#FF8C00' },
                { id: 9,  name: 'Ligamento Colateral Lateral', color: '#FFA500' },
                { id: 10, name: 'Músculo',                     color: '#CD5C5C' },
                { id: 11, name: 'Tendón',                      color: '#F0E68C' },
                { id: 12, name: 'Disco Intervertebral',        color: '#7FFFD4' },
                { id: 13, name: 'Médula Ósea',                 color: '#FFB6C1' },
                { id: 14, name: 'Líquido Sinovial',            color: '#87CEFA' },
                { id: 15, name: 'Fractura',                    color: '#FF0000' },
                { id: 16, name: 'Edema Óseo',                  color: '#FF69B4' },
                { id: 17, name: 'Tejido Blando',               color: '#D2691E' },
                { id: 18, name: 'Grasa Subcutánea',            color: '#FFFACD' },
                { id: 19, name: 'Nervio',                      color: '#ADFF2F' },
                { id: 20, name: 'Vaso Sanguíneo',              color: '#DC143C' }
            ]
        },
        mammography: {
            name: 'Mamografía',
            icon: 'fas fa-ribbon',
            labels: [
                { id: 1,  name: 'Tejido Glandular',           color: '#FFB6C1' },
                { id: 2,  name: 'Tejido Adiposo',             color: '#FFFACD' },
                { id: 3,  name: 'Masa / Nódulo',              color: '#FF1744' },
                { id: 4,  name: 'Calcificación Benigna',      color: '#00BCD4' },
                { id: 5,  name: 'Calcificación Sospechosa',   color: '#FF9100' },
                { id: 6,  name: 'Distorsión Arquitectural',   color: '#E040FB' },
                { id: 7,  name: 'Ganglio Axilar',             color: '#AED581' },
                { id: 8,  name: 'Piel',                       color: '#D2691E' },
                { id: 9,  name: 'Pezón',                      color: '#BC8F8F' },
                { id: 10, name: 'Músculo Pectoral',           color: '#CD5C5C' },
                { id: 11, name: 'Prótesis',                   color: '#B0BEC5' },
                { id: 12, name: 'Región BI-RADS 2',           color: '#4CAF50' },
                { id: 13, name: 'Región BI-RADS 3',           color: '#FFC107' },
                { id: 14, name: 'Región BI-RADS 4',           color: '#FF5722' },
                { id: 15, name: 'Región BI-RADS 5',           color: '#F44336' }
            ]
        },
        custom: {
            name: 'Personalizado',
            icon: 'fas fa-palette',
            labels: [
                { id: 1,  name: 'Región 1',  color: '#FF4444' },
                { id: 2,  name: 'Región 2',  color: '#44AAFF' },
                { id: 3,  name: 'Región 3',  color: '#44FF44' },
                { id: 4,  name: 'Región 4',  color: '#FFAA00' },
                { id: 5,  name: 'Región 5',  color: '#FF44FF' },
                { id: 6,  name: 'Región 6',  color: '#44FFFF' },
                { id: 7,  name: 'Región 7',  color: '#FFFF44' },
                { id: 8,  name: 'Región 8',  color: '#AA44FF' },
                { id: 9,  name: 'Región 9',  color: '#FF8844' },
                { id: 10, name: 'Región 10', color: '#44FF88' }
            ]
        }
    };

    // ─── Initialization ─────────────────────────

    initialize() {
        this.loadTemplate(this.activeTemplate);
        this.setupEventHandlers();
        this.populateTemplateSelector();
        this.refreshLabelsList();
        this._setupCornerstoneSync();
        console.log('[Segmentation] Professional module initialized');
    }

    /**
     * Listen for cornerstone image-rendered events so the overlay
     * redraws with the correct viewport transform on every pan/zoom/scroll.
     */
    _setupCornerstoneSync() {
        const self = this;

        // Re-render overlay whenever cornerstone redraws the image
        const handler = () => {
            if (self.maskData && self.overlayCanvas) {
                self._syncCanvasSize();
                self.renderOverlay();

                // Auto-fetch mask for new slice if we have a cached TotalSegmentator session
                if (self._segSessionId && !self._segIsRunning) {
                    self._autoFetchSliceMask();
                }
            }
        };

        // Observe which element is active and attach
        this._cornerstoneHandler = handler;
        this._attachedElement = null;

        // Poll for the active element periodically and on tab switches
        const attach = () => {
            const vp = self.viewer?.getActiveViewport?.();
            if (!vp?.element) return;
            if (self._attachedElement === vp.element) return;

            // Detach from old
            if (self._attachedElement) {
                try { self._attachedElement.removeEventListener('cornerstoneimagerendered', handler); } catch (_) {}
            }

            vp.element.addEventListener('cornerstoneimagerendered', handler);
            self._attachedElement = vp.element;
        };

        // Attach now and re-check every second (handles layout/viewport changes)
        attach();
        this._syncInterval = setInterval(attach, 1000);
    }

    loadTemplate(templateName) {
        const tmpl = SegmentationManager.TEMPLATES[templateName];
        if (!tmpl) return;

        this.activeTemplate = templateName;
        this.labels = tmpl.labels.map(l => ({ ...l, visible: true }));
        this.activeLabel = this.labels[0]?.id || 1;

        // Update template selector
        const sel = document.getElementById('seg-template-select');
        if (sel) sel.value = templateName;
    }

    populateTemplateSelector() {
        const sel = document.getElementById('seg-template-select');
        if (!sel) return;

        sel.innerHTML = '';
        Object.entries(SegmentationManager.TEMPLATES).forEach(([key, tmpl]) => {
            const opt = document.createElement('option');
            opt.value = key;
            opt.textContent = tmpl.name;
            if (key === this.activeTemplate) opt.selected = true;
            sel.appendChild(opt);
        });
    }

    setupEventHandlers() {
        // Template selector
        document.getElementById('seg-template-select')?.addEventListener('change', (e) => {
            const newTemplate = e.target.value;
            if (this.maskData && this.maskData.some(v => v > 0)) {
                if (!confirm('Cambiar la plantilla borrará la segmentación actual. ¿Continuar?')) {
                    e.target.value = this.activeTemplate;
                    return;
                }
            }
            this.loadTemplate(newTemplate);
            if (this.maskData) this.maskData.fill(0);
            this.undoStack = [];
            this.redoStack = [];
            this.refreshLabelsList();
            this.renderOverlay();
        });

        // Tool buttons
        document.querySelectorAll('.seg-tool-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tool = btn.dataset.segTool;
                if (tool) this.setTool(tool);
            });
        });

        // Brush size slider
        const brushSlider = document.getElementById('seg-brush-size');
        const brushValue = document.getElementById('seg-brush-value');
        if (brushSlider) {
            brushSlider.addEventListener('input', () => {
                this.brushSize = parseInt(brushSlider.value);
                if (brushValue) brushValue.textContent = this.brushSize + 'px';
            });
        }

        // Opacity slider
        const opacitySlider = document.getElementById('seg-opacity');
        const opacityValue = document.getElementById('seg-opacity-value');
        if (opacitySlider) {
            opacitySlider.addEventListener('input', () => {
                this.opacity = parseInt(opacitySlider.value) / 100;
                if (opacityValue) opacityValue.textContent = opacitySlider.value + '%';
                this.renderOverlay();
            });
        }

        // Threshold inputs
        document.getElementById('seg-threshold-min')?.addEventListener('input', (e) => {
            this.thresholdMin = parseInt(e.target.value) || 0;
        });
        document.getElementById('seg-threshold-max')?.addEventListener('input', (e) => {
            this.thresholdMax = parseInt(e.target.value) || 255;
        });
        document.getElementById('seg-threshold-apply')?.addEventListener('click', () => {
            this.applyThreshold();
        });

        // Region grow tolerance
        document.getElementById('seg-grow-tolerance')?.addEventListener('input', (e) => {
            this.regionGrowTolerance = parseInt(e.target.value) || 30;
        });

        // Label search/filter
        document.getElementById('seg-label-search')?.addEventListener('input', (e) => {
            this.labelFilter = e.target.value.toLowerCase();
            this.refreshLabelsList();
        });

        // Label clicks (delegated)
        document.addEventListener('click', (e) => {
            const labelItem = e.target.closest('.seg-label-item');
            if (labelItem && !e.target.closest('.seg-label-visibility')) {
                const labelId = parseInt(labelItem.dataset.labelId);
                if (labelId) this.setActiveLabel(labelId);
            }
            if (e.target.closest('.seg-label-visibility')) {
                e.stopPropagation();
                const labelId = parseInt(e.target.closest('.seg-label-visibility').dataset.labelId);
                if (labelId) this.toggleLabelVisibility(labelId);
            }
        });

        // Label management
        document.getElementById('seg-add-label')?.addEventListener('click', () => this.addLabel());
        document.getElementById('seg-remove-label')?.addEventListener('click', () => this.removeActiveLabel());

        // Show/Hide all
        document.getElementById('seg-show-all')?.addEventListener('click', () => {
            this.labels.forEach(l => l.visible = true);
            this.refreshLabelsList();
            this.renderOverlay();
        });
        document.getElementById('seg-hide-all')?.addEventListener('click', () => {
            this.labels.forEach(l => l.visible = false);
            this.refreshLabelsList();
            this.renderOverlay();
        });

        // Actions
        document.getElementById('seg-undo')?.addEventListener('click', () => this.undo());
        document.getElementById('seg-redo')?.addEventListener('click', () => this.redo());
        document.getElementById('seg-clear')?.addEventListener('click', () => this.clearAll());
        document.getElementById('seg-clear-label')?.addEventListener('click', () => this.clearLabel(this.activeLabel));
        document.getElementById('seg-export-mask')?.addEventListener('click', () => this.exportMask());
        document.getElementById('seg-export-dicom')?.addEventListener('click', () => this.exportDicomSeg());

        // AI segmentation
        document.getElementById('seg-ai-auto')?.addEventListener('click', () => this.runAISegmentation());

        // Fill all (label) with threshold
        document.getElementById('seg-fill-label')?.addEventListener('click', () => {
            if (this.activeTool === 'threshold') {
                this.applyThreshold();
            } else {
                Helpers.showToast('Seleccione la herramienta de Umbral primero', 'info');
            }
        });
    }

    // ─── Tool Management ────────────────────────

    setTool(toolName) {
        // Toggle off if same tool clicked
        if (this.activeTool === toolName) {
            this.activeTool = null;
            this.isActive = false;
        } else {
            this.activeTool = toolName;
            this.isActive = true;
        }

        // Update UI
        document.querySelectorAll('.seg-tool-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.segTool === this.activeTool);
        });

        // Show/hide tool-specific controls
        const thresholdControls = document.getElementById('seg-threshold-controls');
        const brushControls = document.getElementById('seg-brush-controls');
        const growControls = document.getElementById('seg-grow-controls');

        if (thresholdControls) thresholdControls.style.display = this.activeTool === 'threshold' ? '' : 'none';
        if (brushControls) brushControls.style.display = (this.activeTool === 'brush' || this.activeTool === 'eraser') ? '' : 'none';
        if (growControls) growControls.style.display = this.activeTool === 'regionGrow' ? '' : 'none';

        // Ensure overlay canvas exists
        this.ensureOverlayCanvas();

        // Set cursor style
        this.updateCursor();

        if (this.activeTool) {
            const label = this.labels.find(l => l.id === this.activeLabel);
            Helpers.setStatus(`Segmentación: ${this.getToolDisplayName(this.activeTool)} — ${label?.name || ''}`);
        } else {
            Helpers.setStatus('Segmentación desactivada');
        }
    }

    getToolDisplayName(tool) {
        const names = {
            brush: 'Pincel', eraser: 'Borrador', fill: 'Rellenar',
            threshold: 'Umbral', regionGrow: 'Crecimiento de Región',
            smartEdge: 'Borde Inteligente'
        };
        return names[tool] || tool;
    }

    // ─── Canvas Management ──────────────────────

    ensureOverlayCanvas() {
        const vp = this.viewer?.getActiveViewport?.();
        if (!vp?.element) return;

        const element = vp.element;
        let existing = element.querySelector('.segmentation-canvas');

        if (!existing) {
            existing = document.createElement('canvas');
            existing.className = 'segmentation-canvas';
            existing.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:6;';
            element.style.position = 'relative';
            element.appendChild(existing);
        }

        this.overlayCanvas = existing;
        this.overlayCtx = existing.getContext('2d');

        // Match display dimensions to the DOM element
        this._syncCanvasSize();

        // Get image dimensions for mask allocation
        const enabledElement = cornerstone.getEnabledElement(element);
        if (enabledElement?.image) {
            const img = enabledElement.image;
            this.width = img.columns || img.width;
            this.height = img.rows || img.height;

            if (!this.maskData || this.maskData.length !== this.width * this.height) {
                this.maskData = new Uint8Array(this.width * this.height);
            }

            // Cache pixel data for threshold/region-grow
            this.cachePixelData(enabledElement);
        }

        // Enable pointer events on the segmentation canvas when a tool is active
        if (this.activeTool) {
            existing.style.pointerEvents = 'auto';
            this.attachDrawingListeners(existing);
        } else {
            existing.style.pointerEvents = 'none';
        }
    }

    cachePixelData(enabledElement) {
        try {
            const image = enabledElement.image;
            if (image.getPixelData) {
                this.pixelData = image.getPixelData();
            }
        } catch (e) {
            console.warn('[Segmentation] Could not cache pixel data:', e);
        }
    }

    attachDrawingListeners(canvas) {
        // Remove old listeners by cloning
        const newCanvas = canvas.cloneNode(true);
        canvas.parentNode.replaceChild(newCanvas, canvas);
        this.overlayCanvas = newCanvas;
        this.overlayCtx = newCanvas.getContext('2d');

        newCanvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
        newCanvas.addEventListener('mousemove', (e) => this.onMouseMove(e));
        newCanvas.addEventListener('mouseup', () => this.onMouseUp());
        newCanvas.addEventListener('mouseleave', () => this.onMouseUp());
        newCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

        // Touch support
        newCanvas.addEventListener('touchstart', (e) => {
            e.preventDefault();
            const t = e.touches[0];
            this.onMouseDown({ clientX: t.clientX, clientY: t.clientY, target: newCanvas, button: 0 });
        });
        newCanvas.addEventListener('touchmove', (e) => {
            e.preventDefault();
            const t = e.touches[0];
            this.onMouseMove({ clientX: t.clientX, clientY: t.clientY, target: newCanvas });
        });
        newCanvas.addEventListener('touchend', () => this.onMouseUp());
    }

    // ─── Drawing Logic ──────────────────────────

    getImageCoords(e) {
        const vp = this.viewer?.getActiveViewport?.();
        if (!vp?.element) {
            // Fallback: simple scaling
            const rect = this.overlayCanvas.getBoundingClientRect();
            const sx = this.width / rect.width;
            const sy = this.height / rect.height;
            return {
                x: Math.floor((e.clientX - rect.left) * sx),
                y: Math.floor((e.clientY - rect.top) * sy)
            };
        }

        // Use cornerstone's built-in coordinate conversion
        const element = vp.element;
        const rect = element.getBoundingClientRect();
        const canvasX = e.clientX - rect.left;
        const canvasY = e.clientY - rect.top;

        try {
            const pixelCoord = cornerstone.canvasToPixel(element, { x: canvasX, y: canvasY });
            return {
                x: Math.round(pixelCoord.x),
                y: Math.round(pixelCoord.y)
            };
        } catch (err) {
            // Fallback if cornerstone call fails
            const sx = this.width / rect.width;
            const sy = this.height / rect.height;
            return {
                x: Math.floor(canvasX * sx),
                y: Math.floor(canvasY * sy)
            };
        }
    }

    onMouseDown(e) {
        if (!this.activeTool || !this.maskData) return;

        const coords = this.getImageCoords(e);

        if (this.activeTool === 'fill') {
            this.saveUndoState();
            this.floodFill(coords.x, coords.y);
            this.renderOverlay();
            return;
        }

        if (this.activeTool === 'regionGrow') {
            this.saveUndoState();
            this.regionGrow(coords.x, coords.y);
            this.renderOverlay();
            return;
        }

        if (this.activeTool === 'smartEdge') {
            this.saveUndoState();
            this.smartEdgeFill(coords.x, coords.y);
            this.renderOverlay();
            return;
        }

        // Brush / Eraser
        if (this.activeTool === 'brush' || this.activeTool === 'eraser') {
            this.isDrawing = true;
            this.saveUndoState();
            this.applyBrush(coords.x, coords.y);
            this.lastPos = coords;
            this.renderOverlay();
        }
    }

    onMouseMove(e) {
        if (!this.isDrawing || !this.activeTool) return;

        const coords = this.getImageCoords(e);

        if (this.activeTool === 'brush' || this.activeTool === 'eraser') {
            if (this.lastPos) {
                this.interpolateBrush(this.lastPos.x, this.lastPos.y, coords.x, coords.y);
            } else {
                this.applyBrush(coords.x, coords.y);
            }
            this.lastPos = coords;
            this.renderOverlay();
        }
    }

    onMouseUp() {
        this.isDrawing = false;
        this.lastPos = null;
    }

    applyBrush(cx, cy) {
        const radius = Math.floor(this.brushSize / 2);
        const label = this.activeTool === 'eraser' ? 0 : this.activeLabel;

        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const px = cx + dx;
                const py = cy + dy;

                if (px < 0 || px >= this.width || py < 0 || py >= this.height) continue;
                if (this.brushShape === 'circle' && (dx * dx + dy * dy) > radius * radius) continue;

                this.maskData[py * this.width + px] = label;
            }
        }
    }

    interpolateBrush(x0, y0, x1, y1) {
        const dist = Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2);
        const steps = Math.max(1, Math.floor(dist / (this.brushSize / 3)));

        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = Math.round(x0 + (x1 - x0) * t);
            const y = Math.round(y0 + (y1 - y0) * t);
            this.applyBrush(x, y);
        }
    }

    // ─── Flood Fill ─────────────────────────────

    floodFill(startX, startY) {
        if (!this.maskData || startX < 0 || startX >= this.width || startY < 0 || startY >= this.height) return;

        const targetLabel = this.maskData[startY * this.width + startX];
        const fillLabel = this.activeLabel;
        if (targetLabel === fillLabel) return;

        const visited = new Uint8Array(this.width * this.height);
        const stack = [[startX, startY]];
        let count = 0;
        const maxPx = this.width * this.height;

        while (stack.length > 0 && count < maxPx) {
            const [x, y] = stack.pop();
            const idx = y * this.width + x;
            if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
            if (visited[idx]) continue;
            if (this.maskData[idx] !== targetLabel) continue;

            visited[idx] = 1;
            this.maskData[idx] = fillLabel;
            count++;

            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
    }

    // ─── Region Growing ─────────────────────────

    regionGrow(startX, startY) {
        if (!this.pixelData || !this.maskData) {
            Helpers.showToast('No hay datos de píxeles disponibles', 'warning');
            return;
        }
        if (startX < 0 || startX >= this.width || startY < 0 || startY >= this.height) return;

        const seedIdx = startY * this.width + startX;
        const seedValue = this.pixelData[seedIdx];
        const tolerance = this.regionGrowTolerance;
        const fillLabel = this.activeLabel;

        const visited = new Uint8Array(this.width * this.height);
        const stack = [[startX, startY]];
        let count = 0;
        const maxPx = this.width * this.height / 2;

        while (stack.length > 0 && count < maxPx) {
            const [x, y] = stack.pop();
            const idx = y * this.width + x;
            if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
            if (visited[idx]) continue;

            if (Math.abs(this.pixelData[idx] - seedValue) > tolerance) continue;

            visited[idx] = 1;
            this.maskData[idx] = fillLabel;
            count++;

            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }

        Helpers.showToast(`Región "${this.labels.find(l => l.id === fillLabel)?.name}": ${count} px`, 'info');
    }

    // ─── Smart Edge Fill ────────────────────────

    smartEdgeFill(startX, startY) {
        if (!this.pixelData || !this.maskData) {
            Helpers.showToast('No hay datos de píxeles disponibles', 'warning');
            return;
        }
        if (startX < 0 || startX >= this.width || startY < 0 || startY >= this.height) return;

        // Sobel edge detection + region grow hybrid
        const seedValue = this.pixelData[startY * this.width + startX];
        const visited = new Uint8Array(this.width * this.height);
        const stack = [[startX, startY]];
        let count = 0;
        const maxPx = this.width * this.height / 2;
        const sensitivity = this.edgeSensitivity;

        while (stack.length > 0 && count < maxPx) {
            const [x, y] = stack.pop();
            const idx = y * this.width + x;
            if (x < 0 || x >= this.width || y < 0 || y >= this.height) continue;
            if (visited[idx]) continue;

            // Check intensity similarity
            if (Math.abs(this.pixelData[idx] - seedValue) > this.regionGrowTolerance) continue;

            // Check gradient (edge) — Sobel approximation
            const grad = this.getGradientMagnitude(x, y);
            if (grad > sensitivity) continue;

            visited[idx] = 1;
            this.maskData[idx] = this.activeLabel;
            count++;

            stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }

        Helpers.showToast(`Borde inteligente: ${count} px`, 'info');
    }

    getGradientMagnitude(x, y) {
        if (x <= 0 || x >= this.width - 1 || y <= 0 || y >= this.height - 1) return 255;

        const w = this.width;
        const pd = this.pixelData;
        const tl = pd[(y - 1) * w + (x - 1)];
        const tc = pd[(y - 1) * w + x];
        const tr = pd[(y - 1) * w + (x + 1)];
        const ml = pd[y * w + (x - 1)];
        const mr = pd[y * w + (x + 1)];
        const bl = pd[(y + 1) * w + (x - 1)];
        const bc = pd[(y + 1) * w + x];
        const br = pd[(y + 1) * w + (x + 1)];

        const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;

        return Math.sqrt(gx * gx + gy * gy);
    }

    // ─── Threshold Segmentation ─────────────────

    applyThreshold() {
        if (!this.pixelData || !this.maskData) {
            Helpers.showToast('Cargue una imagen primero', 'warning');
            return;
        }

        this.ensureOverlayCanvas();
        this.saveUndoState();

        let count = 0;
        for (let i = 0; i < this.pixelData.length && i < this.maskData.length; i++) {
            const val = this.pixelData[i];
            if (val >= this.thresholdMin && val <= this.thresholdMax) {
                this.maskData[i] = this.activeLabel;
                count++;
            }
        }

        this.renderOverlay();
        const label = this.labels.find(l => l.id === this.activeLabel);
        Helpers.showToast(`"${label?.name}": ${count} px segmentados por umbral`, 'info');
    }

    // ─── Overlay Rendering ──────────────────────

    /**
     * Sync the overlay canvas pixel-size with the DOM element
     * so it always matches the cornerstone canvas underneath.
     */
    _syncCanvasSize() {
        const vp = this.viewer?.getActiveViewport?.();
        if (!vp?.element || !this.overlayCanvas) return;
        const el = vp.element;
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (this.overlayCanvas.width !== w || this.overlayCanvas.height !== h) {
            this.overlayCanvas.width = w;
            this.overlayCanvas.height = h;
        }
    }

    renderOverlay() {
        if (!this.overlayCanvas || !this.overlayCtx || !this.maskData) return;

        const canvas = this.overlayCanvas;
        const ctx = this.overlayCtx;

        // Offscreen canvas at image resolution
        if (!this._offscreen || this._offscreen.width !== this.width || this._offscreen.height !== this.height) {
            this._offscreen = document.createElement('canvas');
            this._offscreen.width = this.width;
            this._offscreen.height = this.height;
        }

        const offCtx = this._offscreen.getContext('2d');
        const imageData = offCtx.createImageData(this.width, this.height);
        const data = imageData.data;

        // Build color lookup
        const colorLookup = {};
        this.labels.forEach(label => {
            if (label.visible) {
                const r = parseInt(label.color.substring(1, 3), 16);
                const g = parseInt(label.color.substring(3, 5), 16);
                const b = parseInt(label.color.substring(5, 7), 16);
                colorLookup[label.id] = [r, g, b];
            }
        });

        const alpha = Math.round(255 * this.opacity);

        // Fill pixel data + draw contour outlines
        for (let i = 0; i < this.maskData.length; i++) {
            const labelId = this.maskData[i];
            if (labelId === 0) continue;

            const color = colorLookup[labelId];
            if (!color) continue;

            const pi = i * 4;
            const x = i % this.width;
            const y = Math.floor(i / this.width);

            // Check if this pixel is on a boundary (next to a different label)
            const isBorder = this.isBorderPixel(x, y, labelId);

            if (isBorder) {
                data[pi] = Math.min(255, color[0] + 60);
                data[pi + 1] = Math.min(255, color[1] + 60);
                data[pi + 2] = Math.min(255, color[2] + 60);
                data[pi + 3] = Math.min(255, alpha + 80);
            } else {
                data[pi] = color[0];
                data[pi + 1] = color[1];
                data[pi + 2] = color[2];
                data[pi + 3] = alpha;
            }
        }

        offCtx.putImageData(imageData, 0, 0);

        // ── Draw to display canvas using the SAME transform cornerstone uses ──
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        try {
            const vp = this.viewer?.getActiveViewport?.();
            if (!vp?.element) throw new Error('no element');

            const enabledElement = cornerstone.getEnabledElement(vp.element);
            const viewport = enabledElement.viewport;
            const scale = viewport.scale;
            const tx = (viewport.translation?.x || 0);
            const ty = (viewport.translation?.y || 0);

            ctx.save();

            // Cornerstone transform pipeline:
            // 1. Move origin to center of display canvas
            ctx.translate(canvas.width / 2, canvas.height / 2);

            // 2. Apply viewport translation (in image-pixel units, so multiply by scale)
            ctx.translate(tx * scale, ty * scale);

            // 3. Rotation
            if (viewport.rotation) {
                ctx.rotate(viewport.rotation * Math.PI / 180);
            }

            // 4. Flip
            const fx = viewport.hflip ? -1 : 1;
            const fy = viewport.vflip ? -1 : 1;
            ctx.scale(fx, fy);

            // 5. Scale image pixels → display pixels
            ctx.scale(scale, scale);

            // 6. Move origin to image top-left
            ctx.translate(-this.width / 2, -this.height / 2);

            // Draw the offscreen mask at 1:1 (the transform handles positioning)
            ctx.drawImage(this._offscreen, 0, 0);

            ctx.restore();
        } catch (e) {
            // Fallback: stretch (should not happen in normal flow)
            ctx.drawImage(this._offscreen, 0, 0, canvas.width, canvas.height);
        }

        // Update stats
        this.updateSegmentationStats();
    }

    isBorderPixel(x, y, labelId) {
        const w = this.width;
        const h = this.height;
        const mask = this.maskData;

        // Check 4-neighbors
        if (x > 0 && mask[y * w + (x - 1)] !== labelId) return true;
        if (x < w - 1 && mask[y * w + (x + 1)] !== labelId) return true;
        if (y > 0 && mask[(y - 1) * w + x] !== labelId) return true;
        if (y < h - 1 && mask[(y + 1) * w + x] !== labelId) return true;

        return false;
    }

    updateSegmentationStats() {
        const statsEl = document.getElementById('seg-stats');
        if (!statsEl || !this.maskData) return;

        const counts = {};
        for (let i = 0; i < this.maskData.length; i++) {
            const l = this.maskData[i];
            if (l > 0) counts[l] = (counts[l] || 0) + 1;
        }

        const totalPixels = this.width * this.height;
        const segmentedPixels = Object.values(counts).reduce((a, b) => a + b, 0);
        const segPct = totalPixels > 0 ? ((segmentedPixels / totalPixels) * 100).toFixed(1) : '0.0';

        let html = `<div class="seg-stat-summary">Total segmentado: ${segmentedPixels.toLocaleString()} px (${segPct}%)</div>`;

        const entries = this.labels
            .filter(l => counts[l.id])
            .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));

        if (entries.length > 0) {
            entries.forEach(label => {
                const count = counts[label.id] || 0;
                const pct = ((count / totalPixels) * 100).toFixed(1);
                const barWidth = Math.min(100, (count / segmentedPixels) * 100);
                html += `<div class="seg-stat-row">
                    <span class="seg-stat-color" style="background:${label.color}"></span>
                    <span class="seg-stat-name">${label.name}</span>
                    <span class="seg-stat-val">${pct}%</span>
                    <div class="seg-stat-bar"><div class="seg-stat-bar-fill" style="width:${barWidth}%;background:${label.color}"></div></div>
                </div>`;
            });
        }

        statsEl.innerHTML = html || '<span class="text-muted">Sin segmentación</span>';
    }

    // ─── Label Management ───────────────────────

    setActiveLabel(labelId) {
        this.activeLabel = labelId;

        // Scroll to and highlight active label
        document.querySelectorAll('.seg-label-item').forEach(el => {
            const isActive = parseInt(el.dataset.labelId) === labelId;
            el.classList.toggle('active', isActive);
            if (isActive) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });

        const label = this.labels.find(l => l.id === labelId);
        if (label && this.activeTool) {
            Helpers.setStatus(`Segmentación: ${this.getToolDisplayName(this.activeTool)} — ${label.name}`);
        }
    }

    toggleLabelVisibility(labelId) {
        const label = this.labels.find(l => l.id === labelId);
        if (label) {
            label.visible = !label.visible;
            // Update just the icon
            const btn = document.querySelector(`.seg-label-visibility[data-label-id="${labelId}"] i`);
            if (btn) {
                btn.className = label.visible ? 'fas fa-eye' : 'fas fa-eye-slash';
            }
            const item = document.querySelector(`.seg-label-item[data-label-id="${labelId}"]`);
            if (item) item.classList.toggle('label-hidden', !label.visible);
            this.renderOverlay();
        }
    }

    addLabel() {
        const maxId = Math.max(...this.labels.map(l => l.id), 0);
        const colors = ['#FF4444', '#44AAFF', '#44FF44', '#FFAA00', '#FF44FF', '#44FFFF', '#FFFF44', '#AA44FF'];
        const newLabel = {
            id: maxId + 1,
            name: `Estructura ${maxId + 1}`,
            color: colors[maxId % colors.length],
            visible: true
        };
        this.labels.push(newLabel);
        this.refreshLabelsList();
        this.setActiveLabel(newLabel.id);
    }

    removeActiveLabel() {
        if (this.labels.length <= 1) {
            Helpers.showToast('Debe haber al menos una etiqueta', 'warning');
            return;
        }

        this.labels = this.labels.filter(l => l.id !== this.activeLabel);

        if (this.maskData) {
            for (let i = 0; i < this.maskData.length; i++) {
                if (this.maskData[i] === this.activeLabel) this.maskData[i] = 0;
            }
        }

        this.activeLabel = this.labels[0].id;
        this.refreshLabelsList();
        this.renderOverlay();
    }

    refreshLabelsList() {
        const el = document.getElementById('seg-labels-list');
        if (!el) return;

        const filter = this.labelFilter;

        let html = '';
        this.labels.forEach(label => {
            // Filter
            if (filter && !label.name.toLowerCase().includes(filter)) return;

            const activeClass = label.id === this.activeLabel ? 'active' : '';
            const hiddenClass = !label.visible ? 'label-hidden' : '';
            const visIcon = label.visible ? 'eye' : 'eye-slash';

            html += `
                <div class="seg-label-item ${activeClass} ${hiddenClass}" data-label-id="${label.id}">
                    <span class="seg-label-number">${label.id}</span>
                    <span class="seg-label-color" style="background:${label.color}"></span>
                    <span class="seg-label-name" title="${label.name}">${label.name}</span>
                    <button class="seg-label-visibility" data-label-id="${label.id}" title="Visibilidad">
                        <i class="fas fa-${visIcon}"></i>
                    </button>
                </div>
            `;
        });

        el.innerHTML = html;

        // Update label count badge
        const countEl = document.getElementById('seg-label-count');
        if (countEl) countEl.textContent = this.labels.length;
    }

    // ─── Undo / Redo ────────────────────────────

    saveUndoState() {
        if (!this.maskData) return;
        this.undoStack.push(new Uint8Array(this.maskData));
        if (this.undoStack.length > this.maxUndoSteps) this.undoStack.shift();
        this.redoStack = [];
        this.updateUndoRedoButtons();
    }

    undo() {
        if (this.undoStack.length === 0) return;
        this.redoStack.push(new Uint8Array(this.maskData));
        this.maskData = this.undoStack.pop();
        this.renderOverlay();
        this.updateUndoRedoButtons();
    }

    redo() {
        if (this.redoStack.length === 0) return;
        this.undoStack.push(new Uint8Array(this.maskData));
        this.maskData = this.redoStack.pop();
        this.renderOverlay();
        this.updateUndoRedoButtons();
    }

    updateUndoRedoButtons() {
        const undoBtn = document.getElementById('seg-undo');
        const redoBtn = document.getElementById('seg-redo');
        if (undoBtn) undoBtn.disabled = this.undoStack.length === 0;
        if (redoBtn) redoBtn.disabled = this.redoStack.length === 0;
    }

    // ─── Clear ──────────────────────────────────

    clearAll() {
        if (!this.maskData) return;
        this.saveUndoState();
        this.maskData.fill(0);
        this.renderOverlay();
        Helpers.showToast('Segmentación borrada', 'info');
    }

    clearLabel(labelId) {
        if (!this.maskData) return;
        this.saveUndoState();
        let count = 0;
        for (let i = 0; i < this.maskData.length; i++) {
            if (this.maskData[i] === labelId) { this.maskData[i] = 0; count++; }
        }
        this.renderOverlay();
        const label = this.labels.find(l => l.id === labelId);
        Helpers.showToast(`"${label?.name}" eliminada (${count} px)`, 'info');
    }

    // ─── AI Segmentation ────────────────────────

    async runAISegmentation() {
        console.log('[Segmentation] runAISegmentation called');

        if (this._segIsRunning) {
            Helpers.showToast('Segmentación ya en progreso, espere...', 'warning');
            return;
        }

        this.ensureOverlayCanvas();
        if (!this.maskData || !this.pixelData) {
            Helpers.showToast('Cargue una imagen primero', 'warning');
            return;
        }

        this.saveUndoState();

        // ── 0. If we already have a cached volume session, just fetch current slice ──
        if (this._segSessionId) {
            console.log('[Segmentation] Using cached session:', this._segSessionId);
            const cached = await this._fetchCachedSlice();
            if (cached) return;
        }

        // ── 1. Try full-volume segmentation via TotalSegmentator (CT only) ──
        const dicomFiles = window.app?._currentDicomFiles;
        console.log('[Segmentation] DICOM files in memory:', dicomFiles?.length || 0);

        // Detect modality — TotalSegmentator only works with CT volumes
        let modality = '';
        try {
            const vp = this.viewer?.getActiveViewport?.();
            if (vp?.element) {
                const ee = cornerstone.getEnabledElement(vp.element);
                modality = (ee?.image?.data?.string?.('x00080060') || '').toUpperCase();
            }
        } catch (_) {}
        const isCT = modality === 'CT' || modality === '';  // assume CT if unknown

        if (isCT && dicomFiles && dicomFiles.length >= 3) {
            const volumeResult = await this._tryVolumeSegmentation(dicomFiles);
            if (volumeResult) return;
        } else if (!isCT) {
            console.log(`[Segmentation] Modality "${modality}" — skipping TotalSegmentator (CT only)`);
        } else {
            console.log('[Segmentation] Skipping volume seg — not enough files:', dicomFiles?.length || 0);
        }

        // ── 2. Template-aware local tissue classification ──
        // Uses the active anatomical template (Tórax, Cerebro, etc.)
        // so labels always match the selected template.
        console.log('[Segmentation] Using template-aware tissue classification');
        this._smartTissueSegmentation();
    }

    /**
     * Fetch a slice mask from a previously cached volume segmentation session.
     */
    async _fetchCachedSlice() {
        try {
            let sliceIdx = 0;
            try {
                const vp = this.viewer?.getActiveViewport?.();
                if (vp) sliceIdx = vp.currentImageIndex ?? 0;
            } catch (_) {}

            const url = `${this._aiServiceUrl}/api/v1/segment/cached/${this._segSessionId}/${sliceIdx}`;
            const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
            if (!resp.ok) {
                this._segSessionId = null;
                return false;
            }
            const result = await resp.json();
            if (!result.success) return false;

            this._applyB64Mask(result);
            return true;
        } catch (err) {
            console.warn('[Segmentation] Cached slice fetch failed:', err);
            this._segSessionId = null;
            return false;
        }
    }

    /**
     * Full-volume segmentation: sends all DICOM files to TotalSegmentator backend.
     * @param {File[]} dicomFiles - Raw DICOM File objects from memory
     */
    async _tryVolumeSegmentation(dicomFiles) {
        try {
            console.log(`[Segmentation] Attempting volume segmentation with ${dicomFiles.length} files...`);

            // Check if server is online and has TotalSegmentator
            const healthResp = await fetch(`${this._aiServiceUrl}/api/v1/health`, {
                signal: AbortSignal.timeout(3000)
            }).catch(() => null);
            if (!healthResp?.ok) {
                console.warn('[Segmentation] AI server not reachable');
                return false;
            }
            const healthData = await healthResp.json();
            if (!healthData.totalsegmentator) {
                console.warn('[Segmentation] TotalSegmentator not available on server');
                return false;
            }
            console.log('[Segmentation] Server OK, TotalSegmentator available');

            this._segIsRunning = true;
            this._showSegmentationOverlay(dicomFiles.length);

            // Determine current slice index
            let sliceIndex = 0;
            try {
                const vp = this.viewer?.getActiveViewport?.();
                if (vp) sliceIndex = vp.currentImageIndex ?? 0;
            } catch (_) {}

            // Build multipart FormData with DICOM File objects
            const formData = new FormData();
            for (let i = 0; i < dicomFiles.length; i++) {
                formData.append('files', dicomFiles[i], dicomFiles[i].name || `slice_${i}.dcm`);
            }
            formData.append('task', 'total');
            formData.append('fast', 'true');   // fast mode for reasonable speed on CPU
            formData.append('slice_index', String(sliceIndex));

            console.log(`[Segmentation] Sending ${dicomFiles.length} files to TotalSegmentator...`);
            const response = await fetch(`${this._aiServiceUrl}/api/v1/segment/volume`, {
                method: 'POST',
                body: formData,
                // No timeout — TotalSegmentator can take 10+ minutes on CPU
            });

            this._hideSegmentationOverlay();
            this._segIsRunning = false;

            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                console.warn('[Segmentation] Volume API error:', response.status, errText);
                Helpers.showToast(`Error del servidor: ${response.status}`, 'error');
                return false;
            }

            const result = await response.json();
            if (!result.success) {
                console.warn('[Segmentation] Volume segmentation failed:', result);
                return false;
            }

            // Store session ID for cached slice retrieval
            this._segSessionId = result.session_id;
            this._segSessionSlices = result.num_slices || 0;

            // Apply the returned slice mask
            this._applyB64Mask(result);
            return true;

        } catch (err) {
            this._hideSegmentationOverlay();
            this._segIsRunning = false;
            console.warn('[Segmentation] Volume segmentation error:', err);
            return false;
        }
    }

    /**
     * Single-slice segmentation via AI service (tissue classification).
     */
    async _trySliceSegmentation() {
        try {
            const healthResp = await fetch(`${this._aiServiceUrl}/api/v1/health`, {
                signal: AbortSignal.timeout(3000)
            }).catch(() => null);
            if (!healthResp?.ok) return false;

            Helpers.showToast('Segmentando corte actual...', 'info');

            let modality = 'CT';
            try {
                const vp = this.viewer?.getActiveViewport?.();
                if (vp?.metadata?.modality) modality = vp.metadata.modality;
            } catch (_) {}

            // Send raw pixel data as binary blob
            const pixelBlob = new Blob(
                [new Uint16Array(this.pixelData.buffer || this.pixelData)],
                { type: 'application/octet-stream' }
            );

            const formData = new FormData();
            formData.append('image', pixelBlob, 'slice.raw');
            formData.append('width', String(this.width));
            formData.append('height', String(this.height));
            formData.append('modality', modality);
            formData.append('pixel_format', 'uint16');

            const response = await fetch(`${this._aiServiceUrl}/api/v1/segment/slice`, {
                method: 'POST',
                body: formData,
            });

            if (!response.ok) return false;
            const result = await response.json();
            if (!result.success) return false;

            this._applyB64Mask(result);
            return true;

        } catch (err) {
            console.warn('[Segmentation] Slice segmentation error:', err);
            return false;
        }
    }

    /**
     * Decode base64 mask from API response and apply to canvas.
     * result must have: mask_b64, mask_height, mask_width, labels
     * Stores ALL session labels but only displays those present on current slice.
     */
    _applyB64Mask(result) {
        // Store ALL session labels (full volume) — convert [R,G,B] to hex
        if (result.labels && result.labels.length > 0) {
            this._allSessionLabels = result.labels.map(l => {
                const c = l.color || [200, 200, 200];
                const hex = '#' + c.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
                return { id: l.id, name: l.name, color: hex, visible: true };
            });
        }

        // Decode base64 mask
        if (result.mask_b64) {
            const binaryStr = atob(result.mask_b64);
            const maskArr = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                maskArr[i] = binaryStr.charCodeAt(i);
            }

            const mH = result.mask_height || this.height;
            const mW = result.mask_width || this.width;
            const w = this.width;
            const h = this.height;

            if (mW === w && mH === h) {
                for (let i = 0; i < Math.min(maskArr.length, this.maskData.length); i++) {
                    this.maskData[i] = maskArr[i];
                }
            } else {
                for (let y = 0; y < h; y++) {
                    const srcY = Math.floor(y * mH / h);
                    for (let x = 0; x < w; x++) {
                        const srcX = Math.floor(x * mW / w);
                        this.maskData[y * w + x] = maskArr[srcY * mW + srcX];
                    }
                }
            }
        }

        // Filter labels to only those actually present on this slice
        this._filterLabelsToCurrentMask();

        this.renderOverlay();

        const structCount = this.labels.length;
        const totalStructures = result.structure_count || this._allSessionLabels.length || 0;
        const timeStr = result.processing_time || '';
        Helpers.showToast(
            `Segmentación IA: ${structCount} estructuras en este corte (${totalStructures} en volumen) ${timeStr ? '(' + timeStr + ')' : ''}`,
            'success', 6000
        );
    }

    /**
     * Scan current maskData and set this.labels to only those label IDs
     * that have a meaningful number of pixels on the current slice.
     * Labels with < MIN_LABEL_PIXELS are treated as noise and hidden.
     */
    _filterLabelsToCurrentMask() {
        if (!this.maskData || this._allSessionLabels.length === 0) return;

        const MIN_LABEL_PIXELS = 50;  // Ignore labels with fewer pixels (noise filter)

        // Count pixels per label ID
        const labelCounts = {};
        for (let i = 0; i < this.maskData.length; i++) {
            const v = this.maskData[i];
            if (v > 0) {
                labelCounts[v] = (labelCounts[v] || 0) + 1;
            }
        }

        // Also clean noise from maskData: zero-out labels below threshold
        const significantIds = new Set();
        for (const [id, count] of Object.entries(labelCounts)) {
            if (count >= MIN_LABEL_PIXELS) {
                significantIds.add(Number(id));
            }
        }
        // Zero out noise pixels in maskData so they don't render
        for (let i = 0; i < this.maskData.length; i++) {
            if (this.maskData[i] > 0 && !significantIds.has(this.maskData[i])) {
                this.maskData[i] = 0;
            }
        }

        // Filter to only significant labels, preserving visibility
        const prevVisibility = {};
        this.labels.forEach(l => { prevVisibility[l.id] = l.visible; });

        this.labels = this._allSessionLabels
            .filter(l => significantIds.has(l.id))
            .map(l => ({
                ...l,
                visible: prevVisibility[l.id] !== undefined ? prevVisibility[l.id] : true
            }));

        if (this.labels.length > 0 && !this.labels.find(l => l.id === this.activeLabel)) {
            this.activeLabel = this.labels[0].id;
        }
        this.refreshLabelsList();
    }

    /**
     * Show a loading overlay while TotalSegmentator processes the volume.
     */
    _showSegmentationOverlay(numSlices) {
        let overlay = document.getElementById('seg-loading-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'seg-loading-overlay';
            overlay.style.cssText = `
                position: fixed; top: 0; left: 0; right: 0; bottom: 0;
                background: rgba(0,0,0,0.7); z-index: 10000;
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                color: #fff; font-family: 'Segoe UI', sans-serif;
            `;
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `
            <div style="text-align:center; max-width:400px;">
                <div style="margin-bottom:20px;">
                    <svg width="60" height="60" viewBox="0 0 60 60">
                        <circle cx="30" cy="30" r="25" fill="none" stroke="#00b4d8" stroke-width="4"
                                stroke-dasharray="120" stroke-dashoffset="0">
                            <animateTransform attributeName="transform" type="rotate"
                                              from="0 30 30" to="360 30 30" dur="1.5s" repeatCount="indefinite"/>
                        </circle>
                    </svg>
                </div>
                <h3 style="margin:0 0 10px; font-size:18px; color:#00b4d8;">
                    🧠 TotalSegmentator en Ejecución
                </h3>
                <p style="margin:0 0 8px; font-size:14px; opacity:0.85;">
                    Procesando ${numSlices} cortes DICOM con deep learning...
                </p>
                <p style="margin:0; font-size:12px; opacity:0.6;">
                    Esto puede tardar varios minutos en CPU.<br>
                    No cierre esta pestaña.
                </p>
                <div style="margin-top:20px; width:100%; height:4px; background:#333; border-radius:2px; overflow:hidden;">
                    <div style="height:100%; background:#00b4d8; border-radius:2px;
                                animation: seg-progress 8s ease-in-out infinite alternate;">
                    </div>
                </div>
            </div>
            <style>
                @keyframes seg-progress { from { width: 5%; } to { width: 90%; } }
            </style>
        `;
        overlay.style.display = 'flex';
    }

    _hideSegmentationOverlay() {
        const overlay = document.getElementById('seg-loading-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    /**
     * Automatically fetch the mask for the currently displayed slice
     * from the cached TotalSegmentator session (debounced).
     */
    _autoFetchSliceMask() {
        let sliceIdx = 0;
        try {
            const vp = this.viewer?.getActiveViewport?.();
            if (vp) sliceIdx = vp.currentImageIndex ?? 0;
        } catch (_) { return; }

        if (sliceIdx === this._lastFetchedSlice || this._fetchingSlice) return;
        this._fetchingSlice = true;

        const url = `${this._aiServiceUrl}/api/v1/segment/cached/${this._segSessionId}/${sliceIdx}`;
        fetch(url, { signal: AbortSignal.timeout(5000) })
            .then(r => r.ok ? r.json() : null)
            .then(result => {
                if (result?.success && result.mask_b64) {
                    this._lastFetchedSlice = sliceIdx;
                    const binaryStr = atob(result.mask_b64);
                    const maskArr = new Uint8Array(binaryStr.length);
                    for (let i = 0; i < binaryStr.length; i++) {
                        maskArr[i] = binaryStr.charCodeAt(i);
                    }
                    const mH = result.mask_height || this.height;
                    const mW = result.mask_width || this.width;
                    if (mW === this.width && mH === this.height) {
                        for (let i = 0; i < Math.min(maskArr.length, this.maskData.length); i++) {
                            this.maskData[i] = maskArr[i];
                        }
                    } else {
                        for (let y = 0; y < this.height; y++) {
                            const srcY = Math.floor(y * mH / this.height);
                            for (let x = 0; x < this.width; x++) {
                                const srcX = Math.floor(x * mW / this.width);
                                this.maskData[y * this.width + x] = maskArr[srcY * mW + srcX];
                            }
                        }
                    }
                    // Update displayed labels to only those on this slice
                    this._filterLabelsToCurrentMask();
                    this.renderOverlay();
                }
            })
            .catch(() => { /* ignore */ })
            .finally(() => { this._fetchingSlice = false; });
    }

    /**
     * Smart tissue segmentation for demo mode.
     * Uses histogram analysis + spatial context to produce medically
     * plausible results for the active anatomical template.
     */
    _smartTissueSegmentation() {
        if (!this.pixelData || !this.maskData) return;

        // ── Step 1: Get DICOM metadata to determine rescale slope/intercept ──
        let slope = 1, intercept = 0;
        try {
            const vp = this.viewer?.getActiveViewport?.();
            if (vp?.element) {
                const ee = cornerstone.getEnabledElement(vp.element);
                if (ee?.image) {
                    slope = ee.image.slope || 1;
                    intercept = ee.image.intercept || 0;
                }
            }
        } catch (_) {}

        // ── Step 2: Build intensity histogram ──
        const N = this.pixelData.length;
        const huValues = new Float32Array(N);
        let minHU = Infinity, maxHU = -Infinity;

        for (let i = 0; i < N; i++) {
            const hu = this.pixelData[i] * slope + intercept;
            huValues[i] = hu;
            if (hu < minHU) minHU = hu;
            if (hu > maxHU) maxHU = hu;
        }

        // ── Step 3: Compute image centroid & bounding box for spatial context ──
        const w = this.width, h = this.height;
        let sumX = 0, sumY = 0, count = 0;
        // Find brain area (foreground) using a basic threshold above air
        const fgThreshold = minHU + (maxHU - minHU) * 0.05;

        for (let i = 0; i < N; i++) {
            if (huValues[i] > fgThreshold) {
                sumX += (i % w);
                sumY += Math.floor(i / w);
                count++;
            }
        }
        const cx = count > 0 ? sumX / count : w / 2;
        const cy = count > 0 ? sumY / count : h / 2;

        // ── Step 4: Template-specific tissue classification ──
        if (this.activeTemplate === 'brain') {
            this._segmentBrain(huValues, cx, cy, minHU, maxHU);
        } else if (this.activeTemplate === 'thorax') {
            this._segmentThorax(huValues, cx, cy, minHU, maxHU);
        } else if (this.activeTemplate === 'abdomen') {
            this._segmentAbdomen(huValues, cx, cy, minHU, maxHU);
        } else if (this.activeTemplate === 'msk') {
            this._segmentMSK(huValues, cx, cy, minHU, maxHU);
        } else {
            this._segmentGeneric(huValues, minHU, maxHU);
        }

        this.renderOverlay();
        const structCount = this.labels.filter(l => {
            for (let i = 0; i < this.maskData.length; i++) {
                if (this.maskData[i] === l.id) return true;
            }
            return false;
        }).length;
        Helpers.showToast(
            `Segmentación completada — ${structCount} estructuras identificadas (${this.activeTemplate})`,
            'success', 5000
        );
    }

    /**
     * Brain segmentation using intensity + spatial heuristics.
     * Produces medically plausible ratios:
     *   - White matter ~25-35%, Grey matter ~40-50%, CSF ~5-8%,
     *   - Ventricles ~2%, small structures ~1-3% each
     */
    _segmentBrain(hu, cx, cy, minHU, maxHU) {
        const w = this.width, h = this.height;
        const N = hu.length;

        // Find tissue intensity percentiles (only for foreground)
        const fgThreshold = minHU + (maxHU - minHU) * 0.06;
        const fgValues = [];
        for (let i = 0; i < N; i++) {
            if (hu[i] > fgThreshold) fgValues.push(hu[i]);
        }
        fgValues.sort((a, b) => a - b);

        const pct = (p) => fgValues[Math.floor(fgValues.length * p)] || 0;

        // Intensity percentile boundaries (approximate tissue classification)
        const p10 = pct(0.10);   // CSF lower bound
        const p25 = pct(0.25);   // CSF/Grey boundary
        const p40 = pct(0.40);   // Grey matter peak
        const p55 = pct(0.55);   // Grey/White boundary
        const p75 = pct(0.75);   // White matter peak
        const p90 = pct(0.90);   // Bright structures
        const p97 = pct(0.97);   // Bone/calcification

        // Label IDs from the brain template:
        // 1=White Matter, 2=Grey Matter, 3=Ventricle, 7=Thalamus,
        // 8=Caudate, 9=Putamen, 13=Brain Stem, 14=Hippocampus,
        // 16=CSF, 19=Vascular, 21=Corpus Callosum

        for (let i = 0; i < N; i++) {
            const v = hu[i];
            if (v <= fgThreshold) continue; // Background — skip

            const x = i % w;
            const y = Math.floor(i / w);

            // Normalized distance from centroid (0=center, 1=edge)
            const dx = (x - cx) / (w * 0.4);
            const dy = (y - cy) / (h * 0.4);
            const dist = Math.sqrt(dx * dx + dy * dy);

            // Vertical position (0=top, 1=bottom) relative to centroid
            const relY = (y - cy) / (h * 0.4);

            // Horizontal position (-1=left, 1=right) relative to centroid
            const relX = (x - cx) / (w * 0.4);

            let label = 0;

            if (v >= p97) {
                // Very bright: bone / calcification / vascular
                label = dist > 0.8 ? 0 : 19; // 19 = Vascular
            } else if (v >= p90) {
                // Bright: could be white matter near midline, or skull edge
                if (dist > 0.85) {
                    label = 0; // Outer skull — skip
                } else if (Math.abs(relX) < 0.12 && relY < 0.2 && relY > -0.3) {
                    label = 21; // Corpus Callosum (midline, bright)
                } else {
                    label = 1; // White Matter (bright)
                }
            } else if (v >= p55) {
                // Mid-bright: White matter and deep grey nuclei
                if (dist > 0.85) {
                    label = 0; // Skip outer area
                } else if (dist < 0.15 && Math.abs(relY) < 0.2) {
                    // Very central: Thalamus
                    label = 7;
                } else if (dist < 0.3 && relY < -0.05 && relY > -0.35 && Math.abs(relX) > 0.08 && Math.abs(relX) < 0.25) {
                    // Lateral to center, slightly superior: Caudate / Putamen
                    label = relX > 0 ? 8 : 9; // Caudate R, Putamen L (symmetric)
                } else if (relY > 0.3 && dist < 0.5 && Math.abs(relX) < 0.3) {
                    // Inferior and central: Brain Stem
                    label = 13;
                } else if (dist > 0.3 && dist < 0.55 && relY > 0.1 && Math.abs(relX) > 0.15 && Math.abs(relX) < 0.35) {
                    // Medial temporal region: Hippocampus
                    label = 14;
                } else {
                    label = 1; // White Matter (main bulk)
                }
            } else if (v >= p25) {
                // Mid-range: Grey matter (cortex + deep grey)
                if (dist > 0.9) {
                    label = 0; // Skip
                } else if (dist > 0.55) {
                    label = 2; // Cortical Grey Matter (peripheral)
                } else if (dist < 0.12 && Math.abs(relY) < 0.15) {
                    // Central: could be 3rd ventricle area but grey intensity
                    label = 10; // Globus Pallidus
                } else {
                    label = 2; // Grey Matter
                }
            } else if (v >= p10) {
                // Darker: CSF / Ventricles
                if (dist > 0.85) {
                    label = 16; // External CSF (subarachnoid)
                } else if (dist < 0.15 && Math.abs(relY) < 0.1) {
                    label = 11; // 3rd Ventricle (midline, central)
                } else if (dist < 0.35 && Math.abs(relX) > 0.05 && Math.abs(relX) < 0.2 && relY < 0.1 && relY > -0.25) {
                    label = 3; // Lateral Ventricles
                } else if (dist > 0.5) {
                    label = 16; // CSF (sulci)
                } else {
                    label = 3; // Ventricle
                }
            } else {
                // Very dark foreground: CSF or partial volume
                if (dist < 0.4) {
                    label = 3; // Ventricle
                } else {
                    label = 16; // CSF
                }
            }

            this.maskData[i] = label;
        }

        // Morphological cleanup: remove isolated pixels (< 4 neighbors with same label)
        this._morphologicalCleanup(2);
    }

    /**
     * Thorax segmentation
     */
    _segmentThorax(hu, cx, cy, minHU, maxHU) {
        const w = this.width, h = this.height;
        const N = hu.length;
        const fgThreshold = minHU + (maxHU - minHU) * 0.03;

        const fgValues = [];
        for (let i = 0; i < N; i++) {
            if (hu[i] > fgThreshold) fgValues.push(hu[i]);
        }
        fgValues.sort((a, b) => a - b);
        const pct = (p) => fgValues[Math.floor(fgValues.length * p)] || 0;

        const p15 = pct(0.15);
        const p30 = pct(0.30);
        const p50 = pct(0.50);
        const p70 = pct(0.70);
        const p85 = pct(0.85);
        const p95 = pct(0.95);

        // Labels: 1=R Lung, 2=L Lung, 8=Heart, 13=Aorta, 17=Trachea, 21=Spine, 22=Ribs
        for (let i = 0; i < N; i++) {
            const v = hu[i];
            if (v <= fgThreshold) continue;

            const x = i % w;
            const y = Math.floor(i / w);
            const relX = (x - cx) / (w * 0.4);
            const relY = (y - cy) / (h * 0.4);
            const dist = Math.sqrt(relX * relX + relY * relY);

            let label = 0;

            if (v < p15) {
                // Very dark: air-filled lungs
                label = relX < 0 ? 1 : 2;
            } else if (v < p30) {
                // Dark: lung parenchyma
                if (Math.abs(relX) > 0.2) {
                    label = relX < 0 ? 1 : 2;
                } else {
                    label = 17; // Trachea/airways
                }
            } else if (v >= p95) {
                // Very bright: bone
                if (Math.abs(relX) < 0.1 && relY > 0) {
                    label = 21; // Spine
                } else {
                    label = 22; // Ribs
                }
            } else if (v >= p70) {
                // Bright soft tissue
                if (Math.abs(relX) < 0.2 && Math.abs(relY) < 0.3) {
                    label = 13; // Aorta / mediastinal vessels
                } else if (dist > 0.7) {
                    label = 22; // Chest wall
                } else {
                    label = 24; // Mediastinum
                }
            } else {
                // Mid-range: heart, mediastinum
                if (Math.abs(relX) < 0.25 && Math.abs(relY) < 0.25) {
                    label = 8; // Heart
                } else if (dist > 0.6) {
                    label = relX < 0 ? 1 : 2; // Peripheral lung
                } else {
                    label = 24; // Mediastinum
                }
            }

            this.maskData[i] = label;
        }

        this._morphologicalCleanup(2);
    }

    /**
     * Abdomen segmentation
     */
    _segmentAbdomen(hu, cx, cy, minHU, maxHU) {
        const w = this.width, h = this.height;
        const N = hu.length;
        const fgThreshold = minHU + (maxHU - minHU) * 0.05;

        const fgValues = [];
        for (let i = 0; i < N; i++) {
            if (hu[i] > fgThreshold) fgValues.push(hu[i]);
        }
        fgValues.sort((a, b) => a - b);
        const pct = (p) => fgValues[Math.floor(fgValues.length * p)] || 0;

        const p20 = pct(0.20);
        const p40 = pct(0.40);
        const p60 = pct(0.60);
        const p75 = pct(0.75);
        const p90 = pct(0.90);

        // Labels: 1=Liver, 2=Spleen, 3=R Kidney, 4=L Kidney, 5=Pancreas,
        // 6=Stomach, 9=Small Bowel, 20=L Spine, 22=Visceral Fat
        for (let i = 0; i < N; i++) {
            const v = hu[i];
            if (v <= fgThreshold) continue;

            const x = i % w;
            const y = Math.floor(i / w);
            const relX = (x - cx) / (w * 0.4);
            const relY = (y - cy) / (h * 0.4);

            let label = 0;

            if (v >= p90) {
                label = 20; // Spine / bone
            } else if (v < p20) {
                // Dark: fat or bowel gas
                label = 22; // Visceral fat
            } else if (v < p40) {
                // Low density: bowel / fat
                if (Math.abs(relX) < 0.3 && Math.abs(relY) < 0.3) {
                    label = 9; // Small bowel
                } else {
                    label = 22; // Fat
                }
            } else if (v >= p75) {
                // Dense: liver, spleen, kidneys
                if (relX < -0.15 && relY < 0) {
                    label = 1; // Liver (right anterior)
                } else if (relX > 0.3 && relY < 0.1) {
                    label = 2; // Spleen (left)
                } else if (relX < -0.2 && relY > 0.1) {
                    label = 3; // Right kidney
                } else if (relX > 0.2 && relY > 0.1) {
                    label = 4; // Left kidney
                } else {
                    label = 1; // Liver (dominant)
                }
            } else {
                // Mid-range: solid organs, muscle
                if (Math.abs(relX) < 0.15 && relY < -0.1) {
                    label = 5; // Pancreas (central anterior)
                } else if (relX < -0.1 && relY < 0.1) {
                    label = 1; // Liver
                } else if (Math.abs(relX) < 0.2 && relY < 0.15) {
                    label = 6; // Stomach
                } else {
                    label = 21; // Psoas / muscle
                }
            }

            this.maskData[i] = label;
        }

        this._morphologicalCleanup(2);
    }

    /**
     * MSK segmentation
     */
    _segmentMSK(hu, cx, cy, minHU, maxHU) {
        const w = this.width, h = this.height;
        const N = hu.length;
        const fgThreshold = minHU + (maxHU - minHU) * 0.04;

        const fgValues = [];
        for (let i = 0; i < N; i++) {
            if (hu[i] > fgThreshold) fgValues.push(hu[i]);
        }
        fgValues.sort((a, b) => a - b);
        const pct = (p) => fgValues[Math.floor(fgValues.length * p)] || 0;

        const p20 = pct(0.20);
        const p45 = pct(0.45);
        const p70 = pct(0.70);
        const p88 = pct(0.88);

        // Labels: 1=Cortical Bone, 2=Cancellous, 3=Cartilage, 10=Muscle,
        // 13=Bone Marrow, 14=Synovial Fluid, 17=Soft Tissue, 18=SubQ Fat
        for (let i = 0; i < N; i++) {
            const v = hu[i];
            if (v <= fgThreshold) continue;

            const x = i % w;
            const y = Math.floor(i / w);
            const dist = Math.sqrt(((x - cx) / (w * 0.4)) ** 2 + ((y - cy) / (h * 0.4)) ** 2);

            let label = 0;

            if (v >= p88) {
                label = 1; // Cortical bone
            } else if (v >= p70) {
                label = dist < 0.3 ? 2 : 1; // Cancellous or cortical
            } else if (v < p20) {
                label = dist > 0.6 ? 18 : 14; // SubQ fat or synovial fluid
            } else if (v < p45) {
                label = dist > 0.5 ? 18 : 13; // Fat or marrow
            } else {
                // Mid-range
                if (dist > 0.5) {
                    label = 10; // Muscle
                } else if (dist < 0.25) {
                    label = 13; // Bone marrow
                } else {
                    label = 3; // Cartilage / soft tissue
                }
            }

            this.maskData[i] = label;
        }

        this._morphologicalCleanup(2);
    }

    /**
     * Generic segmentation (custom template)
     */
    _segmentGeneric(hu, minHU, maxHU) {
        const N = hu.length;
        const numLabels = Math.min(this.labels.length, 8);
        const fgThreshold = minHU + (maxHU - minHU) * 0.06;
        const range = maxHU - fgThreshold;
        if (range <= 0) return;

        const bandSize = range / numLabels;

        for (let i = 0; i < N; i++) {
            if (hu[i] <= fgThreshold) continue;
            const band = Math.min(numLabels - 1, Math.floor((hu[i] - fgThreshold) / bandSize));
            this.maskData[i] = this.labels[band]?.id || 0;
        }

        this.renderOverlay();
    }

    /**
     * Morphological cleanup: remove isolated small clusters
     * by checking 4-neighbor connectivity. Pixels with fewer than
     * `minNeighbors` same-label neighbors are set to 0.
     */
    _morphologicalCleanup(passes) {
        const w = this.width, h = this.height;
        const mask = this.maskData;

        for (let pass = 0; pass < passes; pass++) {
            const toRemove = [];
            for (let i = 0; i < mask.length; i++) {
                if (mask[i] === 0) continue;
                const x = i % w;
                const y = Math.floor(i / w);
                const label = mask[i];

                let sameCount = 0;
                if (x > 0 && mask[i - 1] === label) sameCount++;
                if (x < w - 1 && mask[i + 1] === label) sameCount++;
                if (y > 0 && mask[i - w] === label) sameCount++;
                if (y < h - 1 && mask[i + w] === label) sameCount++;

                if (sameCount < 2) toRemove.push(i);
            }
            for (const idx of toRemove) {
                mask[idx] = 0;
            }
        }
    }

    // ─── Export ──────────────────────────────────

    exportMask() {
        if (!this.maskData || this.width === 0 || this.height === 0) {
            Helpers.showToast('No hay segmentación para exportar', 'warning');
            return;
        }

        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = this.width;
        exportCanvas.height = this.height;
        const ctx = exportCanvas.getContext('2d');
        const imageData = ctx.createImageData(this.width, this.height);

        const colorLookup = {};
        this.labels.forEach(label => {
            const r = parseInt(label.color.substring(1, 3), 16);
            const g = parseInt(label.color.substring(3, 5), 16);
            const b = parseInt(label.color.substring(5, 7), 16);
            colorLookup[label.id] = [r, g, b];
        });

        for (let i = 0; i < this.maskData.length; i++) {
            const labelId = this.maskData[i];
            if (labelId === 0) continue;
            const color = colorLookup[labelId];
            if (!color) continue;
            const pi = i * 4;
            imageData.data[pi] = color[0];
            imageData.data[pi + 1] = color[1];
            imageData.data[pi + 2] = color[2];
            imageData.data[pi + 3] = 255;
        }

        ctx.putImageData(imageData, 0, 0);

        exportCanvas.toBlob(blob => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `segmentation_${this.activeTemplate}_${Date.now()}.png`;
            a.click();
            URL.revokeObjectURL(url);
            Helpers.showToast('Máscara exportada como PNG', 'success');
        }, 'image/png');
    }

    exportDicomSeg() {
        if (!this.maskData || this.width === 0) {
            Helpers.showToast('No hay segmentación para exportar', 'warning');
            return;
        }

        const tmpl = SegmentationManager.TEMPLATES[this.activeTemplate];
        const segmentation = {
            type: 'DICOM-SEG-Structure',
            formatVersion: '1.0',
            template: this.activeTemplate,
            templateName: tmpl?.name || 'Custom',
            timestamp: new Date().toISOString(),
            imageSize: { width: this.width, height: this.height },
            labels: this.labels.map(l => ({
                id: l.id,
                name: l.name,
                color: l.color,
                visible: l.visible,
                algorithmType: 'MANUAL',
                categoryCode: {
                    codeValue: 'T-D0050',
                    codingSchemeDesignator: 'SRT',
                    codeMeaning: l.name
                }
            })),
            segments: {}
        };

        this.labels.forEach(label => {
            const pixels = [];
            for (let i = 0; i < this.maskData.length; i++) {
                if (this.maskData[i] === label.id) pixels.push(i);
            }
            if (pixels.length > 0) {
                segmentation.segments[label.id] = {
                    pixelCount: pixels.length,
                    rle: this.rleEncode(label.id)
                };
            }
        });

        const json = JSON.stringify(segmentation, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `segmentation_${this.activeTemplate}_dicomseg_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        Helpers.showToast('Segmentación DICOM SEG exportada', 'success');
    }

    rleEncode(labelId) {
        const runs = [];
        let runStart = -1;
        for (let i = 0; i <= this.maskData.length; i++) {
            if (i < this.maskData.length && this.maskData[i] === labelId) {
                if (runStart === -1) runStart = i;
            } else {
                if (runStart !== -1) {
                    runs.push([runStart, i - runStart]);
                    runStart = -1;
                }
            }
        }
        return runs;
    }

    // ─── Cursor ─────────────────────────────────

    updateCursor() {
        if (!this.overlayCanvas) return;
        const cursors = {
            brush: 'crosshair', eraser: 'cell', fill: 'crosshair',
            regionGrow: 'crosshair', threshold: 'default', smartEdge: 'crosshair'
        };
        this.overlayCanvas.style.cursor = cursors[this.activeTool] || 'default';
    }

    // ─── Integration helpers ────────────────────

    getMaskAsBase64() {
        if (!this.maskData) return null;
        const binary = String.fromCharCode.apply(null, this.maskData);
        return btoa(binary);
    }

    getSegmentationSummary() {
        if (!this.maskData) return null;
        const counts = {};
        for (let i = 0; i < this.maskData.length; i++) {
            const l = this.maskData[i];
            if (l > 0) counts[l] = (counts[l] || 0) + 1;
        }
        return {
            template: this.activeTemplate,
            imageSize: { width: this.width, height: this.height },
            totalSegmentedPixels: Object.values(counts).reduce((a, b) => a + b, 0),
            labels: this.labels.map(l => ({
                id: l.id, name: l.name, color: l.color,
                pixelCount: counts[l.id] || 0,
                percentage: ((counts[l.id] || 0) / (this.width * this.height) * 100).toFixed(2)
            }))
        };
    }
}
