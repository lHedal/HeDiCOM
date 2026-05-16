/**
 * FHIR HL7 R4 Client Module
 * Provides full FHIR R4 REST API connectivity for the DICOM Viewer.
 * Supports Patient, ImagingStudy, DiagnosticReport, Observation,
 * Practitioner, and ServiceRequest resources.
 */

class FHIRClient {
    constructor(viewer) {
        this.viewer = viewer;
        this.baseUrl = '';
        this.authType = 'none'; // none | basic | bearer
        this.authToken = '';
        this.authUser = '';
        this.authPass = '';
        this.isConnected = false;
        this.serverCapabilities = null;
        this.currentPatient = null;
        this.currentStudies = [];
        this.searchResults = [];
        this.diagnosticReports = [];
    }

    // ─── Initialization ─────────────────────────

    initialize() {
        this.loadConfig();
        this.setupEventHandlers();
        console.log('[FHIR] Module initialized');
    }

    loadConfig() {
        try {
            const saved = localStorage.getItem('fhir_config');
            if (saved) {
                const cfg = JSON.parse(saved);
                this.baseUrl = cfg.baseUrl || '';
                this.authType = cfg.authType || 'none';
                this.authToken = cfg.authToken || '';
                this.authUser = cfg.authUser || '';
                this.authPass = cfg.authPass || '';

                // Populate UI
                const urlInput = document.getElementById('fhir-server-url');
                const authSelect = document.getElementById('fhir-auth-type');
                if (urlInput) urlInput.value = this.baseUrl;
                if (authSelect) authSelect.value = this.authType;
                this.updateAuthFieldsVisibility();
            }
        } catch (e) {
            console.warn('[FHIR] Could not load config:', e);
        }
    }

    saveConfig() {
        const cfg = {
            baseUrl: this.baseUrl,
            authType: this.authType,
            authToken: this.authToken,
            authUser: this.authUser,
            authPass: this.authPass
        };
        localStorage.setItem('fhir_config', JSON.stringify(cfg));
    }

    // ─── Event Handlers ─────────────────────────

    setupEventHandlers() {
        // Config fields
        document.getElementById('fhir-server-url')?.addEventListener('change', (e) => {
            this.baseUrl = e.target.value.replace(/\/+$/, '');
        });

        document.getElementById('fhir-auth-type')?.addEventListener('change', (e) => {
            this.authType = e.target.value;
            this.updateAuthFieldsVisibility();
        });

        document.getElementById('fhir-auth-token')?.addEventListener('change', (e) => {
            this.authToken = e.target.value;
        });

        document.getElementById('fhir-auth-user')?.addEventListener('change', (e) => {
            this.authUser = e.target.value;
        });

        document.getElementById('fhir-auth-pass')?.addEventListener('change', (e) => {
            this.authPass = e.target.value;
        });

        // Test connection
        document.getElementById('fhir-test-connection')?.addEventListener('click', () => {
            this.testConnection();
        });

        // Save config
        document.getElementById('fhir-save-config')?.addEventListener('click', () => {
            this.readConfigFromUI();
            this.saveConfig();
            Helpers.showToast('Configuración FHIR guardada', 'success');
        });

        // Patient search
        document.getElementById('fhir-search-btn')?.addEventListener('click', () => {
            this.searchPatients();
        });

        document.getElementById('fhir-patient-search')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.searchPatients();
        });

        // Imaging studies search
        document.getElementById('fhir-load-studies')?.addEventListener('click', () => {
            this.loadImagingStudies();
        });

        // Create report from AI
        document.getElementById('fhir-create-report')?.addEventListener('click', () => {
            this.createDiagnosticReportFromAI();
        });

        // Retrieve study
        document.addEventListener('click', (e) => {
            if (e.target.closest('.fhir-retrieve-study')) {
                const studyUid = e.target.closest('.fhir-retrieve-study').dataset.studyUid;
                if (studyUid) this.retrieveStudyImages(studyUid);
            }
            if (e.target.closest('.fhir-select-patient')) {
                const patientId = e.target.closest('.fhir-select-patient').dataset.patientId;
                if (patientId) this.selectPatient(patientId);
            }
            if (e.target.closest('.fhir-view-report')) {
                const reportId = e.target.closest('.fhir-view-report').dataset.reportId;
                if (reportId) this.viewReport(reportId);
            }
        });
    }

    readConfigFromUI() {
        this.baseUrl = (document.getElementById('fhir-server-url')?.value || '').replace(/\/+$/, '');
        this.authType = document.getElementById('fhir-auth-type')?.value || 'none';
        this.authToken = document.getElementById('fhir-auth-token')?.value || '';
        this.authUser = document.getElementById('fhir-auth-user')?.value || '';
        this.authPass = document.getElementById('fhir-auth-pass')?.value || '';
    }

    updateAuthFieldsVisibility() {
        const tokenGroup = document.getElementById('fhir-token-group');
        const basicGroup = document.getElementById('fhir-basic-group');
        if (tokenGroup) tokenGroup.style.display = this.authType === 'bearer' ? '' : 'none';
        if (basicGroup) basicGroup.style.display = this.authType === 'basic' ? '' : 'none';
    }

    // ─── HTTP Layer ─────────────────────────────

    getHeaders() {
        const headers = {
            'Content-Type': 'application/fhir+json',
            'Accept': 'application/fhir+json'
        };

        if (this.authType === 'bearer' && this.authToken) {
            headers['Authorization'] = `Bearer ${this.authToken}`;
        } else if (this.authType === 'basic' && this.authUser && this.authPass) {
            headers['Authorization'] = 'Basic ' + btoa(`${this.authUser}:${this.authPass}`);
        }

        return headers;
    }

    async fhirRequest(method, path, body = null) {
        if (!this.baseUrl) {
            throw new Error('URL del servidor FHIR no configurada');
        }

        const url = `${this.baseUrl}/${path}`;
        const options = {
            method,
            headers: this.getHeaders()
        };

        if (body) {
            options.body = JSON.stringify(body);
        }

        const response = await fetch(url, options);

        if (!response.ok) {
            let errorMsg = `HTTP ${response.status}`;
            try {
                const errBody = await response.json();
                if (errBody.issue && errBody.issue[0]) {
                    errorMsg = errBody.issue[0].diagnostics || errBody.issue[0].details?.text || errorMsg;
                }
            } catch (_) { /* ignore */ }
            throw new Error(errorMsg);
        }

        if (response.status === 204) return null;
        return response.json();
    }

    // ─── Connection Test ────────────────────────

    async testConnection() {
        const statusEl = document.getElementById('fhir-connection-status');
        if (statusEl) {
            statusEl.className = 'connection-status testing';
            statusEl.textContent = 'Probando conexión...';
        }

        try {
            this.readConfigFromUI();
            const metadata = await this.fhirRequest('GET', 'metadata');
            this.serverCapabilities = metadata;
            this.isConnected = true;

            const fhirVersion = metadata.fhirVersion || 'desconocida';
            const serverName = metadata.software?.name || 'Servidor FHIR';
            const resourceCount = metadata.rest?.[0]?.resource?.length || 0;

            if (statusEl) {
                statusEl.className = 'connection-status connected';
                statusEl.innerHTML = `<i class="fas fa-check-circle"></i> Conectado — ${serverName} (FHIR ${fhirVersion}) — ${resourceCount} recursos`;
            }

            this.updateCapabilitiesDisplay(metadata);
            Helpers.showToast(`Conectado a ${serverName}`, 'success');

        } catch (error) {
            this.isConnected = false;
            if (statusEl) {
                statusEl.className = 'connection-status error';
                statusEl.innerHTML = `<i class="fas fa-times-circle"></i> Error: ${error.message}`;
            }
            Helpers.showToast('Error de conexión FHIR: ' + error.message, 'error');
        }
    }

    updateCapabilitiesDisplay(metadata) {
        const el = document.getElementById('fhir-capabilities');
        if (!el) return;

        const resources = metadata.rest?.[0]?.resource || [];
        const supported = resources.map(r => r.type);

        const relevantResources = ['Patient', 'ImagingStudy', 'DiagnosticReport', 'Observation', 'Practitioner', 'ServiceRequest'];

        let html = '<div class="fhir-capabilities-grid">';
        relevantResources.forEach(res => {
            const isSupported = supported.includes(res);
            const icon = isSupported ? 'check-circle' : 'times-circle';
            const cls = isSupported ? 'supported' : 'unsupported';
            html += `<div class="fhir-cap-item ${cls}"><i class="fas fa-${icon}"></i> ${res}</div>`;
        });
        html += '</div>';
        el.innerHTML = html;
    }

    // ─── Patient Search ─────────────────────────

    async searchPatients() {
        const query = document.getElementById('fhir-patient-search')?.value?.trim();
        if (!query) {
            Helpers.showToast('Ingrese un término de búsqueda', 'warning');
            return;
        }

        const resultsList = document.getElementById('fhir-patient-results');
        if (resultsList) resultsList.innerHTML = '<div class="fhir-loading"><i class="fas fa-spinner fa-spin"></i> Buscando pacientes...</div>';

        try {
            // Search by name or identifier
            const params = new URLSearchParams();
            if (/^\d+$/.test(query)) {
                params.set('identifier', query);
            } else {
                params.set('name', query);
            }
            params.set('_count', '20');
            params.set('_sort', '-_lastUpdated');

            const bundle = await this.fhirRequest('GET', `Patient?${params.toString()}`);
            const entries = bundle.entry || [];

            this.searchResults = entries.map(e => e.resource);

            if (resultsList) {
                if (entries.length === 0) {
                    resultsList.innerHTML = '<div class="info-placeholder"><i class="fas fa-user-slash"></i><p>Sin resultados</p></div>';
                    return;
                }

                let html = '<div class="fhir-results-table"><table><thead><tr><th>ID</th><th>Nombre</th><th>Fecha Nac.</th><th>Género</th><th></th></tr></thead><tbody>';

                entries.forEach(entry => {
                    const patient = entry.resource;
                    const name = this.formatPatientName(patient);
                    const dob = patient.birthDate || '—';
                    const gender = this.translateGender(patient.gender);
                    const id = patient.id;

                    html += `<tr>
                        <td>${id}</td>
                        <td>${name}</td>
                        <td>${dob}</td>
                        <td>${gender}</td>
                        <td><button class="btn-tiny fhir-select-patient" data-patient-id="${id}" title="Seleccionar"><i class="fas fa-arrow-right"></i></button></td>
                    </tr>`;
                });

                html += '</tbody></table></div>';
                resultsList.innerHTML = html;
            }

        } catch (error) {
            if (resultsList) resultsList.innerHTML = `<div class="info-placeholder error"><i class="fas fa-exclamation-triangle"></i><p>Error: ${error.message}</p></div>`;
            Helpers.showToast('Error buscando pacientes: ' + error.message, 'error');
        }
    }

    async selectPatient(patientId) {
        try {
            const patient = await this.fhirRequest('GET', `Patient/${patientId}`);
            this.currentPatient = patient;

            // Update patient info display
            const infoEl = document.getElementById('fhir-selected-patient');
            if (infoEl) {
                infoEl.innerHTML = `
                    <div class="fhir-patient-card">
                        <div class="patient-card-header">
                            <i class="fas fa-user-circle"></i>
                            <strong>${this.formatPatientName(patient)}</strong>
                        </div>
                        <div class="patient-card-details">
                            <span><i class="fas fa-id-card"></i> ID: ${patient.id}</span>
                            <span><i class="fas fa-birthday-cake"></i> ${patient.birthDate || '—'}</span>
                            <span><i class="fas fa-venus-mars"></i> ${this.translateGender(patient.gender)}</span>
                            ${patient.telecom ? `<span><i class="fas fa-phone"></i> ${patient.telecom[0]?.value || '—'}</span>` : ''}
                        </div>
                    </div>
                `;
                infoEl.style.display = '';
            }

            // Also update the viewer sidebar patient info
            this.updateViewerPatientInfo(patient);

            Helpers.showToast(`Paciente seleccionado: ${this.formatPatientName(patient)}`, 'success');

            // Auto-load imaging studies
            this.loadImagingStudies();

        } catch (error) {
            Helpers.showToast('Error cargando paciente: ' + error.message, 'error');
        }
    }

    updateViewerPatientInfo(patient) {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val || '—';
        };

        setVal('patient-name', this.formatPatientName(patient));
        setVal('patient-id', patient.id);
        setVal('patient-birth', patient.birthDate || '—');
        setVal('patient-sex', this.translateGender(patient.gender));
    }

    // ─── ImagingStudy ───────────────────────────

    async loadImagingStudies() {
        if (!this.currentPatient) {
            Helpers.showToast('Seleccione un paciente primero', 'warning');
            return;
        }

        const studiesEl = document.getElementById('fhir-studies-list');
        if (studiesEl) studiesEl.innerHTML = '<div class="fhir-loading"><i class="fas fa-spinner fa-spin"></i> Cargando estudios...</div>';

        try {
            const params = new URLSearchParams();
            params.set('patient', this.currentPatient.id);
            params.set('_sort', '-started');
            params.set('_count', '50');

            const bundle = await this.fhirRequest('GET', `ImagingStudy?${params.toString()}`);
            const entries = bundle.entry || [];
            this.currentStudies = entries.map(e => e.resource);

            if (studiesEl) {
                if (entries.length === 0) {
                    studiesEl.innerHTML = '<div class="info-placeholder"><i class="fas fa-images"></i><p>Sin estudios de imagen</p></div>';
                    return;
                }

                let html = '<div class="fhir-studies-grid">';
                entries.forEach(entry => {
                    const study = entry.resource;
                    const date = study.started ? new Date(study.started).toLocaleDateString() : '—';
                    const modalities = study.modality?.map(m => m.code).join(', ') || '—';
                    const desc = study.description || 'Sin descripción';
                    const series = study.numberOfSeries || '—';
                    const instances = study.numberOfInstances || '—';
                    const studyUid = this.extractStudyUID(study);

                    html += `
                        <div class="fhir-study-card">
                            <div class="study-card-header">
                                <span class="study-modality-badge">${modalities}</span>
                                <span class="study-date">${date}</span>
                            </div>
                            <div class="study-card-body">
                                <p class="study-desc">${desc}</p>
                                <div class="study-meta">
                                    <span><i class="fas fa-layer-group"></i> ${series} series</span>
                                    <span><i class="fas fa-images"></i> ${instances} imágenes</span>
                                </div>
                            </div>
                            <div class="study-card-actions">
                                <button class="btn-tiny btn-primary fhir-retrieve-study" data-study-uid="${studyUid}" title="Cargar estudio">
                                    <i class="fas fa-download"></i> Cargar
                                </button>
                            </div>
                        </div>
                    `;
                });
                html += '</div>';
                studiesEl.innerHTML = html;
            }

        } catch (error) {
            if (studiesEl) studiesEl.innerHTML = `<div class="info-placeholder error"><i class="fas fa-exclamation-triangle"></i><p>Error: ${error.message}</p></div>`;
            Helpers.showToast('Error cargando estudios: ' + error.message, 'error');
        }
    }

    extractStudyUID(imagingStudy) {
        // ImagingStudy.identifier may contain the Study Instance UID
        if (imagingStudy.identifier) {
            const dicomUid = imagingStudy.identifier.find(
                id => id.system === 'urn:dicom:uid' || id.system === 'urn:oid:1.2.840.10008.15.0.3.1020'
            );
            if (dicomUid) return dicomUid.value?.replace('urn:oid:', '');
        }
        // Fallback to id
        return imagingStudy.id;
    }

    async retrieveStudyImages(studyUid) {
        Helpers.showToast('Cargando estudio desde FHIR/PACS...', 'info');

        try {
            // Try WADO-RS endpoint from the PACS connector if configured
            if (this.viewer && window.app?.pacsConnector) {
                const pacsConfig = window.app.pacsConnector.config;
                if (pacsConfig?.wadoRoot) {
                    const wadoUrl = `${pacsConfig.wadoRoot}/studies/${studyUid}`;
                    // Use the PACS connector to retrieve
                    await window.app.pacsConnector.retrieveStudy({
                        studyInstanceUID: studyUid
                    });
                    return;
                }
            }

            // Fallback: try to get WADO reference from ImagingStudy
            const study = this.currentStudies.find(s => this.extractStudyUID(s) === studyUid);
            if (study?.endpoint) {
                const endpointRef = study.endpoint[0]?.reference;
                if (endpointRef) {
                    const endpoint = await this.fhirRequest('GET', endpointRef);
                    if (endpoint?.address) {
                        const wadoUrl = `${endpoint.address}/studies/${studyUid}`;
                        Helpers.showToast(`Recuperando desde: ${endpoint.address}`, 'info');
                        // In a real implementation, this would use cornerstone-wado-image-loader
                        // to load the study via WADO-RS
                    }
                }
            }

            Helpers.showToast('Estudio localizado. Configure WADO-RS en PACS para descarga directa.', 'warning');

        } catch (error) {
            Helpers.showToast('Error recuperando estudio: ' + error.message, 'error');
        }
    }

    // ─── DiagnosticReport ───────────────────────

    async createDiagnosticReportFromAI() {
        if (!this.currentPatient) {
            Helpers.showToast('Seleccione un paciente FHIR antes de crear un reporte', 'warning');
            return;
        }

        // Get AI analysis results
        const aiAgent = window.app?.aiAgent;
        if (!aiAgent || !aiAgent.lastAnalysis) {
            Helpers.showToast('Ejecute un análisis de IA primero', 'warning');
            return;
        }

        const analysis = aiAgent.lastAnalysis;
        const now = new Date().toISOString();

        const report = {
            resourceType: 'DiagnosticReport',
            status: 'preliminary',
            category: [{
                coding: [{
                    system: 'http://terminology.hl7.org/CodeSystem/v2-0074',
                    code: 'RAD',
                    display: 'Radiology'
                }]
            }],
            code: {
                coding: [{
                    system: 'http://loinc.org',
                    code: '18748-4',
                    display: 'Diagnostic imaging study'
                }],
                text: analysis.studyType || 'Estudio de imagen diagnóstico'
            },
            subject: {
                reference: `Patient/${this.currentPatient.id}`,
                display: this.formatPatientName(this.currentPatient)
            },
            effectiveDateTime: now,
            issued: now,
            conclusion: analysis.conclusion || analysis.summary || 'Análisis generado por IA',
            conclusionCode: this.mapFindingsToCodes(analysis.findings),
            presentedForm: [{
                contentType: 'text/plain',
                data: btoa(unescape(encodeURIComponent(this.formatReportText(analysis))))
            }]
        };

        // Add observations for each finding
        if (analysis.findings && analysis.findings.length > 0) {
            report.result = [];
            for (const finding of analysis.findings) {
                try {
                    const observation = await this.createObservation(finding);
                    if (observation?.id) {
                        report.result.push({
                            reference: `Observation/${observation.id}`,
                            display: finding.description || finding.finding
                        });
                    }
                } catch (e) {
                    console.warn('[FHIR] Could not create observation:', e);
                }
            }
        }

        try {
            const created = await this.fhirRequest('POST', 'DiagnosticReport', report);
            Helpers.showToast(`Reporte FHIR creado: ID ${created.id}`, 'success');
            this.diagnosticReports.push(created);
            this.refreshReportsList();
            return created;
        } catch (error) {
            Helpers.showToast('Error creando reporte FHIR: ' + error.message, 'error');
        }
    }

    async createObservation(finding) {
        const observation = {
            resourceType: 'Observation',
            status: 'preliminary',
            category: [{
                coding: [{
                    system: 'http://terminology.hl7.org/CodeSystem/observation-category',
                    code: 'imaging',
                    display: 'Imaging'
                }]
            }],
            code: {
                coding: [{
                    system: 'http://loinc.org',
                    code: '59776-5',
                    display: 'Procedure findings'
                }],
                text: finding.description || finding.finding || 'Hallazgo radiológico'
            },
            subject: {
                reference: `Patient/${this.currentPatient.id}`
            },
            valueString: finding.description || finding.finding,
            interpretation: [{
                coding: [{
                    system: 'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation',
                    code: this.mapSeverityToInterpretation(finding.severity),
                    display: finding.severity || 'Normal'
                }]
            }]
        };

        if (finding.confidence) {
            observation.note = [{
                text: `Confianza IA: ${Math.round(finding.confidence * 100)}%`
            }];
        }

        return await this.fhirRequest('POST', 'Observation', observation);
    }

    async loadDiagnosticReports() {
        if (!this.currentPatient) return;

        try {
            const params = new URLSearchParams();
            params.set('patient', this.currentPatient.id);
            params.set('category', 'RAD');
            params.set('_sort', '-date');
            params.set('_count', '20');

            const bundle = await this.fhirRequest('GET', `DiagnosticReport?${params.toString()}`);
            this.diagnosticReports = (bundle.entry || []).map(e => e.resource);
            this.refreshReportsList();
        } catch (e) {
            console.warn('[FHIR] Could not load reports:', e);
        }
    }

    refreshReportsList() {
        const el = document.getElementById('fhir-reports-list');
        if (!el) return;

        if (this.diagnosticReports.length === 0) {
            el.innerHTML = '<div class="info-placeholder"><i class="fas fa-file-medical-alt"></i><p>Sin reportes</p></div>';
            return;
        }

        let html = '';
        this.diagnosticReports.forEach(report => {
            const date = report.issued ? new Date(report.issued).toLocaleString() : '—';
            const status = report.status || 'unknown';
            const conclusion = report.conclusion || 'Sin conclusión';
            const statusClass = status === 'final' ? 'final' : status === 'preliminary' ? 'preliminary' : 'other';

            html += `
                <div class="fhir-report-item">
                    <div class="report-item-header">
                        <span class="report-status-badge ${statusClass}">${status}</span>
                        <span class="report-date">${date}</span>
                    </div>
                    <p class="report-conclusion">${conclusion.substring(0, 120)}${conclusion.length > 120 ? '...' : ''}</p>
                    <button class="btn-tiny fhir-view-report" data-report-id="${report.id}">
                        <i class="fas fa-eye"></i> Ver
                    </button>
                </div>
            `;
        });

        el.innerHTML = html;
    }

    async viewReport(reportId) {
        try {
            const report = await this.fhirRequest('GET', `DiagnosticReport/${reportId}`);

            let content = `
                <h3>Reporte Diagnóstico FHIR</h3>
                <p><strong>ID:</strong> ${report.id}</p>
                <p><strong>Estado:</strong> ${report.status}</p>
                <p><strong>Fecha:</strong> ${report.issued || '—'}</p>
                <p><strong>Conclusión:</strong></p>
                <p>${report.conclusion || '—'}</p>
            `;

            if (report.presentedForm?.[0]?.data) {
                try {
                    const decoded = decodeURIComponent(escape(atob(report.presentedForm[0].data)));
                    content += `<hr><pre style="white-space:pre-wrap;font-size:12px">${decoded}</pre>`;
                } catch (_) { /* ignore decode errors */ }
            }

            // Show in a simple popup
            const popup = document.createElement('div');
            popup.className = 'fhir-report-popup';
            popup.innerHTML = `<div class="fhir-report-popup-content">
                <button class="modal-close fhir-close-popup"><i class="fas fa-times"></i></button>
                ${content}
            </div>`;

            document.body.appendChild(popup);
            popup.querySelector('.fhir-close-popup').addEventListener('click', () => popup.remove());
            popup.addEventListener('click', (e) => { if (e.target === popup) popup.remove(); });

        } catch (error) {
            Helpers.showToast('Error cargando reporte: ' + error.message, 'error');
        }
    }

    // ─── DICOM ↔ FHIR Mapping ──────────────────

    createImagingStudyFromDicom(metadata) {
        if (!metadata) return null;

        const study = {
            resourceType: 'ImagingStudy',
            status: 'available',
            subject: this.currentPatient ? { reference: `Patient/${this.currentPatient.id}` } : undefined,
            started: this.formatDicomDate(metadata.studyDate),
            description: metadata.studyDescription || '',
            numberOfSeries: metadata.numberOfSeries ? parseInt(metadata.numberOfSeries) : undefined,
            numberOfInstances: metadata.numberOfInstances ? parseInt(metadata.numberOfInstances) : undefined,
            modality: metadata.modality ? [{
                system: 'http://dicom.nema.org/resources/ontology/DCM',
                code: metadata.modality
            }] : undefined,
            identifier: []
        };

        if (metadata.studyInstanceUID) {
            study.identifier.push({
                system: 'urn:dicom:uid',
                value: `urn:oid:${metadata.studyInstanceUID}`
            });
        }

        if (metadata.accessionNumber) {
            study.identifier.push({
                type: {
                    coding: [{
                        system: 'http://terminology.hl7.org/CodeSystem/v2-0203',
                        code: 'ACSN'
                    }]
                },
                value: metadata.accessionNumber
            });
        }

        return study;
    }

    createPatientFromDicom(metadata) {
        if (!metadata) return null;

        const patient = {
            resourceType: 'Patient',
            identifier: [],
            name: [],
            gender: this.mapDicomGender(metadata.patientSex),
            birthDate: this.formatDicomDate(metadata.patientBirthDate)
        };

        if (metadata.patientID) {
            patient.identifier.push({
                type: {
                    coding: [{
                        system: 'http://terminology.hl7.org/CodeSystem/v2-0203',
                        code: 'MR'
                    }]
                },
                value: metadata.patientID
            });
        }

        if (metadata.patientName) {
            const parts = metadata.patientName.split('^');
            patient.name.push({
                use: 'official',
                family: parts[0] || '',
                given: parts.slice(1).filter(Boolean)
            });
        }

        return patient;
    }

    // ─── Helper Formatters ──────────────────────

    formatPatientName(patient) {
        if (!patient?.name?.length) return 'Desconocido';
        const name = patient.name[0];
        const given = name.given?.join(' ') || '';
        const family = name.family || '';
        return `${given} ${family}`.trim() || 'Desconocido';
    }

    translateGender(gender) {
        const map = { male: 'Masculino', female: 'Femenino', other: 'Otro', unknown: 'Desconocido' };
        return map[gender] || gender || '—';
    }

    mapDicomGender(dicomSex) {
        const map = { M: 'male', F: 'female', O: 'other' };
        return map[dicomSex] || 'unknown';
    }

    formatDicomDate(dicomDate) {
        if (!dicomDate || dicomDate.length < 8) return undefined;
        const clean = dicomDate.replace(/[^0-9]/g, '');
        return `${clean.substring(0, 4)}-${clean.substring(4, 6)}-${clean.substring(6, 8)}`;
    }

    mapSeverityToInterpretation(severity) {
        const map = {
            'normal': 'N', 'leve': 'L', 'mild': 'L',
            'moderado': 'H', 'moderate': 'H',
            'severo': 'HH', 'severe': 'HH', 'crítico': 'HH', 'critical': 'HH'
        };
        return map[(severity || '').toLowerCase()] || 'N';
    }

    mapFindingsToCodes(findings) {
        if (!findings || findings.length === 0) return undefined;
        return findings.map(f => ({
            coding: [{
                system: 'http://snomed.info/sct',
                display: f.description || f.finding || 'Hallazgo'
            }],
            text: f.description || f.finding
        }));
    }

    formatReportText(analysis) {
        let text = '=== REPORTE RADIOLÓGICO (IA) ===\n\n';
        text += `Tipo de Estudio: ${analysis.studyType || 'N/A'}\n`;
        text += `Fecha: ${new Date().toLocaleString()}\n`;
        text += `Modo: ${analysis.mode || 'demo'}\n\n`;

        text += '--- HALLAZGOS ---\n';
        if (analysis.findings) {
            analysis.findings.forEach((f, i) => {
                text += `${i + 1}. ${f.description || f.finding || 'Hallazgo'}\n`;
                if (f.severity) text += `   Severidad: ${f.severity}\n`;
                if (f.confidence) text += `   Confianza: ${Math.round(f.confidence * 100)}%\n`;
                text += '\n';
            });
        }

        text += '--- CONCLUSIÓN ---\n';
        text += analysis.conclusion || analysis.summary || 'Sin conclusión\n';

        return text;
    }

    // ─── Publish DICOM Metadata as FHIR ────────

    async publishCurrentStudy() {
        if (!this.baseUrl || !this.isConnected) {
            Helpers.showToast('Conecte al servidor FHIR primero', 'warning');
            return;
        }

        try {
            // Get current DICOM metadata from the viewer
            const metadata = this.viewer?.currentMetadata;
            if (!metadata) {
                Helpers.showToast('No hay estudio cargado', 'warning');
                return;
            }

            // Create or find patient
            let patientRef;
            if (this.currentPatient) {
                patientRef = `Patient/${this.currentPatient.id}`;
            } else {
                const patientResource = this.createPatientFromDicom(metadata);
                if (patientResource) {
                    const created = await this.fhirRequest('POST', 'Patient', patientResource);
                    patientRef = `Patient/${created.id}`;
                    this.currentPatient = created;
                }
            }

            // Create ImagingStudy
            const imagingStudy = this.createImagingStudyFromDicom(metadata);
            if (imagingStudy && patientRef) {
                imagingStudy.subject = { reference: patientRef };
                const created = await this.fhirRequest('POST', 'ImagingStudy', imagingStudy);
                Helpers.showToast(`ImagingStudy FHIR creado: ID ${created.id}`, 'success');
            }

        } catch (error) {
            Helpers.showToast('Error publicando estudio FHIR: ' + error.message, 'error');
        }
    }
}
