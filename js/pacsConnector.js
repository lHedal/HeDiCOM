/**
 * HeDiCOM — PACS Connector
 * Handles DICOMweb connectivity (WADO-RS, QIDO-RS, STOW-RS)
 * Prepared for Orthanc, dcm4chee, and any DICOMweb-compliant PACS
 */

class PACSConnector {
    constructor(viewer) {
        this.viewer = viewer;
        this.events = Helpers.createEventEmitter();
        this.config = {
            type: 'dicomweb',
            host: 'localhost',
            port: 8042,
            wadoRoot: 'http://localhost:8042/wado-rs',
            qidoRoot: 'http://localhost:8042/qido-rs',
            stowRoot: 'http://localhost:8042/stow-rs',
            username: '',
            password: '',
            aeTitle: 'ORTHANC',
            localAeTitle: 'DICOMVIEWERPRO'
        };
        this.isConnected = false;
        this.lastSearchResults = [];
    }

    /**
     * Initialize PACS connector
     */
    initialize() {
        this.loadConfig();
        this.setupEventHandlers();
        console.log('[PACSConnector] Initialized');
    }

    /**
     * Load configuration from settings
     */
    loadConfig() {
        try {
            const saved = localStorage.getItem('dicom_pacs_config');
            if (saved) {
                this.config = { ...this.config, ...JSON.parse(saved) };
            }
        } catch (e) {
            console.warn('[PACSConnector] Could not load saved config');
        }
    }

    /**
     * Save configuration
     */
    saveConfig(config) {
        this.config = { ...this.config, ...config };
        localStorage.setItem('dicom_pacs_config', JSON.stringify(this.config));
        Helpers.showToast('Configuración PACS guardada', 'success');
    }

    /**
     * Setup UI event handlers
     */
    setupEventHandlers() {
        // Save config button
        const saveBtn = document.getElementById('pacs-save-config');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                this.saveConfig({
                    type: document.getElementById('pacs-server-type')?.value || 'dicomweb',
                    host: document.getElementById('pacs-host')?.value || 'localhost',
                    port: parseInt(document.getElementById('pacs-port')?.value) || 8042,
                    aeTitle: document.getElementById('pacs-ae-title')?.value || 'ORTHANC',
                    localAeTitle: document.getElementById('pacs-local-ae')?.value || 'DICOMVIEWERPRO',
                    wadoRoot: document.getElementById('pacs-wado-root')?.value || '',
                    qidoRoot: document.getElementById('pacs-qido-root')?.value || '',
                    username: document.getElementById('pacs-username')?.value || '',
                    password: document.getElementById('pacs-password')?.value || ''
                });
            });
        }

        // Test connection button
        const testBtn = document.getElementById('pacs-test-connection');
        if (testBtn) {
            testBtn.addEventListener('click', () => this.testConnection());
        }

        // Search button
        const searchBtn = document.getElementById('pacs-search-btn');
        if (searchBtn) {
            searchBtn.addEventListener('click', () => this.searchStudies());
        }

        // Clear search button
        const clearBtn = document.getElementById('pacs-clear-search');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => this.clearSearchForm());
        }

        // Refresh worklist button
        const refreshBtn = document.getElementById('pacs-refresh-worklist');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => this.getWorklist());
        }
    }

    /**
     * Build authorization headers
     */
    getAuthHeaders() {
        const headers = {
            'Accept': 'application/dicom+json'
        };

        if (this.config.username && this.config.password) {
            const credentials = btoa(`${this.config.username}:${this.config.password}`);
            headers['Authorization'] = `Basic ${credentials}`;
        }

        return headers;
    }

    /**
     * Test PACS connection
     */
    async testConnection() {
        const statusEl = document.getElementById('pacs-connection-status');

        try {
            Helpers.setStatus('Probando conexión PACS...');
            statusEl.className = 'connection-status';
            statusEl.textContent = 'Conectando...';
            statusEl.style.display = 'block';

            // Try QIDO-RS studies query
            const url = `${this.config.qidoRoot}/studies?limit=1`;
            const response = await fetch(url, {
                method: 'GET',
                headers: this.getAuthHeaders(),
                signal: AbortSignal.timeout(10000)
            });

            if (response.ok) {
                this.isConnected = true;
                statusEl.className = 'connection-status success';
                statusEl.textContent = `✓ Conexión exitosa al servidor PACS (${this.config.host}:${this.config.port})`;
                Helpers.showToast('Conexión PACS establecida', 'success');
                Helpers.setStatus('Conectado al PACS');
                this.events.emit('connected');
            } else {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
        } catch (error) {
            this.isConnected = false;
            statusEl.className = 'connection-status error';
            statusEl.textContent = `✗ Error de conexión: ${error.message}`;
            Helpers.showToast('Error al conectar con el PACS', 'error');
            Helpers.setStatus('Error de conexión PACS');
            this.events.emit('connectionError', error);
        }
    }

    /**
     * Search studies via QIDO-RS
     */
    async searchStudies() {
        const params = this.getSearchParams();
        const queryString = this.buildQIDOQuery(params);

        try {
            Helpers.setStatus('Buscando estudios en PACS...');

            const url = `${this.config.qidoRoot}/studies?${queryString}&limit=50&includefield=all`;
            const response = await fetch(url, {
                method: 'GET',
                headers: this.getAuthHeaders(),
                signal: AbortSignal.timeout(30000)
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const studies = await response.json();
            this.lastSearchResults = studies;
            this.displaySearchResults(studies);

            Helpers.setStatus(`Encontrados ${studies.length} estudio(s)`);
            Helpers.showToast(`${studies.length} estudio(s) encontrado(s)`, 'success');
        } catch (error) {
            console.error('[PACSConnector] Search error:', error);
            Helpers.showToast(`Error en búsqueda: ${error.message}`, 'error');
            Helpers.setStatus('Error en búsqueda PACS');

            // If connection fails, show demo results
            this.showDemoResults();
        }
    }

    /**
     * Get search parameters from form
     */
    getSearchParams() {
        return {
            patientName: document.getElementById('pacs-patient-name')?.value || '',
            patientId: document.getElementById('pacs-patient-id')?.value || '',
            accession: document.getElementById('pacs-accession')?.value || '',
            modality: document.getElementById('pacs-modality')?.value || '',
            dateFrom: document.getElementById('pacs-date-from')?.value || '',
            dateTo: document.getElementById('pacs-date-to')?.value || '',
            studyDesc: document.getElementById('pacs-study-desc')?.value || '',
            refPhysician: document.getElementById('pacs-ref-physician')?.value || ''
        };
    }

    /**
     * Build QIDO-RS query string
     */
    buildQIDOQuery(params) {
        const queryParts = [];

        if (params.patientName) {
            queryParts.push(`PatientName=${encodeURIComponent(params.patientName)}*`);
        }
        if (params.patientId) {
            queryParts.push(`PatientID=${encodeURIComponent(params.patientId)}`);
        }
        if (params.accession) {
            queryParts.push(`AccessionNumber=${encodeURIComponent(params.accession)}`);
        }
        if (params.modality) {
            queryParts.push(`ModalitiesInStudy=${encodeURIComponent(params.modality)}`);
        }
        if (params.dateFrom || params.dateTo) {
            const from = params.dateFrom ? params.dateFrom.replace(/-/g, '') : '';
            const to = params.dateTo ? params.dateTo.replace(/-/g, '') : '';
            queryParts.push(`StudyDate=${from}-${to}`);
        }
        if (params.studyDesc) {
            queryParts.push(`StudyDescription=${encodeURIComponent(params.studyDesc)}*`);
        }
        if (params.refPhysician) {
            queryParts.push(`ReferringPhysicianName=${encodeURIComponent(params.refPhysician)}*`);
        }

        return queryParts.join('&');
    }

    /**
     * Display search results in table
     */
    displaySearchResults(studies) {
        const tbody = document.getElementById('pacs-results-body');
        const countEl = document.getElementById('pacs-results-count');

        if (!tbody) return;
        if (countEl) countEl.textContent = `${studies.length} estudio(s) encontrado(s)`;

        if (studies.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No se encontraron estudios</td></tr>';
            return;
        }

        tbody.innerHTML = studies.map((study, idx) => {
            // Extract DICOM tags from QIDO-RS JSON response
            const getValue = (tag) => {
                if (!study[tag]) return '—';
                const val = study[tag].Value;
                if (!val || val.length === 0) return '—';
                if (typeof val[0] === 'object') {
                    return val[0].Alphabetic || JSON.stringify(val[0]);
                }
                return val[0];
            };

            const patientName = getValue('00100010');
            const patientId = getValue('00100020');
            const studyDate = getValue('00080020');
            const modality = getValue('00080061') !== '—' ? getValue('00080061') : getValue('00080060');
            const description = getValue('00081030');
            const numSeries = getValue('00201206');
            const studyUID = getValue('0020000D');

            return `
                <tr data-study-uid="${studyUID}" data-index="${idx}">
                    <td>${patientName}</td>
                    <td>${patientId}</td>
                    <td>${this.formatDicomDate(studyDate)}</td>
                    <td>${modality}</td>
                    <td>${description}</td>
                    <td>${numSeries}</td>
                    <td>
                        <button class="btn-tiny pacs-retrieve-btn" data-study-uid="${studyUID}">
                            <i class="fas fa-download"></i> Abrir
                        </button>
                    </td>
                </tr>
            `;
        }).join('');

        // Add retrieve handlers
        tbody.querySelectorAll('.pacs-retrieve-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.retrieveStudy(btn.dataset.studyUid);
            });
        });
    }

    /**
     * Retrieve study from PACS via WADO-RS
     */
    async retrieveStudy(studyUID) {
        try {
            Helpers.setStatus(`Recuperando estudio ${studyUID}...`);
            Helpers.showToast('Recuperando estudio del PACS...', 'info');

            // First, get series list
            const seriesUrl = `${this.config.qidoRoot}/studies/${studyUID}/series`;
            const seriesResponse = await fetch(seriesUrl, {
                headers: this.getAuthHeaders()
            });

            if (!seriesResponse.ok) throw new Error('Error al obtener series');

            const seriesList = await seriesResponse.json();

            // Retrieve instances for each series
            for (const series of seriesList) {
                const seriesUID = series['0020000E']?.Value?.[0] || '';
                if (!seriesUID) continue;

                // Get instances via WADO-RS
                const instancesUrl = `${this.config.wadoRoot}/studies/${studyUID}/series/${seriesUID}`;
                const instancesResponse = await fetch(instancesUrl, {
                    headers: {
                        ...this.getAuthHeaders(),
                        'Accept': 'multipart/related; type="application/dicom"'
                    }
                });

                if (instancesResponse.ok) {
                    // Process the multipart response
                    const buffer = await instancesResponse.arrayBuffer();
                    // Load images from buffer
                    const imageIds = await this.processMultipartResponse(buffer, studyUID, seriesUID);
                    if (imageIds.length > 0) {
                        await this.viewer.displayImageStack(imageIds);
                    }
                }
            }

            Helpers.setStatus('Estudio cargado desde PACS');
            Helpers.showToast('Estudio cargado correctamente', 'success');

        } catch (error) {
            console.error('[PACSConnector] Retrieve error:', error);
            Helpers.showToast(`Error al recuperar estudio: ${error.message}`, 'error');
        }
    }

    /**
     * Process multipart DICOM response (WADO-RS)
     */
    async processMultipartResponse(buffer, studyUID, seriesUID) {
        const imageIds = [];
        // Note: Full multipart parsing requires handling boundaries
        // For now, create WADO-URI image IDs that cornerstone can load
        try {
            const wadoUri = `${this.config.wadoRoot}/studies/${studyUID}/series/${seriesUID}`;
            // If using wadors: scheme
            const imageId = `wadors:${wadoUri}`;
            imageIds.push(imageId);
        } catch (e) {
            console.error('[PACSConnector] Multipart processing error:', e);
        }
        return imageIds;
    }

    /**
     * Get worklist
     */
    async getWorklist() {
        try {
            Helpers.setStatus('Consultando worklist...');

            // QIDO-RS search for today's studies
            const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
            const url = `${this.config.qidoRoot}/studies?StudyDate=${today}&limit=50&includefield=all`;

            const response = await fetch(url, {
                headers: this.getAuthHeaders(),
                signal: AbortSignal.timeout(15000)
            });

            if (!response.ok) throw new Error(`HTTP ${response.status}`);

            const studies = await response.json();
            this.displayWorklist(studies);
            Helpers.setStatus(`Worklist: ${studies.length} estudio(s) del día`);
        } catch (error) {
            console.error('[PACSConnector] Worklist error:', error);
            this.showDemoWorklist();
        }
    }

    /**
     * Display worklist in table
     */
    displayWorklist(studies) {
        const tbody = document.getElementById('worklist-body');
        if (!tbody) return;

        if (studies.length === 0) {
            tbody.innerHTML = '<tr class="empty-row"><td colspan="7">No hay estudios en el worklist</td></tr>';
            return;
        }

        tbody.innerHTML = studies.map(study => {
            const getValue = (tag) => {
                if (!study[tag]?.Value?.[0]) return '—';
                const v = study[tag].Value[0];
                return typeof v === 'object' ? (v.Alphabetic || '—') : v;
            };

            return `
                <tr>
                    <td>${this.formatDicomTime(getValue('00080030'))}</td>
                    <td>${getValue('00100010')}</td>
                    <td>${getValue('00100020')}</td>
                    <td>${getValue('00080060')}</td>
                    <td>${getValue('00081030')}</td>
                    <td><span class="status-badge">Pendiente</span></td>
                    <td>
                        <button class="btn-tiny" onclick="app.pacsConnector.retrieveStudy('${getValue('0020000D')}')">
                            <i class="fas fa-eye"></i> Ver
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    }

    /**
     * Show demo search results (when PACS is not connected)
     */
    showDemoResults() {
        const demoStudies = [
            {
                '00100010': { Value: [{ Alphabetic: 'GARCIA^MARIA' }] },
                '00100020': { Value: ['PAT001'] },
                '00080020': { Value: ['20260220'] },
                '00080061': { Value: ['CR'] },
                '00081030': { Value: ['RX Tórax PA y Lateral'] },
                '00201206': { Value: [2] },
                '0020000D': { Value: ['1.2.840.113619.demo.1'] }
            },
            {
                '00100010': { Value: [{ Alphabetic: 'RODRIGUEZ^JUAN' }] },
                '00100020': { Value: ['PAT002'] },
                '00080020': { Value: ['20260221'] },
                '00080061': { Value: ['CT'] },
                '00081030': { Value: ['TC Cráneo sin contraste'] },
                '00201206': { Value: [1] },
                '0020000D': { Value: ['1.2.840.113619.demo.2'] }
            },
            {
                '00100010': { Value: [{ Alphabetic: 'LOPEZ^ANA' }] },
                '00100020': { Value: ['PAT003'] },
                '00080020': { Value: ['20260222'] },
                '00080061': { Value: ['MR'] },
                '00081030': { Value: ['RM Cerebral con gadolinio'] },
                '00201206': { Value: [5] },
                '0020000D': { Value: ['1.2.840.113619.demo.3'] }
            }
        ];

        this.displaySearchResults(demoStudies);
        Helpers.showToast('Modo demo — resultados simulados (PACS no conectado)', 'warning', 4000);
    }

    /**
     * Show demo worklist
     */
    showDemoWorklist() {
        const tbody = document.getElementById('worklist-body');
        if (!tbody) return;

        tbody.innerHTML = `
            <tr>
                <td>08:30</td>
                <td>PEREZ, CARLOS</td>
                <td>PAT-10001</td>
                <td>CR</td>
                <td>RX Tórax</td>
                <td><span style="color:var(--warning)">● Pendiente</span></td>
                <td><button class="btn-tiny"><i class="fas fa-eye"></i> Ver</button></td>
            </tr>
            <tr>
                <td>09:00</td>
                <td>MARTINEZ, LUCIA</td>
                <td>PAT-10002</td>
                <td>CT</td>
                <td>TC Abdomen</td>
                <td><span style="color:var(--success)">● Completado</span></td>
                <td><button class="btn-tiny"><i class="fas fa-eye"></i> Ver</button></td>
            </tr>
            <tr>
                <td>09:30</td>
                <td>SILVA, PEDRO</td>
                <td>PAT-10003</td>
                <td>MR</td>
                <td>RM Rodilla</td>
                <td><span style="color:var(--info)">● En curso</span></td>
                <td><button class="btn-tiny"><i class="fas fa-eye"></i> Ver</button></td>
            </tr>
        `;

        Helpers.showToast('Modo demo — worklist simulado', 'warning');
    }

    /**
     * Clear search form
     */
    clearSearchForm() {
        ['pacs-patient-name', 'pacs-patient-id', 'pacs-accession',
         'pacs-modality', 'pacs-date-from', 'pacs-date-to',
         'pacs-study-desc', 'pacs-ref-physician'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
    }

    /**
     * Format DICOM date
     */
    formatDicomDate(dateStr) {
        if (!dateStr || dateStr === '—' || dateStr.length < 8) return dateStr;
        return `${dateStr.substr(6, 2)}/${dateStr.substr(4, 2)}/${dateStr.substr(0, 4)}`;
    }

    /**
     * Format DICOM time
     */
    formatDicomTime(timeStr) {
        if (!timeStr || timeStr === '—' || timeStr.length < 4) return timeStr;
        return `${timeStr.substr(0, 2)}:${timeStr.substr(2, 2)}`;
    }
}
