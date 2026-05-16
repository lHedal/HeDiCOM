/**
 * DICOM Viewer Pro — Panel Manager
 * Manages UI panels: left panel, right panel, metadata, tabs
 */

class PanelManager {
    constructor(viewer, toolManager) {
        this.viewer = viewer;
        this.toolManager = toolManager;
        this.events = Helpers.createEventEmitter();
        this.panels = {
            left: true,
            right: true,
            ai: false
        };
        this.currentSeries = [];
    }

    /**
     * Initialize panel event handlers
     */
    initialize() {
        this.setupPanelToggles();
        this.setupTabs();
        this.setupViewerIntegration();
        console.log('[PanelManager] Initialized');
    }

    /**
     * Setup panel toggle buttons
     */
    setupPanelToggles() {
        // Left panel toggle
        const toggleLeft = document.getElementById('btn-toggle-left');
        if (toggleLeft) {
            toggleLeft.addEventListener('click', () => this.togglePanel('left'));
        }

        // Right panel toggle
        const toggleRight = document.getElementById('btn-toggle-right');
        if (toggleRight) {
            toggleRight.addEventListener('click', () => this.togglePanel('right'));
        }
    }

    /**
     * Toggle panel visibility
     */
    togglePanel(panelName) {
        this.panels[panelName] = !this.panels[panelName];

        const panelMap = {
            'left': 'left-panel',
            'right': 'right-panel',
            'ai': 'ai-panel'
        };

        const panel = document.getElementById(panelMap[panelName]);
        if (panel) {
            if (panelName === 'ai') {
                panel.classList.toggle('open', this.panels[panelName]);
            } else {
                panel.classList.toggle('collapsed', !this.panels[panelName]);
            }
        }

        // Resize viewports after panel toggle
        setTimeout(() => {
            this.viewer.resize();
        }, 300);
    }

    /**
     * Setup tab switching
     */
    setupTabs() {
        // Right panel tabs
        document.querySelectorAll('.panel-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const tabId = tab.dataset.tab;

                // Update tab active state
                tab.closest('.panel-tabs').querySelectorAll('.panel-tab')
                    .forEach(t => t.classList.remove('active'));
                tab.classList.add('active');

                // Update tab content
                const panel = tab.closest('.panel');
                panel.querySelectorAll('.tab-content').forEach(content => {
                    content.classList.toggle('active', content.id === tabId);
                });
            });
        });

        // PACS modal tabs
        document.querySelectorAll('.pacs-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const tabId = tab.dataset.pacsTab;

                document.querySelectorAll('.pacs-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');

                document.querySelectorAll('.pacs-tab-content').forEach(content => {
                    content.classList.remove('active');
                });
                document.getElementById(`pacs-${tabId}-tab`)?.classList.add('active');
            });
        });
    }

    /**
     * Setup viewer integration events
     */
    setupViewerIntegration() {
        // Update panels when image is loaded
        this.viewer.events.on('imageLoaded', (data) => {
            this.updatePatientInfo(data.metadata);
            this.updateStudyInfo(data.metadata);
            this.addSeries(data);
        });

        // Update measurements list
        this.toolManager.events.on('measurementsUpdated', (data) => {
            this.updateMeasurementsList(data.measurements);
        });
    }

    /**
     * Update patient info panel
     */
    updatePatientInfo(metadata) {
        if (!metadata) return;

        const container = document.getElementById('patient-info');
        if (!container) return;

        container.innerHTML = `
            <div class="info-row">
                <span class="info-label">Nombre:</span>
                <span class="info-value" id="patient-name">${metadata.patientName || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">ID:</span>
                <span class="info-value" id="patient-id">${metadata.patientId || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Nacimiento:</span>
                <span class="info-value" id="patient-birth">${metadata.patientBirthDate || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Sexo:</span>
                <span class="info-value" id="patient-sex">${metadata.patientSex || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Edad:</span>
                <span class="info-value">${metadata.patientAge || '—'}</span>
            </div>
        `;
    }

    /**
     * Update study info panel
     */
    updateStudyInfo(metadata) {
        if (!metadata) return;

        const container = document.getElementById('study-info');
        if (!container) return;

        container.innerHTML = `
            <div class="info-row">
                <span class="info-label">Fecha:</span>
                <span class="info-value">${metadata.studyDate || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Descripción:</span>
                <span class="info-value">${metadata.studyDescription || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Modalidad:</span>
                <span class="info-value">${metadata.modality || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Parte:</span>
                <span class="info-value">${metadata.bodyPart || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Acceso:</span>
                <span class="info-value">${metadata.accessionNumber || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Referente:</span>
                <span class="info-value">${metadata.referringPhysician || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Protocolo:</span>
                <span class="info-value">${metadata.protocolName || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Institución:</span>
                <span class="info-value">${metadata.institution || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Fabricante:</span>
                <span class="info-value">${metadata.manufacturer || '—'}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Modelo:</span>
                <span class="info-value">${metadata.modelName || '—'}</span>
            </div>
        `;
    }

    /**
     * Add a series to the series list
     */
    addSeries(data) {
        const meta = data.metadata;
        if (!meta) return;

        const seriesList = document.getElementById('series-list');
        if (!seriesList) return;

        // Check if this series already exists
        const seriesUID = meta.seriesInstanceUID;
        const existing = this.currentSeries.find(s => s.uid === seriesUID);
        if (existing) return;

        // Remove placeholder if present
        const placeholder = seriesList.querySelector('.info-placeholder');
        if (placeholder) placeholder.remove();

        // Create series item
        const seriesItem = document.createElement('div');
        seriesItem.className = 'series-item active';
        seriesItem.dataset.seriesUid = seriesUID;

        // Generate thumbnail
        const thumbnailHtml = this.generateThumbnail(data);

        seriesItem.innerHTML = `
            <div class="series-thumbnail">
                ${thumbnailHtml}
            </div>
            <div class="series-info">
                <div class="series-desc">${meta.seriesDescription || meta.modality || 'Serie'}</div>
                <div class="series-detail">${data.imageIds.length} imagen(es) · ${meta.modality}</div>
                <div class="series-detail">Serie #${meta.seriesNumber}</div>
            </div>
        `;

        seriesItem.addEventListener('click', () => {
            // Deactivate all series
            seriesList.querySelectorAll('.series-item').forEach(s => s.classList.remove('active'));
            seriesItem.classList.add('active');

            // Load this series into active viewport
            this.viewer.displayImageStack(data.imageIds);
        });

        seriesList.appendChild(seriesItem);

        this.currentSeries.push({
            uid: seriesUID,
            metadata: meta,
            imageIds: data.imageIds
        });

        // Update series count
        const countEl = document.getElementById('series-count');
        if (countEl) countEl.textContent = this.currentSeries.length;
    }

    /**
     * Generate a thumbnail for a series
     */
    generateThumbnail(data) {
        try {
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.isLoaded) {
                const canvas = vp.element.querySelector('canvas');
                if (canvas) {
                    const thumbCanvas = document.createElement('canvas');
                    thumbCanvas.width = 48;
                    thumbCanvas.height = 48;
                    const ctx = thumbCanvas.getContext('2d');
                    ctx.drawImage(canvas, 0, 0, 48, 48);
                    return `<canvas width="48" height="48" style="background-image:url(${thumbCanvas.toDataURL()});background-size:cover"></canvas>`;
                }
            }
        } catch (e) { /* ignore */ }

        return `<i class="fas fa-x-ray"></i>`;
    }

    /**
     * Update measurements list in the panel
     */
    updateMeasurementsList(measurements) {
        const container = document.getElementById('measurements-list');
        if (!container) return;

        if (!measurements || measurements.length === 0) {
            container.innerHTML = `
                <div class="info-placeholder">
                    <i class="fas fa-ruler"></i>
                    <p>Sin mediciones. Use las herramientas de medición para agregar.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = measurements.map(m => `
            <div class="measurement-item" data-tool="${m.tool}" data-index="${m.index}">
                <div class="measurement-info">
                    <span class="measurement-icon"><i class="fas ${m.icon}"></i></span>
                    <span class="measurement-label">${m.label}</span>
                </div>
                <span class="measurement-value">${m.value} ${m.unit}</span>
                <button class="measurement-delete" data-tool="${m.tool}" data-index="${m.index}">
                    <i class="fas fa-times"></i>
                </button>
            </div>
        `).join('');

        // Add delete handlers
        container.querySelectorAll('.measurement-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toolManager.deleteMeasurement(btn.dataset.tool, parseInt(btn.dataset.index));
            });
        });
    }

    /**
     * Show DICOM metadata modal
     */
    showMetadataModal() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.dataSet) {
            Helpers.showToast('No hay metadatos disponibles. Cargue una imagen DICOM primero.', 'warning');
            return;
        }

        const tags = DicomUtils.getAllTags(vp.dataSet);
        const tbody = document.getElementById('metadata-body');
        if (!tbody) return;

        tbody.innerHTML = tags.map(tag => `
            <tr>
                <td>${tag.tag}</td>
                <td>${tag.name}</td>
                <td>${tag.vr}</td>
                <td title="${this.escapeHtml(tag.value)}">${this.escapeHtml(tag.value)}</td>
            </tr>
        `).join('');

        // Setup search
        const searchInput = document.getElementById('metadata-search');
        if (searchInput) {
            searchInput.value = '';
            searchInput.oninput = () => {
                const query = searchInput.value.toLowerCase();
                tbody.querySelectorAll('tr').forEach(row => {
                    const text = row.textContent.toLowerCase();
                    row.style.display = text.includes(query) ? '' : 'none';
                });
            };
        }

        this.showModal('metadata-modal');
    }

    /**
     * Show export modal with preview
     */
    showExportModal() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) {
            Helpers.showToast('No hay imagen para exportar', 'warning');
            return;
        }

        // Create preview
        const previewCanvas = document.getElementById('export-preview-canvas');
        if (previewCanvas) {
            const sourceCanvas = vp.element.querySelector('canvas');
            if (sourceCanvas) {
                const ctx = previewCanvas.getContext('2d');
                previewCanvas.width = 250;
                previewCanvas.height = 250;
                ctx.drawImage(sourceCanvas, 0, 0, 250, 250);
            }
        }

        this.showModal('export-modal');
    }

    /**
     * Show a modal
     */
    showModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'flex';

            // Close on overlay click
            modal.addEventListener('click', (e) => {
                if (e.target === modal) this.hideModal(modalId);
            });
        }
    }

    /**
     * Hide a modal
     */
    hideModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) modal.style.display = 'none';
    }

    /**
     * Escape HTML special characters
     */
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Export metadata as CSV
     */
    exportMetadata() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.dataSet) {
            Helpers.showToast('No hay metadatos para exportar', 'warning');
            return;
        }

        const tags = DicomUtils.getAllTags(vp.dataSet);
        const csv = 'Tag,Nombre,VR,Valor\n' +
            tags.map(t => `"${t.tag}","${t.name}","${t.vr}","${t.value.replace(/"/g, '""')}"`).join('\n');

        const meta = vp.metadata || {};
        const filename = `metadata_${meta.patientName?.replace(/[^a-zA-Z0-9]/g, '_') || 'dicom'}_${Date.now()}.csv`;
        Helpers.downloadFile(csv, filename, 'text/csv');
        Helpers.showToast('Metadatos exportados correctamente', 'success');
    }
}
