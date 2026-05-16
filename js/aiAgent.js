/**
 * HeDiCOM — AI Agent
 * Intelligent radiology analysis agent with chat interface,
 * automated findings detection, heatmap generation, and report creation
 */

class AIAgent {
    constructor(viewer) {
        this.viewer = viewer;
        this.events = Helpers.createEventEmitter();
        this.config = {
            mode: 'demo', // demo | local | remote | onnx
            serviceUrl: 'http://localhost:8000/api/v1',
            activeModel: 'chest_xray',
            confidenceThreshold: 0.5,
            autoAnalyze: true,
            showHeatmap: true,
            heatmapOpacity: 0.4
        };
        this.isOpen = false;
        this.isAnalyzing = false;
        this.currentFindings = [];
        this.chatHistory = [];
        this.lastAnalysis = null;
        this.onnxSession = null;
    }

    /**
     * Initialize AI Agent
     */
    initialize() {
        this.loadConfig();
        this.setupEventHandlers();
        this.setupViewerIntegration();
        console.log('[AIAgent] Initialized in', this.config.mode, 'mode');
    }

    /**
     * Load AI configuration
     */
    loadConfig() {
        try {
            const saved = localStorage.getItem('dicom_ai_config');
            if (saved) {
                this.config = { ...this.config, ...JSON.parse(saved) };
            }
        } catch (e) { /* use defaults */ }
    }

    /**
     * Save configuration
     */
    saveConfig() {
        localStorage.setItem('dicom_ai_config', JSON.stringify(this.config));
    }

    /**
     * Setup event handlers
     */
    setupEventHandlers() {
        // Chat input
        const chatInput = document.getElementById('ai-chat-input');
        const sendBtn = document.getElementById('ai-send-btn');

        if (chatInput) {
            chatInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    this.handleUserMessage(chatInput.value.trim());
                    chatInput.value = '';
                }
            });
        }

        if (sendBtn) {
            sendBtn.addEventListener('click', () => {
                if (chatInput) {
                    this.handleUserMessage(chatInput.value.trim());
                    chatInput.value = '';
                }
            });
        }

        // Quick action buttons
        document.querySelectorAll('.ai-quick-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.handleQuickAction(btn.dataset.action);
            });
        });

        // Re-analyze button
        const reanalyzeBtn = document.getElementById('ai-reanalyze-btn');
        if (reanalyzeBtn) {
            reanalyzeBtn.addEventListener('click', () => this.analyzeCurrentImage());
        }

        // Heatmap toggle
        const heatmapToggle = document.getElementById('ai-heatmap-toggle');
        if (heatmapToggle) {
            heatmapToggle.addEventListener('change', (e) => {
                this.config.showHeatmap = e.target.checked;
                if (e.target.checked && this.lastAnalysis) {
                    this.showHeatmap(this.lastAnalysis.heatmap);
                } else {
                    this.viewer.hideHeatmapOverlay();
                }
            });
        }

        // Heatmap opacity
        const opacitySlider = document.getElementById('ai-heatmap-opacity');
        if (opacitySlider) {
            opacitySlider.addEventListener('input', (e) => {
                const opacity = e.target.value / 100;
                this.config.heatmapOpacity = opacity;
                this.viewer.setHeatmapOpacity(opacity);
                document.getElementById('ai-heatmap-opacity-value').textContent = `${e.target.value}%`;
            });
        }

        // AI config panel
        const configBtn = document.getElementById('ai-settings-btn');
        if (configBtn) {
            configBtn.addEventListener('click', () => {
                document.getElementById('ai-config-overlay').style.display = 'flex';
            });
        }

        const configCancel = document.getElementById('ai-config-cancel');
        if (configCancel) {
            configCancel.addEventListener('click', () => {
                document.getElementById('ai-config-overlay').style.display = 'none';
            });
        }

        const configSave = document.getElementById('ai-config-save');
        if (configSave) {
            configSave.addEventListener('click', () => this.saveAIConfig());
        }

        // Confidence threshold slider
        const confSlider = document.getElementById('ai-confidence-threshold');
        if (confSlider) {
            confSlider.addEventListener('input', (e) => {
                document.getElementById('ai-confidence-value').textContent = `${e.target.value}%`;
            });
        }

        // Report buttons
        document.getElementById('ai-copy-report')?.addEventListener('click', () => this.copyReport());
        document.getElementById('ai-export-report')?.addEventListener('click', () => this.exportReport());

        // Close button
        document.getElementById('ai-close-btn')?.addEventListener('click', () => this.toggle());
    }

    /**
     * Setup viewer integration
     */
    setupViewerIntegration() {
        this.viewer.events.on('imageLoaded', (data) => {
            if (this.config.autoAnalyze && this.isOpen) {
                setTimeout(() => this.analyzeCurrentImage(), 500);
            }
        });
    }

    /**
     * Toggle AI panel
     */
    toggle() {
        this.isOpen = !this.isOpen;
        const panel = document.getElementById('ai-panel');
        if (panel) {
            panel.classList.toggle('open', this.isOpen);
        }

        if (this.isOpen) {
            // Auto-analyze if image is loaded
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.isLoaded && this.config.autoAnalyze && !this.lastAnalysis) {
                setTimeout(() => this.analyzeCurrentImage(), 300);
            }
        }
    }

    /**
     * Handle user chat message
     */
    async handleUserMessage(message) {
        if (!message) return;

        // Add user message to chat
        this.addChatMessage('user', message);

        // Process the message
        this.showTypingIndicator();

        try {
            const response = await this.processMessage(message);
            this.hideTypingIndicator();
            this.addChatMessage('agent', response);
        } catch (error) {
            this.hideTypingIndicator();
            this.addChatMessage('agent', 'Lo siento, ocurrió un error al procesar tu consulta. Por favor intenta de nuevo.');
        }
    }

    /**
     * Process user message and generate AI response
     */
    async processMessage(message) {
        const lowerMsg = message.toLowerCase();
        const meta = this.viewer.getActiveViewport()?.metadata;

        // Check for specific intents
        if (lowerMsg.includes('anali') || lowerMsg.includes('examin') || lowerMsg.includes('revis')) {
            await this.analyzeCurrentImage();
            return this.generateAnalysisSummary();
        }

        if (lowerMsg.includes('reporte') || lowerMsg.includes('informe')) {
            return this.generateFullReport();
        }

        if (lowerMsg.includes('hallazgo') || lowerMsg.includes('finding') || lowerMsg.includes('resultado')) {
            return this.generateFindingsSummary();
        }

        if (lowerMsg.includes('normal') || lowerMsg.includes('patolog')) {
            return this.assessNormality();
        }

        if (lowerMsg.includes('comparar') || lowerMsg.includes('previo') || lowerMsg.includes('anterior')) {
            return 'La función de comparación con estudios previos requiere acceso al PACS. Configure la conexión PACS para habilitar la comparación temporal de estudios.';
        }

        if (lowerMsg.includes('calidad') || lowerMsg.includes('técnic')) {
            return this.assessImageQuality();
        }

        if (lowerMsg.includes('medir') || lowerMsg.includes('medición') || lowerMsg.includes('tamaño')) {
            return 'Para realizar mediciones, utilice las herramientas de medición en la barra de herramientas:\n' +
                   '• **Distancia** (D): Medir distancias en mm\n' +
                   '• **Ángulo** (A): Medir ángulos\n' +
                   '• **ROI**: Medir estadísticas de región (media, desviación estándar, área)';
        }

        if (lowerMsg.includes('heatmap') || lowerMsg.includes('mapa') || lowerMsg.includes('calor')) {
            if (this.lastAnalysis) {
                this.config.showHeatmap = !this.config.showHeatmap;
                if (this.config.showHeatmap) {
                    this.showHeatmap(this.lastAnalysis.heatmap);
                    return 'Mapa de calor activado. Las áreas en rojo indican mayor probabilidad de hallazgos patológicos.';
                } else {
                    this.viewer.hideHeatmapOverlay();
                    return 'Mapa de calor desactivado.';
                }
            }
            return 'No hay análisis disponible. Primero ejecute un análisis de la imagen.';
        }

        // Default: contextual response based on loaded image
        if (meta) {
            return this.generateContextualResponse(message, meta);
        }

        return 'No hay una imagen cargada actualmente. Por favor cargue una imagen DICOM para que pueda analizarla y responder sus preguntas.';
    }

    /**
     * Handle quick action buttons
     */
    handleQuickAction(action) {
        switch (action) {
            case 'analyze':
                this.handleUserMessage('Analizar la imagen actual');
                break;
            case 'report':
                this.handleUserMessage('Generar reporte radiológico completo');
                break;
            case 'findings':
                this.handleUserMessage('Listar todos los hallazgos detectados');
                break;
            case 'compare':
                this.handleUserMessage('Comparar con estudios previos');
                break;
        }
    }

    /**
     * Analyze current image
     */
    async analyzeCurrentImage() {
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) {
            this.addChatMessage('agent', 'No hay imagen cargada para analizar.');
            return null;
        }

        this.isAnalyzing = true;
        this.updateStatus('processing', 'Analizando imagen...');

        try {
            let analysis;

            switch (this.config.mode) {
                case 'local':
                case 'remote':
                    analysis = await this.analyzeRemote();
                    break;
                case 'onnx':
                    analysis = await this.analyzeONNX();
                    break;
                case 'demo':
                default:
                    analysis = await this.analyzeDemo();
                    break;
            }

            this.lastAnalysis = analysis;
            this.currentFindings = analysis.findings;

            // Display results
            this.displayAnalysisResults(analysis);

            // Show heatmap if enabled
            if (this.config.showHeatmap && analysis.heatmap) {
                this.showHeatmap(analysis.heatmap);
            }

            // Update AI badge
            const badge = document.getElementById('ai-badge');
            if (badge && analysis.findings.some(f => f.severity === 'high')) {
                badge.style.display = 'flex';
            }

            this.isAnalyzing = false;
            this.updateStatus('online', 'Análisis completado');

            this.events.emit('analysisComplete', analysis);
            return analysis;

        } catch (error) {
            this.isAnalyzing = false;
            this.updateStatus('online', 'Error en análisis');
            console.error('[AIAgent] Analysis error:', error);
            Helpers.showToast('Error en análisis IA', 'error');
            return null;
        }
    }

    /**
     * Demo analysis — simulates AI analysis based on DICOM metadata
     */
    async analyzeDemo() {
        const imageData = this.viewer.getImageDataForAI();
        if (!imageData) throw new Error('No image data available');

        const meta = imageData.metadata || {};

        // Simulate processing time
        await new Promise(resolve => setTimeout(resolve, 1500 + Math.random() * 1000));

        // Generate findings based on modality and body part
        const findings = this.generateDemoFindings(meta, imageData);
        const heatmap = this.generateDemoHeatmap(imageData.width, imageData.height, findings);

        return {
            timestamp: new Date().toISOString(),
            model: 'Demo Radiología v1.0',
            modality: meta.modality,
            bodyPart: meta.bodyPart,
            findings: findings,
            heatmap: heatmap,
            overallAssessment: this.calculateOverallAssessment(findings),
            processingTime: (1500 + Math.random() * 1000).toFixed(0) + 'ms',
            imageQuality: this.assessImageQualityScore(imageData)
        };
    }

    /**
     * Remote analysis — sends image to AI service
     */
    async analyzeRemote() {
        const imageData = this.viewer.getImageDataForAI();
        if (!imageData) throw new Error('No image data available');

        // Convert canvas to blob
        const canvas = imageData.canvas;
        const blob = await Helpers.canvasToBlob(canvas, 'image/png');

        const formData = new FormData();
        formData.append('image', blob, 'dicom_image.png');
        formData.append('modality', imageData.metadata?.modality || 'CR');
        formData.append('body_part', imageData.metadata?.bodyPart || 'CHEST');
        formData.append('window_width', imageData.windowWidth);
        formData.append('window_center', imageData.windowCenter);

        const endpoint = this.config.serviceUrl + '/analyze/' + this.config.activeModel;

        const response = await fetch(endpoint, {
            method: 'POST',
            body: formData,
            signal: AbortSignal.timeout(60000)
        });

        if (!response.ok) {
            throw new Error(`AI service error: ${response.status}`);
        }

        const result = await response.json();

        // Map remote response to our format
        return {
            timestamp: new Date().toISOString(),
            model: result.model || this.config.activeModel,
            modality: imageData.metadata?.modality,
            bodyPart: imageData.metadata?.bodyPart,
            findings: result.findings || [],
            heatmap: result.heatmap ? {
                data: new Float32Array(result.heatmap),
                width: result.heatmap_width || imageData.width,
                height: result.heatmap_height || imageData.height
            } : null,
            overallAssessment: result.assessment || 'N/A',
            processingTime: result.processing_time || 'N/A'
        };
    }

    /**
     * ONNX Runtime analysis — runs model in browser
     */
    async analyzeONNX() {
        // ONNX Runtime Web integration point
        // When a real model is available, load and run inference here:
        //
        // 1. Load ONNX model: this.onnxSession = await ort.InferenceSession.create('models/chest_xray.onnx');
        // 2. Preprocess image data to tensor
        // 3. Run inference: const results = await this.onnxSession.run(feeds);
        // 4. Post-process results into findings
        //
        // For now, fall back to demo mode
        console.log('[AIAgent] ONNX mode - falling back to demo (no model loaded)');
        return this.analyzeDemo();
    }

    /**
     * Generate demo findings based on image characteristics
     */
    generateDemoFindings(meta, imageData) {
        const modality = (meta.modality || 'CR').toUpperCase();
        const bodyPart = (meta.bodyPart || 'CHEST').toUpperCase();

        // Analyze pixel statistics to make findings somewhat realistic
        const pixelStats = this.computePixelStats(imageData);

        let findings = [];

        // Chest X-ray findings
        if (bodyPart.includes('CHEST') || modality === 'CR' || modality === 'DX') {
            findings = this.generateChestFindings(pixelStats, meta);
        }
        // CT Head findings
        else if (bodyPart.includes('HEAD') || bodyPart.includes('BRAIN')) {
            findings = this.generateCTHeadFindings(pixelStats, meta);
        }
        // Bone/Extremity findings
        else if (bodyPart.includes('EXTREM') || bodyPart.includes('HAND') ||
                 bodyPart.includes('FOOT') || bodyPart.includes('KNEE')) {
            findings = this.generateBoneFindings(pixelStats, meta);
        }
        // Abdomen findings
        else if (bodyPart.includes('ABDOMEN') || bodyPart.includes('PELVIS')) {
            findings = this.generateAbdomenFindings(pixelStats, meta);
        }
        // Default: general findings
        else {
            findings = this.generateChestFindings(pixelStats, meta);
        }

        // Filter by confidence threshold
        return findings.filter(f => f.confidence >= this.config.confidenceThreshold);
    }

    /**
     * Generate chest X-ray findings
     */
    generateChestFindings(stats, meta) {
        const findings = [];
        const seed = stats.mean + stats.stdDev;

        // Simulated intelligent findings based on pixel distribution
        if (stats.stdDev > 50) {
            findings.push({
                name: 'Silueta cardíaca',
                description: 'Silueta cardíaca dentro de límites normales. Índice cardiotorácico estimado < 0.5.',
                confidence: 0.89 + (Math.random() * 0.08),
                severity: 'normal',
                location: 'Mediastino central',
                region: { x: 0.35, y: 0.3, w: 0.3, h: 0.4 }
            });
        }

        if (stats.mean > 100) {
            findings.push({
                name: 'Campos pulmonares',
                description: 'Campos pulmonares de transparencia conservada. No se identifican opacidades ni infiltrados alveolares.',
                confidence: 0.85 + (Math.random() * 0.1),
                severity: 'normal',
                location: 'Campos pulmonares bilaterales',
                region: { x: 0.1, y: 0.15, w: 0.8, h: 0.55 }
            });
        }

        // Simulate some potential findings
        const r = (seed * 0.001) % 1;

        if (r > 0.3) {
            findings.push({
                name: 'Opacidad sutil basilar',
                description: 'Sutil aumento de densidad en base pulmonar derecha que podría corresponder a atelectasia subsegmentaria. Correlación clínica recomendada.',
                confidence: 0.62 + (Math.random() * 0.15),
                severity: r > 0.7 ? 'medium' : 'low',
                location: 'Base pulmonar derecha',
                region: { x: 0.55, y: 0.55, w: 0.25, h: 0.2 }
            });
        }

        if (r > 0.6) {
            findings.push({
                name: 'Ensanchamiento mediastínico',
                description: 'Mediastino superior discretamente ensanchado. Podría corresponder a ectasia aórtica o adenopatías. Se sugiere correlación con TC.',
                confidence: 0.55 + (Math.random() * 0.2),
                severity: 'medium',
                location: 'Mediastino superior',
                region: { x: 0.35, y: 0.1, w: 0.3, h: 0.25 }
            });
        }

        findings.push({
            name: 'Estructuras óseas',
            description: 'Estructuras óseas visualizadas sin lesiones líticas ni blásticas evidentes.',
            confidence: 0.82 + (Math.random() * 0.1),
            severity: 'normal',
            location: 'Parrilla costal y columna',
            region: { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }
        });

        findings.push({
            name: 'Senos costofrénicos',
            description: 'Senos costofrénicos libres bilateralmente. No se observa derrame pleural.',
            confidence: 0.91 + (Math.random() * 0.05),
            severity: 'normal',
            location: 'Senos costofrénicos',
            region: { x: 0.1, y: 0.65, w: 0.8, h: 0.15 }
        });

        return findings;
    }

    /**
     * Generate CT head findings
     */
    generateCTHeadFindings(stats, meta) {
        return [
            {
                name: 'Parénquima cerebral',
                description: 'Parénquima cerebral de densidad normal. No se identifican áreas de hemorragia aguda ni isquemia reciente.',
                confidence: 0.88,
                severity: 'normal',
                location: 'Parénquima cerebral bilateral',
                region: { x: 0.15, y: 0.15, w: 0.7, h: 0.6 }
            },
            {
                name: 'Sistema ventricular',
                description: 'Sistema ventricular de tamaño y morfología normal. No hay signos de hidrocefalia.',
                confidence: 0.92,
                severity: 'normal',
                location: 'Ventrículos laterales',
                region: { x: 0.3, y: 0.3, w: 0.4, h: 0.3 }
            },
            {
                name: 'Línea media',
                description: 'Línea media sin desviación. Estructuras de la línea media centradas.',
                confidence: 0.95,
                severity: 'normal',
                location: 'Línea media',
                region: { x: 0.45, y: 0.1, w: 0.1, h: 0.7 }
            },
            {
                name: 'Calota craneal',
                description: 'Calota craneal sin fracturas visibles.',
                confidence: 0.85,
                severity: 'normal',
                location: 'Calota craneal',
                region: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }
            }
        ];
    }

    /**
     * Generate bone findings
     */
    generateBoneFindings(stats, meta) {
        return [
            {
                name: 'Alineación ósea',
                description: 'Alineación ósea conservada. No se identifican líneas de fractura evidentes.',
                confidence: 0.82,
                severity: 'normal',
                location: 'Estructura ósea principal',
                region: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }
            },
            {
                name: 'Tejidos blandos',
                description: 'Tejidos blandos sin aumento de volumen significativo. No se observa edema marcado.',
                confidence: 0.78,
                severity: 'normal',
                location: 'Tejidos blandos periarticulares',
                region: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }
            },
            {
                name: 'Espacio articular',
                description: 'Espacios articulares conservados sin estrechamiento significativo.',
                confidence: 0.75,
                severity: 'normal',
                location: 'Articulación',
                region: { x: 0.3, y: 0.4, w: 0.4, h: 0.2 }
            }
        ];
    }

    /**
     * Generate abdomen findings
     */
    generateAbdomenFindings(stats, meta) {
        return [
            {
                name: 'Vísceras abdominales',
                description: 'Vísceras abdominales de tamaño y morfología normal para lo evaluable.',
                confidence: 0.80,
                severity: 'normal',
                location: 'Abdomen general',
                region: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }
            },
            {
                name: 'Distribución de gas',
                description: 'Distribución de gas intestinal sin niveles hidroaéreos patológicos.',
                confidence: 0.85,
                severity: 'normal',
                location: 'Marco colónico',
                region: { x: 0.15, y: 0.2, w: 0.7, h: 0.6 }
            }
        ];
    }

    /**
     * Compute basic pixel statistics
     */
    computePixelStats(imageData) {
        if (!imageData || !imageData.pixelData) {
            return { mean: 128, stdDev: 50, min: 0, max: 255 };
        }

        const data = imageData.pixelData;
        const len = Math.min(data.length, 100000); // Sample for performance
        let sum = 0, min = Infinity, max = -Infinity;

        for (let i = 0; i < len; i++) {
            const v = data[i];
            sum += v;
            if (v < min) min = v;
            if (v > max) max = v;
        }

        const mean = sum / len;
        let variance = 0;
        for (let i = 0; i < len; i++) {
            variance += (data[i] - mean) ** 2;
        }
        const stdDev = Math.sqrt(variance / len);

        return { mean, stdDev, min, max };
    }

    /**
     * Generate demo heatmap
     */
    generateDemoHeatmap(width, height, findings) {
        // Create a smaller heatmap and scale it
        const scale = 4;
        const mapW = Math.ceil(width / scale);
        const mapH = Math.ceil(height / scale);
        const data = new Float32Array(mapW * mapH);

        // Paint regions from findings
        findings.forEach(finding => {
            if (!finding.region) return;
            const r = finding.region;
            const intensity = finding.severity === 'high' ? 0.9 :
                             finding.severity === 'medium' ? 0.65 :
                             finding.severity === 'low' ? 0.4 : 0.15;

            const x1 = Math.floor(r.x * mapW);
            const y1 = Math.floor(r.y * mapH);
            const x2 = Math.floor((r.x + r.w) * mapW);
            const y2 = Math.floor((r.y + r.h) * mapH);
            const cx = (x1 + x2) / 2;
            const cy = (y1 + y2) / 2;
            const rx = (x2 - x1) / 2;
            const ry = (y2 - y1) / 2;

            for (let y = Math.max(0, y1); y < Math.min(mapH, y2); y++) {
                for (let x = Math.max(0, x1); x < Math.min(mapW, x2); x++) {
                    // Gaussian-like falloff from center
                    const dx = (x - cx) / rx;
                    const dy = (y - cy) / ry;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    const val = intensity * Math.exp(-dist * dist * 2);
                    const idx = y * mapW + x;
                    data[idx] = Math.max(data[idx], val);
                }
            }
        });

        return { data, width: mapW, height: mapH };
    }

    /**
     * Calculate overall assessment
     */
    calculateOverallAssessment(findings) {
        const hasHigh = findings.some(f => f.severity === 'high');
        const hasMedium = findings.some(f => f.severity === 'medium');
        const hasLow = findings.some(f => f.severity === 'low');

        if (hasHigh) return { level: 'critical', text: 'Hallazgos significativos detectados' };
        if (hasMedium) return { level: 'warning', text: 'Hallazgos menores que requieren atención' };
        if (hasLow) return { level: 'info', text: 'Hallazgos mínimos, mayormente normal' };
        return { level: 'normal', text: 'Sin hallazgos patológicos significativos' };
    }

    /**
     * Assess image quality
     */
    assessImageQualityScore(imageData) {
        const stats = this.computePixelStats(imageData);
        const dynamicRange = stats.max - stats.min;
        
        let score = 'Buena';
        if (dynamicRange < 100) score = 'Baja';
        else if (dynamicRange < 200) score = 'Aceptable';
        else if (dynamicRange > 1000) score = 'Excelente';

        return score;
    }

    /**
     * Display analysis results in the panel
     */
    displayAnalysisResults(analysis) {
        const section = document.getElementById('ai-analysis-section');
        if (section) section.style.display = 'block';

        // Summary cards
        const summaryEl = document.getElementById('ai-findings-summary');
        if (summaryEl) {
            const assessment = analysis.overallAssessment;
            const totalFindings = analysis.findings.length;
            const abnormal = analysis.findings.filter(f => f.severity !== 'normal').length;

            summaryEl.innerHTML = `
                <div class="ai-finding-card ${assessment.level === 'critical' ? 'critical' : assessment.level === 'warning' ? 'warning' : 'normal'}">
                    <div class="finding-card-value">${totalFindings}</div>
                    <div class="finding-card-label">Hallazgos</div>
                </div>
                <div class="ai-finding-card ${abnormal > 0 ? 'warning' : 'normal'}">
                    <div class="finding-card-value">${abnormal}</div>
                    <div class="finding-card-label">Anormales</div>
                </div>
                <div class="ai-finding-card">
                    <div class="finding-card-value" style="font-size:12px">${analysis.processingTime}</div>
                    <div class="finding-card-label">Tiempo</div>
                </div>
                <div class="ai-finding-card">
                    <div class="finding-card-value" style="font-size:12px">${analysis.imageQuality || 'N/A'}</div>
                    <div class="finding-card-label">Calidad</div>
                </div>
            `;
        }

        // Findings list
        const listEl = document.getElementById('ai-findings-list');
        if (listEl) {
            listEl.innerHTML = analysis.findings.map(f => {
                const confPercent = (f.confidence * 100).toFixed(0);
                const confClass = f.confidence > 0.8 ? 'high' : f.confidence > 0.6 ? 'medium' : 'low';

                return `
                    <div class="ai-finding-item severity-${f.severity}">
                        <div class="finding-header">
                            <span class="finding-name">${f.name}</span>
                            <span class="finding-confidence ${confClass}">${confPercent}%</span>
                        </div>
                        <div class="finding-description">${f.description}</div>
                        <div class="finding-location"><i class="fas fa-map-marker-alt"></i> ${f.location}</div>
                    </div>
                `;
            }).join('');
        }
    }

    /**
     * Show heatmap overlay
     */
    showHeatmap(heatmapData) {
        if (!heatmapData) return;
        this.viewer.showHeatmapOverlay(heatmapData, this.config.heatmapOpacity);
    }

    /**
     * Generate analysis summary for chat
     */
    generateAnalysisSummary() {
        if (!this.lastAnalysis) return 'No hay análisis disponible.';

        const a = this.lastAnalysis;
        const abnormal = a.findings.filter(f => f.severity !== 'normal');

        let summary = `**Análisis completado** (${a.processingTime})\n\n`;
        summary += `Se analizó imagen de **${a.modality || 'desconocida'}** — ${a.bodyPart || 'región no especificada'}\n\n`;
        summary += `📊 **${a.findings.length} hallazgo(s)** detectado(s), **${abnormal.length}** requiere(n) atención.\n\n`;

        if (abnormal.length > 0) {
            summary += '⚠️ **Hallazgos destacados:**\n';
            abnormal.forEach(f => {
                summary += `• **${f.name}** (${(f.confidence * 100).toFixed(0)}%): ${f.description}\n`;
            });
        } else {
            summary += '✅ **No se identificaron hallazgos patológicos significativos.**\n';
        }

        summary += `\n📋 Calidad de imagen: ${a.imageQuality || 'N/A'}`;

        return summary;
    }

    /**
     * Generate findings summary for chat
     */
    generateFindingsSummary() {
        if (!this.currentFindings || this.currentFindings.length === 0) {
            return 'No hay hallazgos registrados. Ejecute un análisis primero.';
        }

        let response = '**Listado de Hallazgos:**\n\n';
        this.currentFindings.forEach((f, i) => {
            const icons = { high: '🔴', medium: '🟡', low: '🔵', normal: '🟢' };
            response += `${i + 1}. ${icons[f.severity] || '⚪'} **${f.name}** — ${(f.confidence * 100).toFixed(0)}%\n`;
            response += `   ${f.description}\n   📍 ${f.location}\n\n`;
        });

        return response;
    }

    /**
     * Assess normality
     */
    assessNormality() {
        if (!this.lastAnalysis) return 'Ejecute un análisis primero para evaluar la normalidad.';

        const assessment = this.lastAnalysis.overallAssessment;
        const abnormal = this.currentFindings.filter(f => f.severity !== 'normal');

        if (abnormal.length === 0) {
            return '✅ **Evaluación: Estudio dentro de límites normales.**\n\n' +
                   'No se identificaron hallazgos patológicos significativos en el análisis automatizado.\n\n' +
                   '⚠️ *Nota: Este análisis es asistivo y no reemplaza la evaluación del radiólogo.*';
        }

        let response = `⚠️ **Evaluación: ${assessment.text}**\n\n`;
        response += `Se detectaron **${abnormal.length} hallazgo(s) anormal(es):**\n\n`;
        abnormal.forEach(f => {
            response += `• **${f.name}**: ${f.description}\n`;
        });
        response += '\n⚠️ *Se recomienda correlación clínica y evaluación por radiólogo.*';

        return response;
    }

    /**
     * Assess image quality for chat
     */
    assessImageQuality() {
        const imageData = this.viewer.getImageDataForAI();
        if (!imageData) return 'No hay imagen cargada.';

        const stats = this.computePixelStats(imageData);
        const meta = imageData.metadata || {};

        let response = '**Evaluación de Calidad de Imagen:**\n\n';
        response += `• **Modalidad:** ${meta.modality || 'N/A'}\n`;
        response += `• **Dimensiones:** ${imageData.width}×${imageData.height} px\n`;
        response += `• **Bits almacenados:** ${meta.bitsStored || 'N/A'}\n`;
        response += `• **Rango dinámico:** ${stats.min} — ${stats.max}\n`;
        response += `• **Media de píxeles:** ${stats.mean.toFixed(1)}\n`;
        response += `• **Desviación estándar:** ${stats.stdDev.toFixed(1)}\n`;
        response += `• **Ventana actual:** WW:${imageData.windowWidth?.toFixed(0)} WC:${imageData.windowCenter?.toFixed(0)}\n\n`;

        const quality = this.assessImageQualityScore(imageData);
        response += `📊 **Calidad general:** ${quality}`;

        if (quality === 'Baja') {
            response += '\n\n⚠️ La imagen presenta bajo rango dinámico. Los hallazgos podrían verse afectados.';
        }

        return response;
    }

    /**
     * Generate contextual response
     */
    generateContextualResponse(message, meta) {
        const modality = meta.modality || 'desconocida';
        const bodyPart = meta.bodyPart || 'no especificada';

        return `Estoy analizando una imagen de **${modality}** de **${bodyPart}**.\n\n` +
               'Puedo ayudarle con:\n' +
               '• Analizar la imagen y detectar hallazgos\n' +
               '• Generar un reporte estructurado\n' +
               '• Evaluar la calidad de la imagen\n' +
               '• Responder preguntas sobre los hallazgos\n\n' +
               'Use los botones rápidos o escriba su consulta.';
    }

    /**
     * Generate full radiology report
     */
    generateFullReport() {
        const meta = this.viewer.getActiveViewport()?.metadata;
        if (!meta) return 'No hay imagen cargada para generar reporte.';

        const findings = this.currentFindings;
        const assessment = this.lastAnalysis?.overallAssessment;

        let report = '';

        // Report header
        report += '**REPORTE RADIOLÓGICO — ANÁLISIS CON IA**\n';
        report += '═══════════════════════════════════════\n\n';

        // Patient info
        report += `**PACIENTE:** ${meta.patientName || 'N/A'}\n`;
        report += `**ID:** ${meta.patientId || 'N/A'} | **Edad:** ${meta.patientAge || 'N/A'} | **Sexo:** ${meta.patientSex || 'N/A'}\n`;
        report += `**Fecha estudio:** ${meta.studyDate || 'N/A'}\n`;
        report += `**Modalidad:** ${meta.modality || 'N/A'} | **Región:** ${meta.bodyPart || 'N/A'}\n`;
        report += `**Descripción:** ${meta.studyDescription || meta.seriesDescription || 'N/A'}\n\n`;

        // Technique
        report += '**TÉCNICA:**\n';
        report += `Estudio de ${meta.modality || 'imagen'} de ${meta.bodyPart || 'la región indicada'}. `;
        report += `Protocolo: ${meta.protocolName || 'estándar'}. `;
        report += `Calidad de imagen: ${this.lastAnalysis?.imageQuality || 'adecuada'}.\n\n`;

        // Findings
        report += '**HALLAZGOS:**\n';
        if (findings.length === 0) {
            report += 'No se realizó análisis automatizado.\n';
        } else {
            const normalFindings = findings.filter(f => f.severity === 'normal');
            const abnormalFindings = findings.filter(f => f.severity !== 'normal');

            if (abnormalFindings.length > 0) {
                report += '\n*Hallazgos significativos:*\n';
                abnormalFindings.forEach(f => {
                    report += `• ${f.name}: ${f.description} (Confianza: ${(f.confidence * 100).toFixed(0)}%)\n`;
                });
            }

            if (normalFindings.length > 0) {
                report += '\n*Hallazgos normales:*\n';
                normalFindings.forEach(f => {
                    report += `• ${f.name}: ${f.description}\n`;
                });
            }
        }

        // Impression
        report += '\n**IMPRESIÓN:**\n';
        if (assessment) {
            report += assessment.text + '\n';
        }
        const abnormal = findings.filter(f => f.severity !== 'normal');
        if (abnormal.length > 0) {
            report += 'Se sugiere correlación clínica. ';
            abnormal.forEach(f => {
                report += `${f.name} requiere evaluación adicional. `;
            });
        } else {
            report += 'Estudio sin hallazgos patológicos significativos por análisis automatizado.\n';
        }

        report += '\n\n---\n';
        report += `*Generado por IA — ${new Date().toLocaleString('es-CL')}*\n`;
        report += '*⚠️ Este reporte es asistivo y debe ser validado por un médico radiólogo.*';

        // Show in report section
        const reportSection = document.getElementById('ai-report-section');
        const reportContent = document.getElementById('ai-report-content');
        if (reportSection && reportContent) {
            reportSection.style.display = 'block';
            reportContent.innerHTML = report.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                                           .replace(/\*(.*?)\*/g, '<em>$1</em>')
                                           .replace(/\n/g, '<br>')
                                           .replace(/═+/g, '<hr>');
        }

        return report;
    }

    /**
     * Copy report to clipboard
     */
    async copyReport() {
        const reportContent = document.getElementById('ai-report-content');
        if (!reportContent) return;

        try {
            await navigator.clipboard.writeText(reportContent.innerText);
            Helpers.showToast('Reporte copiado al portapapeles', 'success');
        } catch (e) {
            Helpers.showToast('Error al copiar reporte', 'error');
        }
    }

    /**
     * Export report as text file
     */
    exportReport() {
        const reportContent = document.getElementById('ai-report-content');
        if (!reportContent) return;

        const meta = this.viewer.getActiveViewport()?.metadata || {};
        const text = reportContent.innerText;
        const filename = `reporte_${meta.patientName?.replace(/[^a-zA-Z0-9]/g, '_') || 'paciente'}_${Date.now()}.txt`;
        Helpers.downloadFile(text, filename, 'text/plain');
        Helpers.showToast('Reporte exportado', 'success');
    }

    /**
     * Add message to chat
     */
    addChatMessage(role, content) {
        const chatMessages = document.getElementById('ai-chat-messages');
        if (!chatMessages) return;

        const message = document.createElement('div');
        message.className = `ai-message ${role}`;

        const avatarIcon = role === 'agent' ? 'fa-robot' : 'fa-user';

        // Process markdown-like formatting
        const formattedContent = content
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<em>$1</em>')
            .replace(/\n/g, '<br>')
            .replace(/• /g, '&bull; ');

        message.innerHTML = `
            <div class="ai-message-avatar">
                <i class="fas ${avatarIcon}"></i>
            </div>
            <div class="ai-message-content">
                <p>${formattedContent}</p>
            </div>
        `;

        chatMessages.appendChild(message);
        chatMessages.scrollTop = chatMessages.scrollHeight;

        this.chatHistory.push({ role, content, timestamp: new Date().toISOString() });
    }

    /**
     * Show typing indicator
     */
    showTypingIndicator() {
        const chatMessages = document.getElementById('ai-chat-messages');
        if (!chatMessages) return;

        const typing = document.createElement('div');
        typing.className = 'ai-message agent';
        typing.id = 'ai-typing-indicator';
        typing.innerHTML = `
            <div class="ai-message-avatar"><i class="fas fa-robot"></i></div>
            <div class="ai-message-content">
                <div class="ai-typing">
                    <span></span><span></span><span></span>
                </div>
            </div>
        `;
        chatMessages.appendChild(typing);
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    /**
     * Hide typing indicator
     */
    hideTypingIndicator() {
        document.getElementById('ai-typing-indicator')?.remove();
    }

    /**
     * Update AI status display
     */
    updateStatus(state, message) {
        const statusEl = document.getElementById('ai-status');
        if (!statusEl) return;

        const indicator = statusEl.querySelector('.ai-status-indicator');
        const text = statusEl.querySelector('span:not(.ai-status-indicator)');

        if (indicator) {
            indicator.className = `ai-status-indicator ${state}`;
        }
        if (text) {
            text.textContent = message;
        }
    }

    /**
     * Save AI configuration from panel
     */
    saveAIConfig() {
        this.config.mode = document.getElementById('ai-mode-select')?.value || 'demo';
        this.config.serviceUrl = document.getElementById('ai-service-url')?.value || '';
        this.config.activeModel = document.getElementById('ai-model-select')?.value || 'chest_xray';
        this.config.confidenceThreshold = (parseInt(document.getElementById('ai-confidence-threshold')?.value) || 50) / 100;
        this.config.autoAnalyze = document.getElementById('ai-auto-analyze')?.checked ?? true;

        this.saveConfig();

        // Update model badge
        const modelBadge = document.getElementById('ai-model-name');
        if (modelBadge) {
            const modeNames = { demo: 'Demo Mode', local: 'Local API', remote: 'Remote API', onnx: 'ONNX Browser' };
            modelBadge.textContent = modeNames[this.config.mode] || this.config.mode;
        }

        document.getElementById('ai-config-overlay').style.display = 'none';
        Helpers.showToast('Configuración de IA guardada', 'success');
    }
}
