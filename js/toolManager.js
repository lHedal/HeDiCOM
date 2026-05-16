/**
 * HeDiCOM — Tool Manager
 * Manages cornerstone tools: measurements, annotations, manipulation
 */

class ToolManager {
    constructor(viewer) {
        this.viewer = viewer;
        this.events = Helpers.createEventEmitter();
        this.activeTool = 'Wwwc';
        this.measurements = [];
        this.measurementIdCounter = 0;
        this.isInitialized = false;
    }

    /**
     * Initialize all cornerstone tools
     */
    initialize() {
        try {
            // Register all tools
            const tools = [
                // Manipulation tools
                { tool: cornerstoneTools.WwwcTool, name: 'Wwwc' },
                { tool: cornerstoneTools.PanTool, name: 'Pan' },
                { tool: cornerstoneTools.ZoomTool, name: 'Zoom' },
                { tool: cornerstoneTools.ZoomMouseWheelTool, name: 'ZoomMouseWheel' },
                { tool: cornerstoneTools.StackScrollTool, name: 'StackScroll' },
                { tool: cornerstoneTools.StackScrollMouseWheelTool, name: 'StackScrollMouseWheel' },
                { tool: cornerstoneTools.MagnifyTool, name: 'Magnify' },

                // Measurement tools
                { tool: cornerstoneTools.LengthTool, name: 'Length' },
                { tool: cornerstoneTools.AngleTool, name: 'Angle' },
                { tool: cornerstoneTools.EllipticalRoiTool, name: 'EllipticalRoi' },
                { tool: cornerstoneTools.RectangleRoiTool, name: 'RectangleRoi' },
                { tool: cornerstoneTools.FreehandRoiTool, name: 'FreehandRoi' },
                { tool: cornerstoneTools.ProbeTool, name: 'Probe' },
                { tool: cornerstoneTools.CobbAngleTool, name: 'CobbAngle' },
                { tool: cornerstoneTools.BidirectionalTool, name: 'Bidirectional' },

                // Annotation tools
                { tool: cornerstoneTools.ArrowAnnotateTool, name: 'ArrowAnnotate' },
                { tool: cornerstoneTools.TextMarkerTool, name: 'TextMarker', config: {
                    markers: ['F5', 'F4', 'F3', 'F2', 'F1'],
                    current: 'F5',
                    ascending: true,
                    loop: true
                }},
                { tool: cornerstoneTools.EraserTool, name: 'Eraser' },
            ];

            tools.forEach(({ tool, name, config }) => {
                if (tool) {
                    try {
                        if (config) {
                            cornerstoneTools.addTool(tool, config);
                        } else {
                            cornerstoneTools.addTool(tool);
                        }
                    } catch (e) {
                        console.warn(`[ToolManager] Could not add tool: ${name}`, e);
                    }
                }
            });

            // Set default active tool
            this.activateTool('Wwwc');

            // Enable mouse wheel scrolling by default
            try {
                cornerstoneTools.setToolActive('StackScrollMouseWheel', { mouseButtonMask: 0 });
            } catch (e) { /* not critical */ }

            // Intercept measurement events
            this.setupMeasurementTracking();

            this.isInitialized = true;
            console.log('[ToolManager] Initialized with all tools');
        } catch (error) {
            console.error('[ToolManager] Initialization error:', error);
        }
    }

    /**
     * Activate a tool
     */
    activateTool(toolName) {
        try {
            // Deactivate current tool (set to enabled passive)
            if (this.activeTool) {
                try {
                    cornerstoneTools.setToolPassive(this.activeTool);
                } catch (e) { /* ignore */ }
            }

            // Activate new tool - left mouse button
            cornerstoneTools.setToolActive(toolName, { mouseButtonMask: 1 });

            this.activeTool = toolName;

            // Update toolbar UI
            document.querySelectorAll('.tool-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.tool === toolName);
            });

            // Show status
            const toolNames = {
                'Wwwc': 'Ventana/Nivel',
                'Pan': 'Desplazar',
                'Zoom': 'Zoom',
                'StackScroll': 'Scroll de Serie',
                'Magnify': 'Lupa',
                'Length': 'Medición de Distancia',
                'Angle': 'Medición de Ángulo',
                'EllipticalRoi': 'ROI Elíptico',
                'RectangleRoi': 'ROI Rectangular',
                'FreehandRoi': 'ROI Libre',
                'Probe': 'Sonda de Píxel',
                'ArrowAnnotate': 'Flecha con Anotación',
                'TextMarker': 'Marcador de Texto',
                'CobbAngle': 'Ángulo de Cobb',
                'Bidirectional': 'Medición Bidireccional'
            };

            Helpers.setStatus(`Herramienta activa: ${toolNames[toolName] || toolName}`);

            this.events.emit('toolActivated', { toolName });
        } catch (error) {
            console.error(`[ToolManager] Error activating tool ${toolName}:`, error);
        }
    }

    /**
     * Setup measurement tracking
     */
    setupMeasurementTracking() {
        // Listen for measurement completed events
        const measurementTools = [
            'Length', 'Angle', 'EllipticalRoi', 'RectangleRoi',
            'FreehandRoi', 'Probe', 'ArrowAnnotate', 'CobbAngle', 'Bidirectional'
        ];

        // Poll for measurement changes (more reliable than events)
        setInterval(() => {
            this.updateMeasurementsFromTools();
        }, 1000);
    }

    /**
     * Update measurements from cornerstone tool state
     */
    updateMeasurementsFromTools() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const measurements = [];
        const toolNames = [
            'Length', 'Angle', 'EllipticalRoi', 'RectangleRoi',
            'FreehandRoi', 'Probe', 'ArrowAnnotate', 'CobbAngle', 'Bidirectional'
        ];

        toolNames.forEach(toolName => {
            try {
                const toolState = cornerstoneTools.getToolState(vp.element, toolName);
                if (toolState && toolState.data) {
                    toolState.data.forEach((data, index) => {
                        if (data.visible !== false) {
                            measurements.push(this.formatMeasurement(toolName, data, index));
                        }
                    });
                }
            } catch (e) { /* tool may not have state */ }
        });

        this.measurements = measurements;
        this.events.emit('measurementsUpdated', { measurements });
    }

    /**
     * Format a measurement for display
     */
    formatMeasurement(toolName, data, index) {
        const result = {
            id: `${toolName}_${index}`,
            tool: toolName,
            index: index,
            icon: 'fa-ruler',
            label: '',
            value: '',
            unit: ''
        };

        switch (toolName) {
            case 'Length':
                result.icon = 'fa-ruler';
                result.label = 'Distancia';
                result.value = data.length ? `${data.length.toFixed(2)}` : '—';
                result.unit = 'mm';
                break;
            case 'Angle':
                result.icon = 'fa-drafting-compass';
                result.label = 'Ángulo';
                result.value = data.rpiAngle !== undefined ? `${data.rpiAngle.toFixed(1)}` : '—';
                result.unit = '°';
                break;
            case 'EllipticalRoi':
                result.icon = 'fa-circle';
                result.label = 'ROI Elíptico';
                if (data.cachedStats) {
                    result.value = `μ:${data.cachedStats.mean?.toFixed(1) || '—'} σ:${data.cachedStats.stdDev?.toFixed(1) || '—'}`;
                    result.unit = 'HU';
                }
                break;
            case 'RectangleRoi':
                result.icon = 'fa-vector-square';
                result.label = 'ROI Rectangular';
                if (data.cachedStats) {
                    result.value = `μ:${data.cachedStats.mean?.toFixed(1) || '—'} σ:${data.cachedStats.stdDev?.toFixed(1) || '—'}`;
                    result.unit = 'HU';
                }
                break;
            case 'FreehandRoi':
                result.icon = 'fa-draw-polygon';
                result.label = 'ROI Libre';
                if (data.cachedStats) {
                    result.value = `μ:${data.cachedStats.mean?.toFixed(1) || '—'}`;
                    result.unit = 'HU';
                }
                break;
            case 'Probe':
                result.icon = 'fa-crosshairs';
                result.label = 'Sonda';
                result.value = data.cachedStats ? `${data.cachedStats.mean?.toFixed(1) || 0}` : '—';
                result.unit = 'HU';
                break;
            case 'ArrowAnnotate':
                result.icon = 'fa-arrow-right';
                result.label = 'Anotación';
                result.value = data.text || 'Sin texto';
                result.unit = '';
                break;
            case 'CobbAngle':
                result.icon = 'fa-drafting-compass';
                result.label = 'Ángulo Cobb';
                result.value = data.rpiAngle !== undefined ? `${data.rpiAngle.toFixed(1)}` : '—';
                result.unit = '°';
                break;
            case 'Bidirectional':
                result.icon = 'fa-arrows-alt';
                result.label = 'Bidireccional';
                result.value = data.longestDiameter ? 
                    `${data.longestDiameter.toFixed(1)}×${data.shortestDiameter?.toFixed(1) || '—'}` : '—';
                result.unit = 'mm';
                break;
        }

        return result;
    }

    /**
     * Delete a specific measurement
     */
    deleteMeasurement(toolName, index) {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        try {
            const toolState = cornerstoneTools.getToolState(vp.element, toolName);
            if (toolState && toolState.data && toolState.data[index]) {
                toolState.data.splice(index, 1);
                cornerstone.updateImage(vp.element);
                this.updateMeasurementsFromTools();
                Helpers.showToast('Medición eliminada', 'info');
            }
        } catch (e) {
            console.error('[ToolManager] Error deleting measurement:', e);
        }
    }

    /**
     * Clear all measurements and annotations
     */
    clearAll() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const toolNames = [
            'Length', 'Angle', 'EllipticalRoi', 'RectangleRoi',
            'FreehandRoi', 'Probe', 'ArrowAnnotate', 'CobbAngle',
            'Bidirectional', 'TextMarker'
        ];

        toolNames.forEach(toolName => {
            try {
                const toolState = cornerstoneTools.getToolState(vp.element, toolName);
                if (toolState && toolState.data) {
                    toolState.data.length = 0;
                }
            } catch (e) { /* ignore */ }
        });

        cornerstone.updateImage(vp.element);
        this.measurements = [];
        this.events.emit('measurementsUpdated', { measurements: [] });
        Helpers.showToast('Todas las mediciones y anotaciones eliminadas', 'info');
    }

    /**
     * Export measurements as JSON
     */
    exportMeasurements() {
        if (this.measurements.length === 0) {
            Helpers.showToast('No hay mediciones para exportar', 'warning');
            return;
        }

        const meta = this.viewer.metadata || {};
        const exportData = {
            exportDate: new Date().toISOString(),
            patient: {
                name: meta.patientName,
                id: meta.patientId,
                birthDate: meta.patientBirthDate,
                sex: meta.patientSex
            },
            study: {
                date: meta.studyDate,
                description: meta.studyDescription,
                modality: meta.modality
            },
            measurements: this.measurements.map(m => ({
                type: m.tool,
                label: m.label,
                value: m.value,
                unit: m.unit
            }))
        };

        const json = JSON.stringify(exportData, null, 2);
        const filename = `mediciones_${meta.patientName?.replace(/[^a-zA-Z0-9]/g, '_') || 'patient'}_${Date.now()}.json`;
        Helpers.downloadFile(json, filename, 'application/json');
        Helpers.showToast('Mediciones exportadas correctamente', 'success');
    }

    /**
     * Get all current measurements
     */
    getMeasurements() {
        return this.measurements;
    }
}
