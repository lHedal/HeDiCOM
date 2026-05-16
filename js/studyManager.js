/**
 * HeDiCOM — Study Manager
 * IndexedDB persistence + Study CRUD (create, read, update, delete)
 *
 * Stores raw DICOM file ArrayBuffers in IndexedDB so studies
 * survive page reloads. Also provides edit (rename) and delete.
 */

class StudyManager {
    constructor(viewer, panelManager) {
        this.viewer = viewer;
        this.panelManager = panelManager;
        this.db = null;
        this.DB_NAME = 'DicomViewerStudies';
        this.DB_VERSION = 1;
        this.STORE_FILES = 'dicomFiles';
        this.STORE_STUDIES = 'studies';

        // In-memory registry of loaded studies
        // Map<studyId, { id, customName, customDescription, metadata, seriesMap, imageIds, fileCount, dateAdded }>
        this.studies = new Map();

        /** ID of the currently active/displayed study */
        this.currentStudyId = null;
    }

    // ─── Initialization ──────────────────────────

    async initialize() {
        await this._openDB();
        this._buildStudyListUI();
        this._buildEditModal();
        this._bindEvents();

        // Restore persisted studies
        await this._restoreStudies();

        console.log('[StudyManager] Initialized');
    }

    // ─── IndexedDB ───────────────────────────────

    _openDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

            request.onupgradeneeded = (e) => {
                const db = e.target.result;

                // Store for raw DICOM file buffers
                if (!db.objectStoreNames.contains(this.STORE_FILES)) {
                    const fileStore = db.createObjectStore(this.STORE_FILES, { keyPath: 'id' });
                    fileStore.createIndex('studyId', 'studyId', { unique: false });
                }

                // Store for study metadata / custom names
                if (!db.objectStoreNames.contains(this.STORE_STUDIES)) {
                    db.createObjectStore(this.STORE_STUDIES, { keyPath: 'id' });
                }
            };

            request.onsuccess = (e) => {
                this.db = e.target.result;
                resolve();
            };

            request.onerror = (e) => {
                console.error('[StudyManager] IndexedDB error:', e.target.error);
                resolve(); // Continue without persistence
            };
        });
    }

    /** Save a study's file buffers to IndexedDB */
    async _saveFilesToDB(studyId, files) {
        if (!this.db) return;

        // Pre-read ALL file buffers before opening the transaction.
        // IndexedDB transactions auto-commit when microtasks yield,
        // so we cannot use 'await' inside the transaction loop.
        const entries = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const buffer = await file.arrayBuffer();
            entries.push({
                id: `${studyId}_${i}`,
                studyId: studyId,
                fileName: file.name,
                fileSize: file.size,
                buffer: buffer,
                index: i
            });
        }

        // Now write everything synchronously inside one transaction
        const tx = this.db.transaction(this.STORE_FILES, 'readwrite');
        const store = tx.objectStore(this.STORE_FILES);
        for (const entry of entries) {
            store.put(entry);
        }

        return new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    }

    /** Save study metadata to IndexedDB */
    async _saveStudyToDB(studyRecord) {
        if (!this.db) return;
        const tx = this.db.transaction(this.STORE_STUDIES, 'readwrite');
        tx.objectStore(this.STORE_STUDIES).put(studyRecord);
        return new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    }

    /** Load all study records from DB */
    async _getAllStudiesFromDB() {
        if (!this.db) return [];
        const tx = this.db.transaction(this.STORE_STUDIES, 'readonly');
        const store = tx.objectStore(this.STORE_STUDIES);
        return new Promise((resolve, reject) => {
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    /** Load file buffers for a study from DB */
    async _getFilesForStudy(studyId) {
        if (!this.db) return [];
        const tx = this.db.transaction(this.STORE_FILES, 'readonly');
        const store = tx.objectStore(this.STORE_FILES);
        const index = store.index('studyId');
        return new Promise((resolve, reject) => {
            const req = index.getAll(studyId);
            req.onsuccess = () => {
                const results = req.result || [];
                results.sort((a, b) => a.index - b.index);
                resolve(results);
            };
            req.onerror = () => reject(req.error);
        });
    }

    /** Delete a study's files and record from DB */
    async _deleteStudyFromDB(studyId) {
        if (!this.db) return;

        // Delete files
        const filesTx = this.db.transaction(this.STORE_FILES, 'readwrite');
        const filesStore = filesTx.objectStore(this.STORE_FILES);
        const filesIndex = filesStore.index('studyId');

        await new Promise((resolve, reject) => {
            const req = filesIndex.getAllKeys(studyId);
            req.onsuccess = () => {
                const keys = req.result || [];
                keys.forEach(k => filesStore.delete(k));
                filesTx.oncomplete = resolve;
                filesTx.onerror = () => reject(filesTx.error);
            };
            req.onerror = () => reject(req.error);
        });

        // Delete study record
        const studyTx = this.db.transaction(this.STORE_STUDIES, 'readwrite');
        studyTx.objectStore(this.STORE_STUDIES).delete(studyId);
        return new Promise((resolve, reject) => {
            studyTx.oncomplete = resolve;
            studyTx.onerror = () => reject(studyTx.error);
        });
    }

    // ─── Study Persistence ───────────────────────

    /**
     * Persist a newly loaded study (called from app.js after loadFiles)
     * @param {File[]} files - Original File objects
     * @param {Object} metadata - DICOM metadata from viewer
     * @param {string[]} imageIds - Cornerstone imageIds
     */
    async persistStudy(files, metadata, imageIds) {
        const studyUID = metadata?.studyInstanceUID || `local_${Date.now()}`;
        const studyId = `study_${studyUID}`;

        // Check if already persisted (e.g. same study loaded again)
        if (this.studies.has(studyId)) {
            // Just update the imageIds reference and select it
            const existing = this.studies.get(studyId);
            existing.imageIds = imageIds;
            this._selectStudyInUI(studyId);
            return studyId;
        }

        const studyRecord = {
            id: studyId,
            studyUID: studyUID,
            customName: '',
            customDescription: '',
            patientName: metadata?.patientName || 'Desconocido',
            patientId: metadata?.patientId || '',
            studyDate: metadata?.studyDate || '',
            studyDescription: metadata?.studyDescription || '',
            modality: metadata?.modality || '',
            bodyPart: metadata?.bodyPart || '',
            seriesDescription: metadata?.seriesDescription || '',
            institution: metadata?.institution || '',
            fileCount: files.length,
            imageCount: imageIds.length,
            dateAdded: new Date().toISOString()
        };

        // Save in memory
        this.studies.set(studyId, {
            ...studyRecord,
            imageIds: imageIds,
            metadata: metadata
        });

        // Save to IndexedDB (async, don't block UI)
        try {
            await this._saveFilesToDB(studyId, files);
            await this._saveStudyToDB(studyRecord);
            console.log(`[StudyManager] Persisted study: ${studyRecord.patientName} (${files.length} files)`);
        } catch (err) {
            console.error('[StudyManager] Failed to persist study:', err);
        }

        // Add to UI
        this._addStudyToUI(studyRecord, true);

        return studyId;
    }

    /** Restore all studies from IndexedDB on page load */
    async _restoreStudies() {
        try {
            const studyRecords = await this._getAllStudiesFromDB();
            if (studyRecords.length === 0) return;

            Helpers.showToast(`Restaurando ${studyRecords.length} estudio(s)...`, 'info');

            for (const record of studyRecords) {
                // Add to UI immediately (before loading files)
                this._addStudyToUI(record, false);
                this.studies.set(record.id, { ...record, imageIds: [], metadata: null });
            }

            // Auto-load the last added study
            const lastStudy = studyRecords[studyRecords.length - 1];
            if (lastStudy) {
                await this.loadStudyFromDB(lastStudy.id);
            }

        } catch (err) {
            console.error('[StudyManager] Failed to restore studies:', err);
        }
    }

    /** Load a study's files from IndexedDB and display */
    async loadStudyFromDB(studyId) {
        const study = this.studies.get(studyId);
        if (!study) return;

        // If already loaded in memory with imageIds, just display
        if (study.imageIds && study.imageIds.length > 0) {
            await this.viewer.displayImageStack(study.imageIds);
            this._selectStudyInUI(studyId);
            return;
        }

        try {
            Helpers.setStatus('Restaurando estudio desde caché...');
            const fileRecords = await this._getFilesForStudy(studyId);

            if (fileRecords.length === 0) {
                Helpers.showToast('No se encontraron archivos para este estudio', 'warning');
                // Remove broken study
                await this.deleteStudy(studyId, true);
                return;
            }

            // Reconstruct File objects and load into cornerstone
            const imageIds = [];
            const reconstructedFiles = [];
            for (const rec of fileRecords) {
                const blob = new Blob([rec.buffer], { type: 'application/dicom' });
                const file = new File([blob], rec.fileName, { type: 'application/dicom' });
                const imageId = cornerstoneWADOImageLoader.wadouri.fileManager.add(file);
                imageIds.push(imageId);
                reconstructedFiles.push(file);
            }

            // Store reconstructed files in app for AI segmentation
            if (window.app) {
                window.app._currentDicomFiles = reconstructedFiles;
                console.log(`[StudyManager] Reconstructed ${reconstructedFiles.length} files for AI`);
            }

            // Update in-memory record
            study.imageIds = imageIds;

            // Display
            await this.viewer.displayImageStack(imageIds);

            // Update metadata from loaded image
            const vp = this.viewer.getActiveViewport();
            if (vp && vp.metadata) {
                study.metadata = vp.metadata;
            }

            this._selectStudyInUI(studyId);
            Helpers.setStatus(`Estudio restaurado: ${study.customName || study.patientName}`);

        } catch (err) {
            console.error('[StudyManager] Failed to load study from DB:', err);
            Helpers.showToast('Error al restaurar estudio: ' + err.message, 'error');
        }
    }

    // ─── CRUD Operations ─────────────────────────

    /** Delete a study */
    async deleteStudy(studyId, skipConfirm = false) {
        const study = this.studies.get(studyId);
        if (!study) return;

        const name = study.customName || study.patientName || 'este estudio';

        if (!skipConfirm) {
            const confirmed = confirm(`¿Eliminar "${name}"?\nEsta acción no se puede deshacer.`);
            if (!confirmed) return;
        }

        // Remove from DB
        try {
            await this._deleteStudyFromDB(studyId);
        } catch (err) {
            console.error('[StudyManager] Failed to delete from DB:', err);
        }

        // Remove from memory
        this.studies.delete(studyId);

        // Remove from panel UI
        const el = document.querySelector(`.study-list-item[data-study-id="${studyId}"]`);
        if (el) el.remove();

        // Update count
        this._updateStudyCount();

        // If this was the active study, clear the viewport
        const vp = this.viewer.getActiveViewport();
        if (vp && vp.isLoaded) {
            // Check if the viewport's imageIds match the deleted study
            if (study.imageIds && study.imageIds.length > 0) {
                const vpFirstId = vp.imageIds?.[0];
                const studyFirstId = study.imageIds[0];
                if (vpFirstId === studyFirstId) {
                    // Clear the viewport - load another study or show empty state
                    this._loadNextOrClear(studyId);
                }
            }
        }

        // Also remove from panelManager.currentSeries
        if (this.panelManager) {
            const seriesUID = study.metadata?.seriesInstanceUID;
            if (seriesUID) {
                this.panelManager.currentSeries = this.panelManager.currentSeries.filter(
                    s => s.uid !== seriesUID
                );
                // Remove from series list DOM
                const seriesEl = document.querySelector(`.series-item[data-series-uid="${seriesUID}"]`);
                if (seriesEl) seriesEl.remove();
                const countEl = document.getElementById('series-count');
                if (countEl) countEl.textContent = this.panelManager.currentSeries.length;
            }
        }

        Helpers.showToast(`Estudio "${name}" eliminado`, 'success');
    }

    /** Open the edit modal for a study */
    editStudy(studyId) {
        const study = this.studies.get(studyId);
        if (!study) return;

        this._currentEditStudyId = studyId;

        const modal = document.getElementById('study-edit-modal');
        if (!modal) return;

        // Populate fields
        document.getElementById('edit-study-name').value = study.customName || study.patientName || '';
        document.getElementById('edit-study-desc').value = study.customDescription || study.studyDescription || '';
        document.getElementById('edit-study-patient-id').value = study.patientId || '';
        document.getElementById('edit-study-modality').value = study.modality || '';
        document.getElementById('edit-study-body-part').value = study.bodyPart || '';

        // Show original info
        const origInfo = document.getElementById('edit-study-original-info');
        if (origInfo) {
            origInfo.innerHTML = `
                <div class="info-row"><span class="info-label">Paciente original:</span><span class="info-value">${study.patientName || '—'}</span></div>
                <div class="info-row"><span class="info-label">Fecha del estudio:</span><span class="info-value">${study.studyDate || '—'}</span></div>
                <div class="info-row"><span class="info-label">Imágenes:</span><span class="info-value">${study.imageCount || study.fileCount || '—'}</span></div>
                <div class="info-row"><span class="info-label">Institución:</span><span class="info-value">${study.institution || '—'}</span></div>
                <div class="info-row"><span class="info-label">Añadido:</span><span class="info-value">${study.dateAdded ? new Date(study.dateAdded).toLocaleString() : '—'}</span></div>
            `;
        }

        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('active'), 10);

        // Focus first field
        document.getElementById('edit-study-name')?.focus();
    }

    /** Save edits from the edit modal */
    async _saveStudyEdits() {
        const studyId = this._currentEditStudyId;
        if (!studyId) return;

        const study = this.studies.get(studyId);
        if (!study) return;

        const newName = document.getElementById('edit-study-name')?.value.trim() || '';
        const newDesc = document.getElementById('edit-study-desc')?.value.trim() || '';
        const newPatientId = document.getElementById('edit-study-patient-id')?.value.trim() || '';
        const newModality = document.getElementById('edit-study-modality')?.value.trim() || '';
        const newBodyPart = document.getElementById('edit-study-body-part')?.value.trim() || '';

        // Update in memory
        study.customName = newName;
        study.customDescription = newDesc;
        if (newPatientId) study.patientId = newPatientId;
        if (newModality) study.modality = newModality;
        if (newBodyPart) study.bodyPart = newBodyPart;

        // Update in DB
        try {
            const dbRecord = { ...study };
            delete dbRecord.imageIds;
            delete dbRecord.metadata;
            await this._saveStudyToDB(dbRecord);
        } catch (err) {
            console.error('[StudyManager] Failed to save edits:', err);
        }

        // Update UI card
        this._updateStudyCardUI(studyId);

        // Update patient/study info panels if this is the active study
        this._updatePanelInfoIfActive(studyId);

        // Close modal
        this._closeEditModal();

        Helpers.showToast('Estudio actualizado correctamente', 'success');
    }

    _closeEditModal() {
        const modal = document.getElementById('study-edit-modal');
        if (modal) {
            modal.classList.remove('active');
            setTimeout(() => modal.style.display = 'none', 300);
        }
        this._currentEditStudyId = null;
    }

    // ─── UI Construction ─────────────────────────

    _buildStudyListUI() {
        // Inject study list section BEFORE patient info section
        const patientSection = document.getElementById('patient-info-section');
        if (!patientSection) return;

        const studyListSection = document.createElement('div');
        studyListSection.className = 'panel-section';
        studyListSection.id = 'study-list-section';
        studyListSection.innerHTML = `
            <div class="section-header study-list-header">
                <i class="fas fa-folder-open"></i>
                <span>Estudios cargados</span>
                <span class="series-count" id="study-list-count">0</span>
            </div>
            <div class="section-body">
                <div id="study-list" class="study-list">
                    <div class="info-placeholder" id="study-list-placeholder">
                        <i class="fas fa-folder-plus"></i>
                        <p>Sin estudios cargados</p>
                    </div>
                </div>
            </div>
        `;

        patientSection.parentNode.insertBefore(studyListSection, patientSection);
    }

    _buildEditModal() {
        // Create the edit modal
        const modal = document.createElement('div');
        modal.id = 'study-edit-modal';
        modal.className = 'modal-overlay study-edit-modal';
        modal.innerHTML = `
            <div class="study-edit-container">
                <div class="study-edit-header">
                    <h3><i class="fas fa-edit"></i> Editar Estudio</h3>
                    <button class="modal-close-btn" id="study-edit-close">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                <div class="study-edit-body">
                    <div class="edit-form-group">
                        <label for="edit-study-name">Nombre / Paciente</label>
                        <input type="text" id="edit-study-name" placeholder="Nombre del paciente o alias">
                    </div>
                    <div class="edit-form-group">
                        <label for="edit-study-desc">Descripción del estudio</label>
                        <input type="text" id="edit-study-desc" placeholder="Descripción del estudio">
                    </div>
                    <div class="edit-form-row">
                        <div class="edit-form-group">
                            <label for="edit-study-patient-id">ID Paciente</label>
                            <input type="text" id="edit-study-patient-id" placeholder="ID">
                        </div>
                        <div class="edit-form-group">
                            <label for="edit-study-modality">Modalidad</label>
                            <input type="text" id="edit-study-modality" placeholder="CT, MR, US...">
                        </div>
                        <div class="edit-form-group">
                            <label for="edit-study-body-part">Parte del cuerpo</label>
                            <input type="text" id="edit-study-body-part" placeholder="Cabeza, Tórax...">
                        </div>
                    </div>
                    <div class="edit-original-info">
                        <div class="edit-original-title">Información original DICOM</div>
                        <div id="edit-study-original-info"></div>
                    </div>
                </div>
                <div class="study-edit-footer">
                    <button class="btn-secondary" id="study-edit-cancel">Cancelar</button>
                    <button class="btn-primary" id="study-edit-save">
                        <i class="fas fa-save"></i> Guardar cambios
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    _bindEvents() {
        // Edit modal buttons
        document.getElementById('study-edit-close')?.addEventListener('click', () => this._closeEditModal());
        document.getElementById('study-edit-cancel')?.addEventListener('click', () => this._closeEditModal());
        document.getElementById('study-edit-save')?.addEventListener('click', () => this._saveStudyEdits());

        // Close on overlay click
        document.getElementById('study-edit-modal')?.addEventListener('click', (e) => {
            if (e.target.id === 'study-edit-modal') this._closeEditModal();
        });

        // ESC to close
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const modal = document.getElementById('study-edit-modal');
                if (modal && modal.style.display === 'flex') {
                    this._closeEditModal();
                }
            }
        });
    }

    // ─── UI Rendering ────────────────────────────

    _addStudyToUI(record, isActive) {
        const list = document.getElementById('study-list');
        if (!list) return;

        // Remove placeholder
        const placeholder = document.getElementById('study-list-placeholder');
        if (placeholder) placeholder.remove();

        const displayName = record.customName || record.patientName || 'Sin nombre';
        const displayDesc = record.customDescription || record.studyDescription || record.seriesDescription || record.modality || '';
        const dateStr = record.studyDate || '';
        const fileInfo = `${record.imageCount || record.fileCount || '?'} img`;

        const card = document.createElement('div');
        card.className = `study-list-item${isActive ? ' active' : ''}`;
        card.dataset.studyId = record.id;
        card.innerHTML = `
            <div class="study-card-body">
                <div class="study-card-icon">
                    <i class="fas fa-${this._getModalityIcon(record.modality)}"></i>
                </div>
                <div class="study-card-info">
                    <div class="study-card-name">${this._escapeHtml(displayName)}</div>
                    <div class="study-card-detail">${this._escapeHtml(displayDesc)}</div>
                    <div class="study-card-meta">
                        <span>${this._escapeHtml(record.modality || '')}</span>
                        ${dateStr ? `<span>· ${this._escapeHtml(dateStr)}</span>` : ''}
                        <span>· ${fileInfo}</span>
                    </div>
                </div>
                <div class="study-card-actions">
                    <button class="study-action-btn study-edit-btn" data-action="edit" title="Editar estudio">
                        <i class="fas fa-pen"></i>
                    </button>
                    <button class="study-action-btn study-delete-btn" data-action="delete" title="Eliminar estudio">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
        `;

        // Click to load study
        card.addEventListener('click', (e) => {
            if (e.target.closest('.study-action-btn')) return; // Don't trigger on action buttons
            this.loadStudyFromDB(record.id);
        });

        // Edit button
        card.querySelector('[data-action="edit"]').addEventListener('click', (e) => {
            e.stopPropagation();
            this.editStudy(record.id);
        });

        // Delete button
        card.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
            e.stopPropagation();
            this.deleteStudy(record.id);
        });

        list.appendChild(card);
        this._updateStudyCount();
    }

    _selectStudyInUI(studyId) {
        this.currentStudyId = studyId;
        document.querySelectorAll('.study-list-item').forEach(el => {
            el.classList.toggle('active', el.dataset.studyId === studyId);
        });
    }

    /**
     * Get raw DICOM file ArrayBuffers for the currently loaded study.
     * Returns an array of { fileName, buffer } objects, or [] if unavailable.
     */
    async getCurrentStudyFiles() {
        // Try the explicitly tracked currentStudyId first
        let studyId = this.currentStudyId;

        // Fallback: find any study that has imageIds loaded (the "active" one)
        if (!studyId) {
            for (const [id, study] of this.studies) {
                if (study.imageIds && study.imageIds.length > 0) {
                    studyId = id;
                    this.currentStudyId = id; // remember for next time
                    break;
                }
            }
        }

        if (!studyId) {
            console.log('[StudyManager] No current study found');
            return [];
        }

        try {
            const records = await this._getFilesForStudy(studyId);
            console.log(`[StudyManager] getCurrentStudyFiles: ${records.length} files for ${studyId}`);
            return records;
        } catch (err) {
            console.error('[StudyManager] getCurrentStudyFiles error:', err);
            return [];
        }
    }

    _updateStudyCardUI(studyId) {
        const study = this.studies.get(studyId);
        if (!study) return;

        const card = document.querySelector(`.study-list-item[data-study-id="${studyId}"]`);
        if (!card) return;

        const displayName = study.customName || study.patientName || 'Sin nombre';
        const displayDesc = study.customDescription || study.studyDescription || study.seriesDescription || '';

        const nameEl = card.querySelector('.study-card-name');
        if (nameEl) nameEl.textContent = displayName;

        const descEl = card.querySelector('.study-card-detail');
        if (descEl) descEl.textContent = displayDesc;
    }

    _updatePanelInfoIfActive(studyId) {
        const study = this.studies.get(studyId);
        if (!study || !this.panelManager) return;

        // Check if this is the currently displayed study
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded) return;

        const vpFirstId = vp.imageIds?.[0];
        const studyFirstId = study.imageIds?.[0];
        if (vpFirstId !== studyFirstId) return;

        // Update patient info panel with custom name if set
        const patientContainer = document.getElementById('patient-info');
        if (patientContainer) {
            const nameEl = patientContainer.querySelector('#patient-name');
            if (nameEl && study.customName) {
                nameEl.textContent = study.customName;
            }
        }

        // Update study info panel with custom description if set
        const studyContainer = document.getElementById('study-info');
        if (studyContainer && study.customDescription) {
            const descRows = studyContainer.querySelectorAll('.info-row');
            for (const row of descRows) {
                const label = row.querySelector('.info-label');
                if (label && label.textContent.includes('Descripción')) {
                    const val = row.querySelector('.info-value');
                    if (val) val.textContent = study.customDescription;
                    break;
                }
            }
        }
    }

    _loadNextOrClear(deletedStudyId) {
        // Try to load another study
        for (const [id, study] of this.studies) {
            if (id !== deletedStudyId) {
                this.loadStudyFromDB(id);
                return;
            }
        }

        // No studies left — clear viewport and show drop zone
        const vp = this.viewer.getActiveViewport();
        if (vp) {
            vp.imageIds = [];
            vp.isLoaded = false;
            vp.metadata = null;
        }

        const dropZone = document.getElementById('drop-zone');
        if (dropZone) dropZone.classList.remove('hidden');

        // Clear panels
        const patientInfo = document.getElementById('patient-info');
        if (patientInfo) patientInfo.innerHTML = '<div class="info-placeholder"><i class="fas fa-file-medical-alt"></i><p>Cargue un archivo DICOM para ver la información del paciente</p></div>';

        const studyInfo = document.getElementById('study-info');
        if (studyInfo) studyInfo.innerHTML = '<div class="info-placeholder"><p>Sin estudio cargado</p></div>';

        const seriesList = document.getElementById('series-list');
        if (seriesList) seriesList.innerHTML = '<div class="info-placeholder"><i class="fas fa-images"></i><p>Sin series disponibles</p></div>';

        const countEl = document.getElementById('series-count');
        if (countEl) countEl.textContent = '0';

        if (this.panelManager) this.panelManager.currentSeries = [];

        // Show placeholder in study list
        const studyList = document.getElementById('study-list');
        if (studyList && studyList.children.length === 0) {
            studyList.innerHTML = '<div class="info-placeholder" id="study-list-placeholder"><i class="fas fa-folder-plus"></i><p>Sin estudios cargados</p></div>';
        }
    }

    _updateStudyCount() {
        const countEl = document.getElementById('study-list-count');
        if (countEl) countEl.textContent = this.studies.size;
    }

    _getModalityIcon(modality) {
        const map = {
            'CT': 'x-ray', 'MR': 'brain', 'US': 'wave-square',
            'CR': 'file-image', 'DX': 'file-image', 'MG': 'file-image',
            'NM': 'atom', 'PT': 'atom', 'XA': 'heartbeat',
            'RF': 'video', 'SC': 'camera', 'OT': 'file-medical'
        };
        return map[(modality || '').toUpperCase()] || 'file-medical-alt';
    }

    _escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}
