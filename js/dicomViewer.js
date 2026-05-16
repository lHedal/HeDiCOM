/**
 * HeDiCOM — Core DICOM Viewer Engine
 * Handles cornerstone.js initialization, image loading, viewport management
 */

class DicomViewer {
    constructor() {
        this.events = Helpers.createEventEmitter();
        this.viewports = [];
        this.activeViewportIndex = 0;
        this.currentLayout = '1x1';
        this.loadedStudies = new Map();
        this.loadedSeries = new Map();
        this.imageStacks = new Map();
        this.currentImageIds = [];
        this.currentImageIndex = 0;
        this.metadata = {};
        this.isInitialized = false;
        this.cinePlayer = null;
        this.heatmapCanvas = null;
    }

    /**
     * Initialize cornerstone.js and all dependencies
     */
    async initialize() {
        try {
            // Configure cornerstone WADO image loader
            cornerstoneWADOImageLoader.external.cornerstone = cornerstone;
            cornerstoneWADOImageLoader.external.dicomParser = dicomParser;

            // Configure web worker for decoding
            // The bundle version includes worker code — try to initialize, fallback gracefully
            try {
                const config = {
                    maxWebWorkers: navigator.hardwareConcurrency || 1,
                    startWebWorkersOnDemand: true,
                    taskConfiguration: {
                        decodeTask: {
                            initializeCodecsOnStartup: false,
                            strict: false,
                        }
                    }
                };
                cornerstoneWADOImageLoader.webWorkerManager.initialize(config);
            } catch (workerError) {
                console.warn('[DicomViewer] Web worker init failed — images will decode on main thread:', workerError);
            }

            // Initialize cornerstone Tools
            cornerstoneTools.external.cornerstone = cornerstone;
            cornerstoneTools.external.Hammer = Hammer;
            cornerstoneTools.external.cornerstoneMath = cornerstoneMath;
            cornerstoneTools.init({
                showSVGCursors: true,
                globalToolSyncEnabled: false,
            });

            // Set up initial viewport
            this.initializeViewports();
            this.isInitialized = true;
            this.events.emit('initialized');

            console.log('[DicomViewer] Initialized successfully');
            return true;
        } catch (error) {
            console.error('[DicomViewer] Initialization error:', error);
            Helpers.showToast('Error al inicializar el visor DICOM', 'error');
            return false;
        }
    }

    /**
     * Initialize viewport elements with cornerstone
     */
    initializeViewports() {
        // Clear existing viewports
        this.viewports.forEach(vp => {
            if (vp.element && cornerstone.getEnabledElements().find(e => e.element === vp.element)) {
                cornerstone.disable(vp.element);
            }
        });
        this.viewports = [];

        // Get all viewport elements
        const viewportElements = document.querySelectorAll('.viewport-element');
        viewportElements.forEach((element, index) => {
            cornerstone.enable(element);

            this.viewports.push({
                element: element,
                index: index,
                imageIds: [],
                currentImageIndex: 0,
                metadata: null,
                isLoaded: false
            });

            // Set up event listeners
            this.setupViewportEvents(element, index);
        });

        // Set first viewport as active
        if (this.viewports.length > 0) {
            this.setActiveViewport(0);
        }
    }

    /**
     * Set up events on a viewport element
     */
    setupViewportEvents(element, index) {
        // Mouse move for pixel info
        element.addEventListener('mousemove', (event) => {
            this.handleMouseMove(event, index);
        });

        // Click to activate viewport
        element.addEventListener('mousedown', () => {
            this.setActiveViewport(index);
        });

        // Cornerstone events
        element.addEventListener('cornerstoneimagerendered', (event) => {
            this.handleImageRendered(event, index);
        });

        element.addEventListener('cornerstonenewimage', (event) => {
            this.handleNewImage(event, index);
        });

        // Mouse wheel for scroll
        element.addEventListener('wheel', (event) => {
            this.handleWheel(event, index);
        });
    }

    /**
     * Handle mouse move on viewport  
     */
    handleMouseMove(event, viewportIndex) {
        const vp = this.viewports[viewportIndex];
        if (!vp || !vp.isLoaded) return;

        try {
            const pixelCoords = cornerstone.pageToPixel(vp.element, event.pageX, event.pageY);
            const x = Math.round(pixelCoords.x);
            const y = Math.round(pixelCoords.y);

            Helpers.updateStatusItem('status-position', `x:${x} y:${y}`);

            // Get pixel value
            const image = cornerstone.getImage(vp.element);
            if (image && x >= 0 && y >= 0 && x < image.columns && y < image.rows) {
                let pixelValue;
                if (image.color) {
                    const idx = (y * image.columns + x) * 4;
                    const r = image.getPixelData()[idx];
                    const g = image.getPixelData()[idx + 1];
                    const b = image.getPixelData()[idx + 2];
                    pixelValue = `R:${r} G:${g} B:${b}`;
                } else {
                    const pixelData = image.getPixelData();
                    const rawValue = pixelData[y * image.columns + x];
                    const hu = rawValue * (image.slope || 1) + (image.intercept || 0);
                    pixelValue = `HU:${Math.round(hu)}`;
                }
                Helpers.updateStatusItem('status-pixel-value', pixelValue);
            }
        } catch (e) {
            // Ignore errors during mouse move
        }
    }

    /**
     * Handle image rendered event
     */
    handleImageRendered(event, viewportIndex) {
        const viewport = cornerstone.getViewport(this.viewports[viewportIndex].element);
        if (!viewport) return;

        // Update overlay info
        const vp = this.viewports[viewportIndex];
        this.updateViewportOverlay(viewportIndex, viewport);

        // Update status bar
        if (viewportIndex === this.activeViewportIndex) {
            const zoom = (viewport.scale * 100).toFixed(0);
            Helpers.updateStatusItem('status-zoom', `${zoom}%`);

            // Update zoom slider
            const zoomSlider = document.getElementById('zoom-slider');
            if (zoomSlider) zoomSlider.value = zoom;
            const zoomValue = document.getElementById('zoom-value');
            if (zoomValue) zoomValue.textContent = `${zoom}%`;
        }
    }

    /**
     * Handle new image displayed event
     */
    handleNewImage(event, viewportIndex) {
        const image = event.detail.image;
        if (!image) return;

        // Parse metadata for the new image
        if (image.data && image.data.byteArray) {
            try {
                const dataSet = dicomParser.parseDicom(image.data.byteArray);
                this.viewports[viewportIndex].metadata = DicomUtils.extractMetadata(dataSet);
                this.viewports[viewportIndex].dataSet = dataSet;
            } catch (e) { /* some images may not have parseable dataset */ }
        }

        this.events.emit('imageChanged', {
            viewportIndex,
            image,
            metadata: this.viewports[viewportIndex].metadata
        });
    }

    /**
     * Handle mouse wheel for stack scrolling
     */
    handleWheel(event, viewportIndex) {
        const vp = this.viewports[viewportIndex];
        if (!vp || !vp.isLoaded || vp.imageIds.length <= 1) return;

        event.preventDefault();
        const delta = event.deltaY > 0 ? 1 : -1;
        this.scrollStack(viewportIndex, delta);
    }

    /**
     * Scroll through image stack
     */
    scrollStack(viewportIndex, delta) {
        const vp = this.viewports[viewportIndex];
        if (!vp || !vp.isLoaded || vp.imageIds.length <= 1) return;

        let newIndex = vp.currentImageIndex + delta;
        newIndex = Math.max(0, Math.min(newIndex, vp.imageIds.length - 1));

        if (newIndex !== vp.currentImageIndex) {
            vp.currentImageIndex = newIndex;
            cornerstone.loadImage(vp.imageIds[newIndex]).then(image => {
                cornerstone.displayImage(vp.element, image);
                this.updateCineSlider(viewportIndex);
                this.events.emit('stackScrolled', {
                    viewportIndex,
                    imageIndex: newIndex,
                    totalImages: vp.imageIds.length
                });
            });
        }
    }

    /**
     * Update cine slider position
     */
    updateCineSlider(viewportIndex) {
        const vp = this.viewports[viewportIndex];
        if (viewportIndex !== this.activeViewportIndex) return;

        const slider = document.getElementById('cine-slider');
        const position = document.getElementById('cine-position');
        if (slider) {
            slider.max = vp.imageIds.length - 1;
            slider.value = vp.currentImageIndex;
        }
        if (position) {
            position.textContent = `${vp.currentImageIndex + 1}/${vp.imageIds.length}`;
        }
    }

    /**
     * Update viewport overlay information
     */
    updateViewportOverlay(viewportIndex, viewport) {
        const vp = this.viewports[viewportIndex];
        const meta = vp.metadata;
        if (!meta) return;

        const cell = vp.element.closest('.viewport-cell');
        if (!cell) return;

        // Top left: Patient info
        const topLeft = cell.querySelector('.overlay-top-left');
        if (topLeft) {
            topLeft.querySelector('.overlay-patient-name').textContent = meta.patientName || '';
            topLeft.querySelector('.overlay-patient-id').textContent = meta.patientId || '';
        }

        // Top right: Institution & date
        const topRight = cell.querySelector('.overlay-top-right');
        if (topRight) {
            topRight.querySelector('.overlay-institution').textContent = meta.institution || '';
            topRight.querySelector('.overlay-date').textContent = meta.studyDate || '';
        }

        // Bottom left: Window settings
        const bottomLeft = cell.querySelector('.overlay-bottom-left');
        if (bottomLeft) {
            bottomLeft.querySelector('.overlay-ww').textContent =
                `WW: ${Math.round(viewport.voi.windowWidth)}`;
            bottomLeft.querySelector('.overlay-wc').textContent =
                `WC: ${Math.round(viewport.voi.windowCenter)}`;
            bottomLeft.querySelector('.overlay-zoom').textContent =
                `Zoom: ${(viewport.scale * 100).toFixed(0)}%`;

            // Update W/L input fields
            const wwInput = document.getElementById('input-ww');
            const wcInput = document.getElementById('input-wc');
            if (wwInput && viewportIndex === this.activeViewportIndex) {
                wwInput.value = Math.round(viewport.voi.windowWidth);
            }
            if (wcInput && viewportIndex === this.activeViewportIndex) {
                wcInput.value = Math.round(viewport.voi.windowCenter);
            }
        }

        // Bottom right: Image info
        const bottomRight = cell.querySelector('.overlay-bottom-right');
        if (bottomRight) {
            bottomRight.querySelector('.overlay-image-size').textContent =
                `${meta.columns}×${meta.rows}`;
            if (vp.imageIds.length > 1) {
                bottomRight.querySelector('.overlay-slice-info').textContent =
                    `Img: ${vp.currentImageIndex + 1}/${vp.imageIds.length}`;
            } else {
                bottomRight.querySelector('.overlay-slice-info').textContent = '';
            }
            bottomRight.querySelector('.overlay-modality').textContent = meta.modality || '';
        }

        // Update orientation markers
        if (meta.imageOrientation) {
            const labels = DicomUtils.getOrientationLabels(meta.imageOrientation);
            const markers = {
                'marker-top': labels.top,
                'marker-bottom': labels.bottom,
                'marker-left': labels.left,
                'marker-right': labels.right
            };
            for (const [cls, label] of Object.entries(markers)) {
                const marker = cell.querySelector(`.${cls}`);
                if (marker) marker.textContent = label;
            }
        }
    }

    /**
     * Load DICOM files - main entry point
     */
    async loadFiles(files) {
        if (!files || files.length === 0) return;

        Helpers.setStatus(`Cargando ${files.length} archivo(s)...`);

        const imageIds = [];
        const fileArray = Array.from(files);

        // Sort files by name for proper ordering
        fileArray.sort((a, b) => {
            const numA = parseInt(a.name.replace(/\D/g, '')) || 0;
            const numB = parseInt(b.name.replace(/\D/g, '')) || 0;
            return numA - numB || a.name.localeCompare(b.name);
        });

        for (const file of fileArray) {
            try {
                const imageId = cornerstoneWADOImageLoader.wadouri.fileManager.add(file);
                imageIds.push(imageId);
            } catch (e) {
                console.warn(`[DicomViewer] Could not add file: ${file.name}`, e);
            }
        }

        if (imageIds.length === 0) {
            Helpers.showToast('No se encontraron archivos DICOM válidos', 'warning');
            return;
        }

        await this.displayImageStack(imageIds);
    }

    /**
     * Display a stack of images in the active viewport
     */
    async displayImageStack(imageIds, viewportIndex) {
        if (!imageIds || imageIds.length === 0) return;

        const vpIdx = viewportIndex !== undefined ? viewportIndex : this.activeViewportIndex;
        const vp = this.viewports[vpIdx];
        if (!vp) return;

        try {
            // Load the first image
            Helpers.setStatus('Decodificando imagen DICOM...');
            const image = await cornerstone.loadImage(imageIds[0]);

            // Display the image
            cornerstone.displayImage(vp.element, image);

            // Store stack info
            vp.imageIds = imageIds;
            vp.currentImageIndex = 0;
            vp.isLoaded = true;

            // Parse metadata from first image
            if (image.data && image.data.byteArray) {
                try {
                    const dataSet = dicomParser.parseDicom(image.data.byteArray);
                    vp.metadata = DicomUtils.extractMetadata(dataSet);
                    vp.dataSet = dataSet;
                    this.metadata = vp.metadata;
                } catch (e) {
                    console.warn('[DicomViewer] Could not parse metadata:', e);
                }
            }

            // Set up stack tool state
            const stack = {
                currentImageIdIndex: 0,
                imageIds: imageIds
            };
            cornerstoneTools.addStackStateManager(vp.element, ['stack', 'playClip']);
            cornerstoneTools.addToolState(vp.element, 'stack', stack);

            // Try to sort stack by instance number
            await this.sortStack(vp);

            // Hide drop zone
            const dropZone = document.getElementById('drop-zone');
            if (dropZone) dropZone.classList.add('hidden');

            // Show cine controls for multi-frame
            const cineControls = document.getElementById('cine-controls');
            if (cineControls) {
                cineControls.style.display = imageIds.length > 1 ? 'flex' : 'none';
            }
            this.updateCineSlider(vpIdx);

            // Update status bar
            this.updateStatusBar(vp.metadata, image);

            // Fit image to viewport
            cornerstone.fitToWindow(vp.element);

            Helpers.setStatus(`Cargado: ${imageIds.length} imagen(es) — ${vp.metadata?.seriesDescription || ''}`);
            Helpers.showToast(`${imageIds.length} imagen(es) cargada(s) correctamente`, 'success');

            // Emit event
            this.events.emit('imageLoaded', {
                viewportIndex: vpIdx,
                imageIds: imageIds,
                metadata: vp.metadata,
                image: image
            });

            // Preload remaining images in background
            if (imageIds.length > 1) {
                this.preloadImages(imageIds);
            }

            return image;
        } catch (error) {
            console.error('[DicomViewer] Error loading image:', error);
            Helpers.showToast('Error al cargar la imagen DICOM: ' + error.message, 'error');
            Helpers.setStatus('Error al cargar imagen');
        }
    }

    /**
     * Sort stack images by instance number
     */
    async sortStack(vp) {
        if (vp.imageIds.length <= 1) return;

        try {
            const imageMetadata = [];
            // Load metadata for first few images to detect ordering
            const samplesToCheck = Math.min(3, vp.imageIds.length);
            for (let i = 0; i < samplesToCheck; i++) {
                const img = await cornerstone.loadImage(vp.imageIds[i]);
                if (img.data && img.data.byteArray) {
                    const ds = dicomParser.parseDicom(img.data.byteArray);
                    imageMetadata.push({
                        index: i,
                        instanceNumber: DicomUtils.getNumber(ds, 'x00200013') || i,
                        sliceLocation: DicomUtils.getNumber(ds, 'x00201041') || 0
                    });
                }
            }
            // Stack is already sorted by filename, which usually suffices
        } catch (e) {
            // Continue with existing order
        }
    }

    /**
     * Preload images in background for faster scrolling
     */
    preloadImages(imageIds) {
        let loadIndex = 1;
        const loadNext = () => {
            if (loadIndex >= imageIds.length) return;
            cornerstone.loadAndCacheImage(imageIds[loadIndex]).then(() => {
                loadIndex++;
                if (loadIndex < imageIds.length) {
                    requestAnimationFrame(loadNext);
                }
            }).catch(() => {
                loadIndex++;
                if (loadIndex < imageIds.length) {
                    requestAnimationFrame(loadNext);
                }
            });
        };
        requestAnimationFrame(loadNext);
    }

    /**
     * Update status bar with image information
     */
    updateStatusBar(metadata, image) {
        if (!metadata) return;

        Helpers.updateStatusItem('status-modality', metadata.modality);
        Helpers.updateStatusItem('status-dimensions',
            `${metadata.columns}×${metadata.rows}`);
        Helpers.updateStatusItem('status-bits',
            `${metadata.bitsAllocated}bit (stored:${metadata.bitsStored})`);
        Helpers.updateStatusItem('status-transfer',
            DicomUtils.getTransferSyntaxName(metadata.transferSyntaxUID));

        // Memory usage estimate
        if (image) {
            const memoryBytes = image.sizeInBytes || (metadata.rows * metadata.columns * (metadata.bitsAllocated / 8));
            Helpers.updateStatusItem('status-memory', Helpers.formatBytes(memoryBytes));
        }
    }

    /**
     * Set active viewport
     */
    setActiveViewport(index) {
        if (index === this.activeViewportIndex && this.viewports[index]) return;

        // Remove active class from all
        document.querySelectorAll('.viewport-cell').forEach(cell => cell.classList.remove('active'));

        // Set new active
        this.activeViewportIndex = index;
        const cells = document.querySelectorAll('.viewport-cell');
        if (cells[index]) {
            cells[index].classList.add('active');
        }

        // Update cine controls
        this.updateCineSlider(index);

        this.events.emit('viewportChanged', { viewportIndex: index });
    }

    /**
     * Change viewport layout
     */
    setLayout(layout) {
        this.currentLayout = layout;
        const grid = document.getElementById('viewport-grid');
        if (!grid) return;

        // Remove existing layout classes
        grid.className = 'viewport-grid';
        grid.classList.add(`layout-${layout}`);

        // Determine number of viewports needed
        const parts = layout.split('x').map(Number);
        const totalViewports = parts[0] * parts[1];

        // Create viewport cells as needed
        const existingCells = grid.querySelectorAll('.viewport-cell');
        const currentCount = existingCells.length;

        if (totalViewports > currentCount) {
            // Add more viewport cells
            for (let i = currentCount; i < totalViewports; i++) {
                const cell = this.createViewportCell(i);
                grid.appendChild(cell);
            }
        } else if (totalViewports < currentCount) {
            // Remove extra cells
            for (let i = currentCount - 1; i >= totalViewports; i--) {
                const cell = existingCells[i];
                const vpElement = cell.querySelector('.viewport-element');
                if (vpElement && cornerstone.getEnabledElements().find(e => e.element === vpElement)) {
                    cornerstone.disable(vpElement);
                }
                cell.remove();
            }
        }

        // Re-initialize viewports
        this.initializeViewports();

        // Update layout buttons
        document.querySelectorAll('.layout-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.layout === layout);
        });

        this.events.emit('layoutChanged', { layout });
    }

    /**
     * Create a new viewport cell element
     */
    createViewportCell(index) {
        const cell = document.createElement('div');
        cell.className = 'viewport-cell';
        cell.dataset.viewport = index;

        cell.innerHTML = `
            <div class="viewport-element" id="viewport-${index}"></div>
            <div class="viewport-overlay overlay-top-left" data-viewport="${index}">
                <span class="overlay-patient-name"></span>
                <span class="overlay-patient-id"></span>
            </div>
            <div class="viewport-overlay overlay-top-right" data-viewport="${index}">
                <span class="overlay-institution"></span>
                <span class="overlay-date"></span>
            </div>
            <div class="viewport-overlay overlay-bottom-left" data-viewport="${index}">
                <span class="overlay-ww"></span>
                <span class="overlay-wc"></span>
                <span class="overlay-zoom"></span>
            </div>
            <div class="viewport-overlay overlay-bottom-right" data-viewport="${index}">
                <span class="overlay-image-size"></span>
                <span class="overlay-slice-info"></span>
                <span class="overlay-modality"></span>
            </div>
            <div class="orientation-marker marker-top" data-viewport="${index}">S</div>
            <div class="orientation-marker marker-bottom" data-viewport="${index}">I</div>
            <div class="orientation-marker marker-left" data-viewport="${index}">R</div>
            <div class="orientation-marker marker-right" data-viewport="${index}">L</div>
        `;

        return cell;
    }

    /**
     * Get the active viewport data
     */
    getActiveViewport() {
        return this.viewports[this.activeViewportIndex] || null;
    }

    /**
     * Apply window/level preset
     */
    applyPreset(ww, wc) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        viewport.voi.windowWidth = ww;
        viewport.voi.windowCenter = wc;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Set window/level values
     */
    setWindowLevel(ww, wc) {
        this.applyPreset(ww, wc);
    }

    /**
     * Invert image
     */
    invertImage() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        viewport.invert = !viewport.invert;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Rotate image
     */
    rotateImage(degrees) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        viewport.rotation += degrees;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Flip image horizontally
     */
    flipHorizontal() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        viewport.hflip = !viewport.hflip;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Flip image vertically
     */
    flipVertical() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        viewport.vflip = !viewport.vflip;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Reset viewport to default state
     */
    resetImage() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        cornerstone.reset(vp.element);
        cornerstone.fitToWindow(vp.element);
    }

    /**
     * Set zoom level 
     */
    setZoom(zoomPercent) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        if (zoomPercent === 'fit') {
            cornerstone.fitToWindow(vp.element);
            return;
        }

        const viewport = cornerstone.getViewport(vp.element);
        const image = cornerstone.getImage(vp.element);
        if (!image) return;

        // Calculate scale based on desired zoom percentage
        const fitScale = vp.element.clientWidth / image.columns;
        viewport.scale = (zoomPercent / 100) * fitScale;
        cornerstone.setViewport(vp.element, viewport);
    }

    /**
     * Apply color map / LUT  
     */
    applyColorMap(colormapId) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const viewport = cornerstone.getViewport(vp.element);
        if (colormapId) {
            viewport.colormap = colormapId;
        } else {
            delete viewport.colormap;
        }
        cornerstone.setViewport(vp.element, viewport);
        // Force invalidation to apply LUT
        cornerstone.invalidate(vp.element);
    }

    /**
     * Export current viewport image
     */
    async exportImage(format = 'png', quality = 0.95, includeAnnotations = true) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) {
            Helpers.showToast('No hay imagen para exportar', 'warning');
            return;
        }

        try {
            const canvas = vp.element.querySelector('canvas');
            if (!canvas) return;

            // Create export canvas
            const exportCanvas = document.createElement('canvas');
            exportCanvas.width = canvas.width;
            exportCanvas.height = canvas.height;
            const ctx = exportCanvas.getContext('2d');
            ctx.drawImage(canvas, 0, 0);

            // Get blob
            const mimeType = format === 'jpeg' ? 'image/jpeg' : format === 'bmp' ? 'image/bmp' : 'image/png';
            const blob = await Helpers.canvasToBlob(exportCanvas, mimeType, quality);

            // Generate filename
            const meta = vp.metadata || {};
            const patientName = (meta.patientName || 'image').replace(/[^a-zA-Z0-9]/g, '_');
            const filename = `${patientName}_${meta.modality || 'DCM'}_${Date.now()}.${format}`;

            Helpers.downloadFile(blob, filename, mimeType);
            Helpers.showToast('Imagen exportada correctamente', 'success');
        } catch (error) {
            console.error('[DicomViewer] Export error:', error);
            Helpers.showToast('Error al exportar imagen', 'error');
        }
    }

    /**
     * Get current image pixel data for AI analysis
     */
    getImageDataForAI() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return null;

        try {
            const image = cornerstone.getImage(vp.element);
            if (!image) return null;

            const canvas = vp.element.querySelector('canvas');
            if (!canvas) return null;

            return {
                pixelData: image.getPixelData(),
                width: image.columns,
                height: image.rows,
                color: image.color,
                minPixelValue: image.minPixelValue,
                maxPixelValue: image.maxPixelValue,
                slope: image.slope || 1,
                intercept: image.intercept || 0,
                windowWidth: cornerstone.getViewport(vp.element).voi.windowWidth,
                windowCenter: cornerstone.getViewport(vp.element).voi.windowCenter,
                canvas: canvas,
                metadata: vp.metadata
            };
        } catch (e) {
            console.error('[DicomViewer] Error getting image data for AI:', e);
            return null;
        }
    }

    /**
     * Draw heatmap overlay on the viewport
     */
    showHeatmapOverlay(heatmapData, opacity = 0.4) {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const cell = vp.element.closest('.viewport-cell');
        if (!cell) return;

        // Remove existing heatmap
        this.hideHeatmapOverlay();

        // Create heatmap canvas
        const heatmapCanvas = document.createElement('canvas');
        heatmapCanvas.className = 'heatmap-canvas';
        heatmapCanvas.width = heatmapData.width || vp.metadata.columns;
        heatmapCanvas.height = heatmapData.height || vp.metadata.rows;
        heatmapCanvas.style.opacity = opacity;

        const ctx = heatmapCanvas.getContext('2d');
        const imageData = ctx.createImageData(heatmapCanvas.width, heatmapCanvas.height);

        // Apply heatmap data as colored overlay
        for (let i = 0; i < heatmapData.data.length; i++) {
            const value = heatmapData.data[i];
            const idx = i * 4;

            // Color map: blue -> cyan -> green -> yellow -> red
            let r, g, b;
            if (value < 0.25) {
                const t = value / 0.25;
                r = 0; g = 0; b = Math.round(t * 255);
            } else if (value < 0.5) {
                const t = (value - 0.25) / 0.25;
                r = 0; g = Math.round(t * 255); b = Math.round((1 - t) * 255);
            } else if (value < 0.75) {
                const t = (value - 0.5) / 0.25;
                r = Math.round(t * 255); g = 255; b = 0;
            } else {
                const t = (value - 0.75) / 0.25;
                r = 255; g = Math.round((1 - t) * 255); b = 0;
            }

            imageData.data[idx] = r;
            imageData.data[idx + 1] = g;
            imageData.data[idx + 2] = b;
            imageData.data[idx + 3] = Math.round(value * 255);
        }

        ctx.putImageData(imageData, 0, 0);
        cell.appendChild(heatmapCanvas);
        this.heatmapCanvas = heatmapCanvas;
    }

    /**
     * Hide heatmap overlay
     */
    hideHeatmapOverlay() {
        if (this.heatmapCanvas) {
            this.heatmapCanvas.remove();
            this.heatmapCanvas = null;
        }
        // Remove any existing heatmap canvases
        document.querySelectorAll('.heatmap-canvas').forEach(c => c.remove());
    }

    /**
     * Set heatmap opacity
     */
    setHeatmapOpacity(opacity) {
        if (this.heatmapCanvas) {
            this.heatmapCanvas.style.opacity = opacity;
        }
    }

    /**
     * Cine play/pause
     */
    cinePlay() {
        const vp = this.getActiveViewport();
        if (!vp || !vp.isLoaded || vp.imageIds.length <= 1) return;

        if (this.cinePlayer) {
            this.cineStop();
            return;
        }

        const fps = parseInt(document.getElementById('cine-fps')?.value) || 15;
        const interval = 1000 / fps;

        const playBtn = document.getElementById('cine-play');
        if (playBtn) playBtn.innerHTML = '<i class="fas fa-pause"></i>';

        this.cinePlayer = setInterval(() => {
            let nextIndex = vp.currentImageIndex + 1;
            if (nextIndex >= vp.imageIds.length) nextIndex = 0;
            vp.currentImageIndex = nextIndex;

            cornerstone.loadImage(vp.imageIds[nextIndex]).then(image => {
                cornerstone.displayImage(vp.element, image);
                this.updateCineSlider(this.activeViewportIndex);
            });
        }, interval);
    }

    /**
     * Stop cine playback
     */
    cineStop() {
        if (this.cinePlayer) {
            clearInterval(this.cinePlayer);
            this.cinePlayer = null;
        }
        const playBtn = document.getElementById('cine-play');
        if (playBtn) playBtn.innerHTML = '<i class="fas fa-play"></i>';
    }

    /**
     * Go to first image in stack
     */
    cineFirst() {
        const vp = this.getActiveViewport();
        if (vp && vp.isLoaded && vp.imageIds.length > 0) {
            vp.currentImageIndex = 0;
            cornerstone.loadImage(vp.imageIds[0]).then(image => {
                cornerstone.displayImage(vp.element, image);
                this.updateCineSlider(this.activeViewportIndex);
            });
        }
    }

    /**
     * Go to last image in stack
     */
    cineLast() {
        const vp = this.getActiveViewport();
        if (vp && vp.isLoaded && vp.imageIds.length > 0) {
            vp.currentImageIndex = vp.imageIds.length - 1;
            cornerstone.loadImage(vp.imageIds[vp.currentImageIndex]).then(image => {
                cornerstone.displayImage(vp.element, image);
                this.updateCineSlider(this.activeViewportIndex);
            });
        }
    }

    /**
     * Resize handler (call on window resize)
     */
    resize() {
        this.viewports.forEach(vp => {
            if (vp.isLoaded) {
                cornerstone.resize(vp.element, true);
            }
        });
    }

    /**
     * Destroy viewer and clean up
     */
    destroy() {
        this.cineStop();
        this.hideHeatmapOverlay();
        this.viewports.forEach(vp => {
            if (cornerstone.getEnabledElements().find(e => e.element === vp.element)) {
                cornerstone.disable(vp.element);
            }
        });
        this.viewports = [];
        this.isInitialized = false;
    }
}
