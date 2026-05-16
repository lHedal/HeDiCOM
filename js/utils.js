/**
 * HeDiCOM — Utility Functions
 * Helper functions for the HeDiCOM application
 */

const DicomUtils = {
    /**
     * DICOM Tag Dictionary - Common tags used for display
     */
    tagDictionary: {
        'x00080005': 'Specific Character Set',
        'x00080008': 'Image Type',
        'x00080016': 'SOP Class UID',
        'x00080018': 'SOP Instance UID',
        'x00080020': 'Study Date',
        'x00080021': 'Series Date',
        'x00080022': 'Acquisition Date',
        'x00080023': 'Content Date',
        'x00080030': 'Study Time',
        'x00080031': 'Series Time',
        'x00080050': 'Accession Number',
        'x00080060': 'Modality',
        'x00080070': 'Manufacturer',
        'x00080080': 'Institution Name',
        'x00080090': 'Referring Physician Name',
        'x00080103': 'Coding Scheme Version',
        'x00081030': 'Study Description',
        'x0008103e': 'Series Description',
        'x00081040': 'Institutional Department Name',
        'x00081050': 'Performing Physician Name',
        'x00081070': 'Operators Name',
        'x00081090': 'Manufacturer Model Name',
        'x00100010': 'Patient Name',
        'x00100020': 'Patient ID',
        'x00100030': 'Patient Birth Date',
        'x00100040': 'Patient Sex',
        'x00101010': 'Patient Age',
        'x00101020': 'Patient Size',
        'x00101030': 'Patient Weight',
        'x00180015': 'Body Part Examined',
        'x00180050': 'Slice Thickness',
        'x00180060': 'KVP',
        'x00180088': 'Spacing Between Slices',
        'x00181030': 'Protocol Name',
        'x00181110': 'Distance Source to Detector',
        'x00181111': 'Distance Source to Patient',
        'x00181150': 'Exposure Time',
        'x00181151': 'X-Ray Tube Current',
        'x00181152': 'Exposure',
        'x00200010': 'Study ID',
        'x00200011': 'Series Number',
        'x00200012': 'Acquisition Number',
        'x00200013': 'Instance Number',
        'x00200020': 'Patient Orientation',
        'x00200032': 'Image Position (Patient)',
        'x00200037': 'Image Orientation (Patient)',
        'x00200052': 'Frame of Reference UID',
        'x00201041': 'Slice Location',
        'x00280002': 'Samples Per Pixel',
        'x00280004': 'Photometric Interpretation',
        'x00280008': 'Number of Frames',
        'x00280010': 'Rows',
        'x00280011': 'Columns',
        'x00280030': 'Pixel Spacing',
        'x00280100': 'Bits Allocated',
        'x00280101': 'Bits Stored',
        'x00280102': 'High Bit',
        'x00280103': 'Pixel Representation',
        'x00280120': 'Pixel Padding Value',
        'x00281050': 'Window Center',
        'x00281051': 'Window Width',
        'x00281052': 'Rescale Intercept',
        'x00281053': 'Rescale Slope',
        'x00281054': 'Rescale Type',
        'x00281055': 'Window Center & Width Explanation',
        'x00282110': 'Lossy Image Compression',
        'x00400275': 'Request Attributes Sequence',
        'x7fe00010': 'Pixel Data'
    },

    /**
     * Get DICOM tag name from tag ID
     */
    getTagName(tagId) {
        const tag = tagId.toLowerCase().replace(/[^0-9a-f]/g, '');
        const key = 'x' + tag;
        return this.tagDictionary[key] || `Unknown (${tagId})`;
    },

    /**
     * Format DICOM date (YYYYMMDD) to readable format
     */
    formatDate(dicomDate) {
        if (!dicomDate || dicomDate.length < 8) return dicomDate || '—';
        const year = dicomDate.substring(0, 4);
        const month = dicomDate.substring(4, 6);
        const day = dicomDate.substring(6, 8);
        return `${day}/${month}/${year}`;
    },

    /**
     * Format DICOM time (HHMMSS.ffffff) to readable format
     */
    formatTime(dicomTime) {
        if (!dicomTime || dicomTime.length < 6) return dicomTime || '—';
        const hours = dicomTime.substring(0, 2);
        const minutes = dicomTime.substring(2, 4);
        const seconds = dicomTime.substring(4, 6);
        return `${hours}:${minutes}:${seconds}`;
    },

    /**
     * Format patient name from DICOM format (Last^First^Middle)
     */
    formatPatientName(name) {
        if (!name) return 'Anónimo';
        return name.replace(/\^/g, ', ').replace(/=/g, ' ');
    },

    /**
     * Get string value from DICOM dataset
     */
    getString(dataSet, tag) {
        try {
            const element = dataSet.elements[tag];
            if (!element) return null;
            return dataSet.string(tag) || null;
        } catch (e) {
            return null;
        }
    },

    /**
     * Get numeric value from DICOM dataset
     */
    getNumber(dataSet, tag) {
        try {
            const val = dataSet.string(tag);
            if (val === undefined || val === null) return null;
            const num = parseFloat(val);
            return isNaN(num) ? null : num;
        } catch (e) {
            return null;
        }
    },

    /**
     * Extract key metadata from a DICOM image
     */
    extractMetadata(dataSet) {
        return {
            // Patient
            patientName: this.formatPatientName(this.getString(dataSet, 'x00100010')),
            patientId: this.getString(dataSet, 'x00100020') || '—',
            patientBirthDate: this.formatDate(this.getString(dataSet, 'x00100030')),
            patientSex: this.getString(dataSet, 'x00100040') || '—',
            patientAge: this.getString(dataSet, 'x00101010') || '—',

            // Study
            studyDate: this.formatDate(this.getString(dataSet, 'x00080020')),
            studyTime: this.formatTime(this.getString(dataSet, 'x00080030')),
            studyDescription: this.getString(dataSet, 'x00081030') || '—',
            studyId: this.getString(dataSet, 'x00200010') || '—',
            accessionNumber: this.getString(dataSet, 'x00080050') || '—',
            referringPhysician: this.formatPatientName(this.getString(dataSet, 'x00080090')),

            // Series
            seriesDescription: this.getString(dataSet, 'x0008103e') || '—',
            seriesNumber: this.getString(dataSet, 'x00200011') || '—',
            modality: this.getString(dataSet, 'x00080060') || '—',
            bodyPart: this.getString(dataSet, 'x00180015') || '—',
            protocolName: this.getString(dataSet, 'x00181030') || '—',

            // Instance
            instanceNumber: this.getString(dataSet, 'x00200013') || '—',
            sliceLocation: this.getNumber(dataSet, 'x00201041'),
            sliceThickness: this.getNumber(dataSet, 'x00180050'),
            numberOfFrames: this.getNumber(dataSet, 'x00280008') || 1,

            // Image
            rows: this.getNumber(dataSet, 'x00280010') || 0,
            columns: this.getNumber(dataSet, 'x00280011') || 0,
            bitsAllocated: this.getNumber(dataSet, 'x00280100') || 0,
            bitsStored: this.getNumber(dataSet, 'x00280101') || 0,
            pixelSpacing: this.getString(dataSet, 'x00280030'),
            photometricInterpretation: this.getString(dataSet, 'x00280004') || '—',
            pixelRepresentation: this.getNumber(dataSet, 'x00280103'),
            rescaleSlope: this.getNumber(dataSet, 'x00281053') || 1,
            rescaleIntercept: this.getNumber(dataSet, 'x00281052') || 0,
            windowCenter: this.getNumber(dataSet, 'x00281050'),
            windowWidth: this.getNumber(dataSet, 'x00281051'),

            // Equipment
            institution: this.getString(dataSet, 'x00080080') || '—',
            manufacturer: this.getString(dataSet, 'x00080070') || '—',
            modelName: this.getString(dataSet, 'x00081090') || '—',

            // Orientation
            imagePosition: this.getString(dataSet, 'x00200032'),
            imageOrientation: this.getString(dataSet, 'x00200037'),
            patientOrientation: this.getString(dataSet, 'x00200020'),

            // UIDs
            studyInstanceUID: this.getString(dataSet, 'x0020000d'),
            seriesInstanceUID: this.getString(dataSet, 'x0020000e'),
            sopInstanceUID: this.getString(dataSet, 'x00080018'),
            sopClassUID: this.getString(dataSet, 'x00080016'),
            transferSyntaxUID: this.getString(dataSet, 'x00020010')
        };
    },

    /**
     * Get all DICOM tags as array of objects for metadata display
     */
    getAllTags(dataSet) {
        const tags = [];
        for (const tag in dataSet.elements) {
            const element = dataSet.elements[tag];
            const tagName = this.getTagName(tag);
            let value = '';

            try {
                if (element.length <= 256 && tag !== 'x7fe00010') {
                    value = dataSet.string(tag) || '';
                    if (value.length > 200) {
                        value = value.substring(0, 200) + '...';
                    }
                } else if (tag === 'x7fe00010') {
                    value = `[Pixel Data - ${element.length} bytes]`;
                } else {
                    value = `[Data - ${element.length} bytes]`;
                }
            } catch (e) {
                value = `[Binary - ${element.length} bytes]`;
            }

            const group = tag.substring(1, 5);
            const elem = tag.substring(5, 9);
            tags.push({
                tag: `(${group},${elem})`,
                name: tagName,
                vr: element.vr || '—',
                value: value,
                length: element.length
            });
        }
        return tags.sort((a, b) => a.tag.localeCompare(b.tag));
    },

    /**
     * Compute orientation labels from Image Orientation (Patient)
     */
    getOrientationLabels(imageOrientation) {
        if (!imageOrientation) return { top: '', bottom: '', left: '', right: '' };

        const parts = imageOrientation.split('\\').map(Number);
        if (parts.length < 6) return { top: '', bottom: '', left: '', right: '' };

        const rowCosines = { x: parts[0], y: parts[1], z: parts[2] };
        const colCosines = { x: parts[3], y: parts[4], z: parts[5] };

        function getLabel(cosines) {
            let label = '';
            const abs = { x: Math.abs(cosines.x), y: Math.abs(cosines.y), z: Math.abs(cosines.z) };
            if (abs.x > 0.5) label += cosines.x > 0 ? 'L' : 'R';
            if (abs.y > 0.5) label += cosines.y > 0 ? 'P' : 'A';
            if (abs.z > 0.5) label += cosines.z > 0 ? 'S' : 'I';
            return label;
        }

        const rowLabel = getLabel(rowCosines);
        const colLabel = getLabel(colCosines);

        function opposite(label) {
            return label.split('').map(c => {
                switch (c) {
                    case 'L': return 'R'; case 'R': return 'L';
                    case 'A': return 'P'; case 'P': return 'A';
                    case 'S': return 'I'; case 'I': return 'S';
                    default: return c;
                }
            }).join('');
        }

        return {
            right: rowLabel,
            left: opposite(rowLabel),
            bottom: colLabel,
            top: opposite(colLabel)
        };
    },

    /**
     * Get transfer syntax name from UID
     */
    getTransferSyntaxName(uid) {
        const syntaxMap = {
            '1.2.840.10008.1.2': 'Implicit VR Little Endian',
            '1.2.840.10008.1.2.1': 'Explicit VR Little Endian',
            '1.2.840.10008.1.2.1.99': 'Deflated Explicit VR Little Endian',
            '1.2.840.10008.1.2.2': 'Explicit VR Big Endian',
            '1.2.840.10008.1.2.4.50': 'JPEG Baseline',
            '1.2.840.10008.1.2.4.51': 'JPEG Extended',
            '1.2.840.10008.1.2.4.57': 'JPEG Lossless',
            '1.2.840.10008.1.2.4.70': 'JPEG Lossless SV1',
            '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless',
            '1.2.840.10008.1.2.4.81': 'JPEG-LS Lossy',
            '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
            '1.2.840.10008.1.2.4.91': 'JPEG 2000',
            '1.2.840.10008.1.2.5': 'RLE Lossless',
        };
        return syntaxMap[uid] || uid || 'Desconocido';
    }
};

/**
 * General Helper Utilities
 */
const Helpers = {
    /**
     * Format bytes to human-readable string
     */
    formatBytes(bytes, decimals = 1) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(decimals)) + ' ' + sizes[i];
    },

    /**
     * Generate unique ID
     */
    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
    },

    /**
     * Debounce function
     */
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },

    /**
     * Throttle function
     */
    throttle(func, limit) {
        let inThrottle;
        return function (...args) {
            if (!inThrottle) {
                func.apply(this, args);
                inThrottle = true;
                setTimeout(() => inThrottle = false, limit);
            }
        };
    },

    /**
     * Show toast notification
     */
    showToast(message, type = 'info', duration = 3000) {
        let container = document.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const icons = {
            success: 'fa-check-circle',
            error: 'fa-exclamation-circle',
            warning: 'fa-exclamation-triangle',
            info: 'fa-info-circle'
        };

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i><span>${message}</span>`;
        container.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('toast-out');
            setTimeout(() => toast.remove(), 300);
        }, duration);
    },

    /**
     * Set status bar message
     */
    setStatus(message) {
        const el = document.getElementById('status-message');
        if (el) el.textContent = message;
    },

    /**
     * Update status bar item
     */
    updateStatusItem(id, text) {
        const el = document.getElementById(id);
        if (el) {
            const span = el.querySelector('span');
            if (span) span.textContent = text;
        }
    },

    /**
     * Download data as file
     */
    downloadFile(data, filename, mimeType) {
        const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    /**
     * Canvas to blob helper
     */
    canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
        return new Promise(resolve => {
            canvas.toBlob(resolve, type, quality);
        });
    },

    /**
     * Load JSON file
     */
    async loadJSON(url) {
        try {
            const response = await fetch(url);
            return await response.json();
        } catch (e) {
            console.error('Error loading JSON:', url, e);
            return null;
        }
    },

    /**
     * Deep clone an object
     */
    deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    },

    /**
     * Event emitter mixin
     */
    createEventEmitter() {
        const listeners = {};
        return {
            on(event, callback) {
                if (!listeners[event]) listeners[event] = [];
                listeners[event].push(callback);
            },
            off(event, callback) {
                if (!listeners[event]) return;
                listeners[event] = listeners[event].filter(cb => cb !== callback);
            },
            emit(event, data) {
                if (!listeners[event]) return;
                listeners[event].forEach(cb => {
                    try { cb(data); } catch (e) { console.error(`Event error [${event}]:`, e); }
                });
            }
        };
    }
};
