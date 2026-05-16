/**
 * HeDiCOM — 3D Volume Renderer
 * GPU-accelerated ray-marching volume rendering using Three.js + WebGL2
 *
 * Features:
 *   - MIP (Maximum Intensity Projection)
 *   - Volume Rendering (transfer function based)
 *   - Isosurface rendering
 *   - Multiple transfer function presets (CT bone, soft tissue, lung, brain, MRI)
 *   - Interactive clipping plane (X, Y, Z axis)
 *   - Quality control (step size)
 *   - Full orbit controls (rotate, zoom, pan)
 */

class VolumeRenderer {
    constructor(viewer) {
        this.viewer = viewer;
        this.isOpen = false;
        this.isLoaded = false;

        // Three.js state
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.controls = null;
        this.volumeMesh = null;
        this.volumeTexture = null;
        this.transferTexture = null;
        this.material = null;
        this.animationId = null;

        // Volume data
        this.volumeData = null;
        this.volDims = { x: 0, y: 0, z: 0 };
        this.volSpacing = { x: 1, y: 1, z: 1 };
        this.dataRange = { min: 0, max: 1 };

        // Render settings
        this.renderMode = 'mip';       // 'mip', 'vr', 'iso'
        this.quality = 1.0;            // Step multiplier (0.5 = fast, 2.0 = high quality)
        this.isoValue = 0.4;
        this.clipPlane = { axis: 'none', value: 1.0 };
        this.brightness = 1.0;
        this.presetName = 'default';

        // Transfer function presets
        this.presets = this._buildPresets();
    }

    // ─── Initialization ──────────────────────────

    initialize() {
        this._buildUI();
        this._bindEvents();
        console.log('[VolumeRenderer] Initialized');
    }

    // ─── UI Construction ─────────────────────────

    _buildUI() {
        // The modal HTML is already in index.html (added during integration)
        // Just cache DOM references
        this.modal = document.getElementById('volume3d-modal');
        this.canvas3d = document.getElementById('volume3d-canvas');
        this.loadingOverlay = document.getElementById('volume3d-loading');
        this.progressBar = document.getElementById('volume3d-progress-bar');
        this.progressText = document.getElementById('volume3d-progress-text');
        this.sliceInfo = document.getElementById('volume3d-slice-info');
    }

    _bindEvents() {
        // Close button
        document.getElementById('volume3d-close')?.addEventListener('click', () => this.close());

        // Render mode
        document.querySelectorAll('[data-render-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-render-mode]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.setRenderMode(btn.dataset.renderMode);
            });
        });

        // Preset
        document.getElementById('volume3d-preset')?.addEventListener('change', (e) => {
            this.applyPreset(e.target.value);
        });

        // Quality
        document.getElementById('volume3d-quality')?.addEventListener('input', (e) => {
            this.quality = parseFloat(e.target.value);
            document.getElementById('volume3d-quality-val').textContent =
                this.quality <= 0.5 ? 'Rápido' : this.quality >= 1.5 ? 'Ultra' : this.quality >= 1.0 ? 'Alto' : 'Medio';
            this._updateUniforms();
        });

        // Brightness
        document.getElementById('volume3d-brightness')?.addEventListener('input', (e) => {
            this.brightness = parseFloat(e.target.value);
            document.getElementById('volume3d-brightness-val').textContent = (this.brightness * 100).toFixed(0) + '%';
            this._updateUniforms();
        });

        // Iso value
        document.getElementById('volume3d-isovalue')?.addEventListener('input', (e) => {
            this.isoValue = parseFloat(e.target.value);
            document.getElementById('volume3d-isovalue-val').textContent = this.isoValue.toFixed(2);
            this._updateUniforms();
        });

        // Clip axis
        document.getElementById('volume3d-clip-axis')?.addEventListener('change', (e) => {
            this.clipPlane.axis = e.target.value;
            this._updateUniforms();
        });

        // Clip value
        document.getElementById('volume3d-clip-value')?.addEventListener('input', (e) => {
            this.clipPlane.value = parseFloat(e.target.value);
            document.getElementById('volume3d-clip-val').textContent = (this.clipPlane.value * 100).toFixed(0) + '%';
            this._updateUniforms();
        });

        // Reset camera
        document.getElementById('volume3d-reset-cam')?.addEventListener('click', () => this._resetCamera());

        // Screenshot
        document.getElementById('volume3d-screenshot')?.addEventListener('click', () => this._takeScreenshot());

        // Keyboard close
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isOpen) this.close();
        });
    }

    // ─── Open / Close ────────────────────────────

    async open() {
        if (!this.modal) return;

        // Get loaded image stack from viewer
        const vp = this.viewer.getActiveViewport();
        if (!vp || !vp.isLoaded || vp.imageIds.length < 3) {
            Helpers.showToast('Se necesitan al menos 3 imágenes (serie) para renderizar en 3D', 'warning');
            return;
        }

        this.modal.style.display = 'flex';
        setTimeout(() => this.modal.classList.add('active'), 10);
        this.isOpen = true;

        // Initialize Three.js renderer
        this._initThreeJS();

        // Load volume from current image stack
        await this._loadVolume(vp.imageIds);
    }

    close() {
        if (!this.modal) return;

        this.modal.classList.remove('active');
        setTimeout(() => this.modal.style.display = 'none', 300);
        this.isOpen = false;

        // Stop rendering loop
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }

        // Clean up GPU resources
        if (this.volumeTexture) { this.volumeTexture.dispose(); this.volumeTexture = null; }
        if (this.transferTexture) { this.transferTexture.dispose(); this.transferTexture = null; }
        if (this.material) { this.material.dispose(); this.material = null; }
        if (this.volumeMesh) {
            this.volumeMesh.geometry.dispose();
            this.scene.remove(this.volumeMesh);
            this.volumeMesh = null;
        }
        if (this.renderer) { this.renderer.dispose(); this.renderer = null; }

        this.isLoaded = false;
    }

    // ─── Three.js Setup ──────────────────────────

    _initThreeJS() {
        if (this.renderer) return; // Already init

        const canvas = this.canvas3d;
        if (!canvas) return;

        const w = canvas.clientWidth || 800;
        const h = canvas.clientHeight || 600;

        // WebGL2 renderer
        this.renderer = new THREE.WebGLRenderer({
            canvas: canvas,
            antialias: true,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.renderer.setSize(w, h);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.setClearColor(0x0a0a1a, 1);

        // Scene
        this.scene = new THREE.Scene();

        // Camera
        this.camera = new THREE.PerspectiveCamera(45, w / h, 0.01, 100);
        this.camera.position.set(0, 0, 2.5);

        // Orbit Controls
        this.controls = new THREE.OrbitControls(this.camera, canvas);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.rotateSpeed = 0.8;
        this.controls.zoomSpeed = 1.2;
        this.controls.minDistance = 0.5;
        this.controls.maxDistance = 10;

        // Handle resize
        const ro = new ResizeObserver(() => {
            const w2 = canvas.clientWidth;
            const h2 = canvas.clientHeight;
            if (w2 && h2) {
                this.renderer.setSize(w2, h2);
                this.camera.aspect = w2 / h2;
                this.camera.updateProjectionMatrix();
            }
        });
        ro.observe(canvas);

        // Start render loop
        this._animate();
    }

    _animate() {
        this.animationId = requestAnimationFrame(() => this._animate());
        if (this.controls) this.controls.update();

        // Update camera position uniforms for ray direction calculation
        if (this.material && this.camera && this.volumeMesh) {
            this.material.uniforms.u_cameraPos.value.copy(this.camera.position);

            // Compute camera position in mesh local space (invModelMatrix * cameraWorldPos) + 0.5
            const invMat = new THREE.Matrix4().copy(this.volumeMesh.matrixWorld).invert();
            const camLocal = this.camera.position.clone().applyMatrix4(invMat);
            // Normalize from local space [-boxDim/2, boxDim/2] to texture space [0, 1]
            if (this.boxDims) {
                camLocal.x = camLocal.x / this.boxDims.w + 0.5;
                camLocal.y = camLocal.y / this.boxDims.h + 0.5;
                camLocal.z = camLocal.z / this.boxDims.d + 0.5;
            } else {
                camLocal.x += 0.5;
                camLocal.y += 0.5;
                camLocal.z += 0.5;
            }
            this.material.uniforms.u_cameraLocal.value.copy(camLocal);
        }

        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    _resetCamera() {
        if (this.camera) {
            this.camera.position.set(0, 0, 2.5);
            this.camera.up.set(0, 1, 0);
        }
        if (this.controls) {
            this.controls.reset();
        }
    }

    // ─── Volume Loading ──────────────────────────

    async _loadVolume(imageIds) {
        this._showLoading(true);
        this._setProgress(0, `Cargando ${imageIds.length} cortes...`);

        try {
            // Load all images and extract pixel data
            const slices = [];
            let width = 0, height = 0;
            let globalMin = Infinity, globalMax = -Infinity;

            for (let i = 0; i < imageIds.length; i++) {
                const image = await cornerstone.loadImage(imageIds[i]);
                const pixels = image.getPixelData();

                if (i === 0) {
                    width = image.columns;
                    height = image.rows;
                }

                // Get rescale slope/intercept
                const slope = image.slope || 1;
                const intercept = image.intercept || 0;

                // Convert to float and track range
                const floatData = new Float32Array(pixels.length);
                for (let j = 0; j < pixels.length; j++) {
                    const v = pixels[j] * slope + intercept;
                    floatData[j] = v;
                    if (v < globalMin) globalMin = v;
                    if (v > globalMax) globalMax = v;
                }

                slices.push(floatData);

                // Extract spacing from first slice  
                if (i === 0) {
                    try {
                        if (image.data && image.data.byteArray) {
                            const ds = dicomParser.parseDicom(image.data.byteArray);
                            const ps = ds.string('x00280030') || '';
                            const parts = ps.split('\\');
                            if (parts.length >= 2) {
                                this.volSpacing.x = parseFloat(parts[1]) || 1;
                                this.volSpacing.y = parseFloat(parts[0]) || 1;
                            }
                            const st = parseFloat(ds.string('x00180050')) || 1;
                            this.volSpacing.z = st;
                        }
                    } catch (_) {}
                }

                if (i % 5 === 0 || i === imageIds.length - 1) {
                    this._setProgress(
                        ((i + 1) / imageIds.length) * 70,
                        `Corte ${i + 1} / ${imageIds.length}`
                    );
                }
            }

            this.volDims = { x: width, y: height, z: slices.length };
            this.dataRange = { min: globalMin, max: globalMax };

            this._setProgress(75, 'Construyendo textura 3D...');

            // ── Build 3D volume texture ──
            // Normalize to 0-1 and pack into a 3D texture
            const range = globalMax - globalMin || 1;
            const totalVoxels = width * height * slices.length;
            const volumeData = new Uint8Array(totalVoxels);

            for (let z = 0; z < slices.length; z++) {
                const slice = slices[z];
                const offset = z * width * height;
                for (let j = 0; j < slice.length && j < width * height; j++) {
                    volumeData[offset + j] = Math.round(((slice[j] - globalMin) / range) * 255);
                }
            }
            this.volumeData = volumeData;

            this._setProgress(85, 'Creando textura GPU...');

            // Create 3D Data Texture
            this.volumeTexture = new THREE.Data3DTexture(
                volumeData, width, height, slices.length
            );
            this.volumeTexture.format = THREE.RedFormat;
            this.volumeTexture.type = THREE.UnsignedByteType;
            this.volumeTexture.minFilter = THREE.LinearFilter;
            this.volumeTexture.magFilter = THREE.LinearFilter;
            this.volumeTexture.unpackAlignment = 1;
            this.volumeTexture.needsUpdate = true;

            // Create transfer function texture
            this._createTransferTexture(this.presetName);

            this._setProgress(92, 'Compilando shaders...');

            // Create volume mesh
            this._createVolumeMesh();

            // Update info
            if (this.sliceInfo) {
                this.sliceInfo.textContent =
                    `${width}×${height}×${slices.length}  |  ` +
                    `Spacing: ${this.volSpacing.x.toFixed(2)}×${this.volSpacing.y.toFixed(2)}×${this.volSpacing.z.toFixed(2)} mm  |  ` +
                    `Rango: ${globalMin.toFixed(0)} a ${globalMax.toFixed(0)} HU`;
            }

            this._setProgress(100, 'Listo');
            this.isLoaded = true;

            setTimeout(() => this._showLoading(false), 400);

            Helpers.showToast(`Volumen 3D cargado: ${width}×${height}×${slices.length} vóxeles`, 'success');

        } catch (error) {
            console.error('[VolumeRenderer] Error loading volume:', error);
            Helpers.showToast('Error al cargar volumen 3D: ' + error.message, 'error');
            this._showLoading(false);
        }
    }

    // ─── Volume Mesh + Shaders ───────────────────

    _createVolumeMesh() {
        // Remove old mesh
        if (this.volumeMesh) {
            this.volumeMesh.geometry.dispose();
            this.scene.remove(this.volumeMesh);
        }

        // Proportional box based on spacing & dimensions
        const sx = this.volDims.x * this.volSpacing.x;
        const sy = this.volDims.y * this.volSpacing.y;
        const sz = this.volDims.z * this.volSpacing.z;
        const maxDim = Math.max(sx, sy, sz) || 1;
        const boxW = sx / maxDim;
        const boxH = sy / maxDim;
        const boxD = sz / maxDim;

        // Store box dimensions for camera local-space mapping in _animate()
        this.boxDims = { w: boxW, h: boxH, d: boxD };

        const geometry = new THREE.BoxGeometry(boxW, boxH, boxD);

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                u_volume: { value: this.volumeTexture },
                u_transfer: { value: this.transferTexture },
                u_size: { value: new THREE.Vector3(this.volDims.x, this.volDims.y, this.volDims.z) },
                u_boxDims: { value: new THREE.Vector3(boxW, boxH, boxD) },
                u_renderMode: { value: 0 },         // 0=MIP, 1=VR, 2=ISO
                u_stepSize: { value: 0.002 },
                u_brightness: { value: this.brightness },
                u_isoValue: { value: this.isoValue },
                u_clipAxis: { value: -1 },           // -1=none, 0=X, 1=Y, 2=Z
                u_clipValue: { value: 1.0 },
                u_cameraPos: { value: new THREE.Vector3() },
                u_cameraLocal: { value: new THREE.Vector3() }
            },
            vertexShader: this._vertexShader(),
            fragmentShader: this._fragmentShader(),
            glslVersion: THREE.GLSL3,
            side: THREE.BackSide,
            transparent: true,
            depthTest: false
        });

        this._updateUniforms();

        this.volumeMesh = new THREE.Mesh(geometry, this.material);
        this.scene.add(this.volumeMesh);
    }

    _vertexShader() {
        return `
            out vec3 v_position;
            out vec3 v_cameraLocal;

            uniform vec3 u_cameraLocal;
            uniform vec3 u_boxDims;

            void main() {
                // Normalize position from [-boxDim/2, boxDim/2] to [0, 1]
                v_position = position / u_boxDims + 0.5;
                v_cameraLocal = u_cameraLocal;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;
    }

    _fragmentShader() {
        return `
            precision highp float;
            precision highp sampler3D;

            uniform sampler3D u_volume;
            uniform sampler2D u_transfer;
            uniform vec3 u_size;
            uniform int u_renderMode;
            uniform float u_stepSize;
            uniform float u_brightness;
            uniform float u_isoValue;
            uniform int u_clipAxis;
            uniform float u_clipValue;

            in vec3 v_position;
            in vec3 v_cameraLocal;

            out vec4 fragColor;

            float sampleVolume(vec3 p) {
                return texture(u_volume, p).r;
            }

            vec4 sampleTransfer(float intensity) {
                return texture(u_transfer, vec2(intensity, 0.5));
            }

            vec3 computeGradient(vec3 p, float s) {
                float dx = sampleVolume(p + vec3(s, 0, 0)) - sampleVolume(p - vec3(s, 0, 0));
                float dy = sampleVolume(p + vec3(0, s, 0)) - sampleVolume(p - vec3(0, s, 0));
                float dz = sampleVolume(p + vec3(0, 0, s)) - sampleVolume(p - vec3(0, 0, s));
                return normalize(vec3(dx, dy, dz));
            }

            // Ray-box intersection for the [0,1]^3 unit cube
            vec2 intersectBox(vec3 origin, vec3 dir) {
                vec3 invDir = 1.0 / dir;
                vec3 tMin = (vec3(0.0) - origin) * invDir;
                vec3 tMax = (vec3(1.0) - origin) * invDir;
                vec3 t1 = min(tMin, tMax);
                vec3 t2 = max(tMin, tMax);
                float tNear = max(max(t1.x, t1.y), t1.z);
                float tFar  = min(min(t2.x, t2.y), t2.z);
                return vec2(tNear, tFar);
            }

            // Pseudo-random hash for ray jittering (eliminates stippling artifacts)
            float hash(vec2 p) {
                vec3 p3 = fract(vec3(p.xyx) * 0.1031);
                p3 += dot(p3, p3.yzx + 33.33);
                return fract((p3.x + p3.y) * p3.z);
            }

            void main() {
                vec3 rayDir = normalize(v_position - v_cameraLocal);

                // Compute ray entry/exit with the [0,1]^3 volume box
                vec2 tHit = intersectBox(v_cameraLocal, rayDir);
                float tStart = max(tHit.x, 0.0); // clamp to 0 if camera is inside box
                float tEnd   = tHit.y;

                if (tStart >= tEnd) discard;

                float stepLen = u_stepSize;

                // Jitter the ray start to break up sampling artifacts (stippling)
                float jitter = hash(gl_FragCoord.xy) * stepLen;
                tStart += jitter;

                // Start ray at the ENTRY point (front face), not the exit
                vec3 rayPos = v_cameraLocal + rayDir * tStart;

                float totalDist = tEnd - tStart;
                int maxSteps = int(totalDist / stepLen) + 1;

                vec4 accumColor = vec4(0.0);
                float maxIntensity = 0.0;

                for (int i = 0; i < 2000; i++) {
                    if (i >= maxSteps) break;

                    // Check bounds (safety)
                    if (rayPos.x < 0.0 || rayPos.x > 1.0 ||
                        rayPos.y < 0.0 || rayPos.y > 1.0 ||
                        rayPos.z < 0.0 || rayPos.z > 1.0) break;

                    // Clipping plane
                    if (u_clipAxis == 0 && rayPos.x > u_clipValue) { rayPos += rayDir * stepLen; continue; }
                    if (u_clipAxis == 1 && rayPos.y > u_clipValue) { rayPos += rayDir * stepLen; continue; }
                    if (u_clipAxis == 2 && rayPos.z > u_clipValue) { rayPos += rayDir * stepLen; continue; }

                    float intensity = sampleVolume(rayPos);

                    if (u_renderMode == 0) {
                        // ── MIP: Maximum Intensity Projection ──
                        maxIntensity = max(maxIntensity, intensity);

                    } else if (u_renderMode == 1) {
                        // ── VR: Volume Rendering (front-to-back compositing) ──
                        vec4 tfColor = sampleTransfer(intensity);
                        tfColor.rgb *= tfColor.a * u_brightness;

                        accumColor.rgb += (1.0 - accumColor.a) * tfColor.rgb;
                        accumColor.a   += (1.0 - accumColor.a) * tfColor.a * 0.5;

                        if (accumColor.a > 0.95) break;

                    } else if (u_renderMode == 2) {
                        // ── Isosurface with Phong shading ──
                        if (intensity >= u_isoValue) {
                            vec3 normal = computeGradient(rayPos, stepLen * 2.0);
                            vec3 lightDir = normalize(vec3(1.0, 1.0, 1.5));

                            float diffuse  = max(dot(normal, lightDir), 0.0);
                            float ambient  = 0.2;
                            float specular = pow(max(dot(reflect(-lightDir, normal), -rayDir), 0.0), 32.0) * 0.4;

                            vec4 tfColor = sampleTransfer(intensity);
                            vec3 color = tfColor.rgb * (ambient + diffuse * 0.8) + vec3(specular);

                            accumColor = vec4(color * u_brightness, 1.0);
                            break;
                        }
                    }

                    rayPos += rayDir * stepLen;
                }

                // Final color output
                if (u_renderMode == 0) {
                    vec4 mipColor = sampleTransfer(maxIntensity);
                    fragColor = vec4(mipColor.rgb * u_brightness, maxIntensity > 0.01 ? 1.0 : 0.0);
                } else {
                    fragColor = accumColor;
                }

                if (fragColor.a < 0.01) discard;
            }
        `;
    }

    // ─── Transfer Function ───────────────────────

    _buildPresets() {
        return {
            'default': {
                name: 'Por defecto',
                // Array of [position (0-1), R, G, B, alpha (0-1)]
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.10, 20, 20, 30, 0.00],
                    [0.20, 60, 80, 120, 0.05],
                    [0.40, 150, 150, 170, 0.15],
                    [0.60, 200, 200, 210, 0.30],
                    [0.80, 240, 240, 245, 0.60],
                    [1.00, 255, 255, 255, 0.90]
                ]
            },
            'ct-bone': {
                name: 'CT Hueso',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.30, 0, 0, 0, 0.00],
                    [0.40, 80, 60, 50, 0.00],
                    [0.55, 180, 160, 130, 0.05],
                    [0.65, 220, 200, 170, 0.30],
                    [0.75, 240, 230, 210, 0.60],
                    [0.85, 255, 250, 240, 0.85],
                    [1.00, 255, 255, 255, 1.00]
                ]
            },
            'ct-soft': {
                name: 'CT Tejido Blando',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.20, 0, 0, 0, 0.00],
                    [0.35, 100, 50, 40, 0.02],
                    [0.42, 180, 100, 80, 0.10],
                    [0.50, 220, 160, 130, 0.25],
                    [0.58, 230, 190, 170, 0.35],
                    [0.70, 200, 180, 170, 0.20],
                    [0.85, 240, 240, 230, 0.05],
                    [1.00, 255, 255, 255, 0.02]
                ]
            },
            'ct-lung': {
                name: 'CT Pulmón',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.10, 0, 0, 0, 0.00],
                    [0.20, 20, 40, 80, 0.02],
                    [0.30, 40, 80, 140, 0.05],
                    [0.40, 100, 130, 180, 0.04],
                    [0.50, 180, 160, 140, 0.10],
                    [0.65, 220, 200, 180, 0.20],
                    [0.80, 250, 240, 230, 0.50],
                    [1.00, 255, 255, 255, 0.90]
                ]
            },
            'ct-angio': {
                name: 'CT Angiografía',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.35, 0, 0, 0, 0.00],
                    [0.45, 120, 20, 20, 0.05],
                    [0.55, 200, 50, 30, 0.30],
                    [0.65, 240, 100, 60, 0.60],
                    [0.75, 255, 160, 100, 0.80],
                    [0.90, 255, 240, 220, 0.90],
                    [1.00, 255, 255, 255, 1.00]
                ]
            },
            'mri-brain': {
                name: 'MRI Cerebro',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.08, 0, 0, 0, 0.00],
                    [0.15, 30, 40, 80, 0.02],
                    [0.30, 80, 100, 160, 0.08],
                    [0.45, 140, 150, 200, 0.15],
                    [0.60, 190, 190, 220, 0.30],
                    [0.75, 220, 220, 240, 0.50],
                    [0.90, 245, 245, 250, 0.70],
                    [1.00, 255, 255, 255, 0.90]
                ]
            },
            'ct-muscle': {
                name: 'CT Músculo/Grasa',
                stops: [
                    [0.00, 0, 0, 0, 0.00],
                    [0.25, 0, 0, 0, 0.00],
                    [0.32, 200, 180, 50, 0.08],  // Fat: yellowish
                    [0.40, 220, 200, 80, 0.15],
                    [0.48, 180, 80, 60, 0.20],   // Muscle: reddish
                    [0.55, 200, 100, 80, 0.30],
                    [0.70, 220, 180, 160, 0.15],
                    [0.85, 250, 250, 240, 0.05],
                    [1.00, 255, 255, 255, 0.02]
                ]
            }
        };
    }

    _createTransferTexture(presetName) {
        const preset = this.presets[presetName] || this.presets['default'];
        const size = 256;
        const data = new Uint8Array(size * 4); // RGBA

        for (let i = 0; i < size; i++) {
            const t = i / (size - 1);
            const rgba = this._interpolateStops(preset.stops, t);
            data[i * 4 + 0] = rgba[0];
            data[i * 4 + 1] = rgba[1];
            data[i * 4 + 2] = rgba[2];
            data[i * 4 + 3] = Math.round(rgba[3] * 255);
        }

        if (this.transferTexture) this.transferTexture.dispose();

        this.transferTexture = new THREE.DataTexture(data, size, 1, THREE.RGBAFormat);
        this.transferTexture.minFilter = THREE.LinearFilter;
        this.transferTexture.magFilter = THREE.LinearFilter;
        this.transferTexture.needsUpdate = true;

        if (this.material) {
            this.material.uniforms.u_transfer.value = this.transferTexture;
        }
    }

    _interpolateStops(stops, t) {
        // Find surrounding stops
        let lo = stops[0], hi = stops[stops.length - 1];
        for (let i = 0; i < stops.length - 1; i++) {
            if (t >= stops[i][0] && t <= stops[i + 1][0]) {
                lo = stops[i];
                hi = stops[i + 1];
                break;
            }
        }

        const range = hi[0] - lo[0] || 1;
        const f = (t - lo[0]) / range;

        return [
            Math.round(lo[1] + (hi[1] - lo[1]) * f),
            Math.round(lo[2] + (hi[2] - lo[2]) * f),
            Math.round(lo[3] + (hi[3] - lo[3]) * f),
            lo[4] + (hi[4] - lo[4]) * f
        ];
    }

    // ─── Settings ────────────────────────────────

    setRenderMode(mode) {
        this.renderMode = mode;
        const isoControls = document.getElementById('volume3d-iso-controls');
        if (isoControls) {
            isoControls.style.display = mode === 'iso' ? 'flex' : 'none';
        }
        this._updateUniforms();
    }

    applyPreset(name) {
        this.presetName = name;
        this._createTransferTexture(name);
    }

    _updateUniforms() {
        if (!this.material) return;

        const modeMap = { 'mip': 0, 'vr': 1, 'iso': 2 };
        const clipMap = { 'none': -1, 'x': 0, 'y': 1, 'z': 2 };

        this.material.uniforms.u_renderMode.value = modeMap[this.renderMode] ?? 0;
        this.material.uniforms.u_stepSize.value = 0.002 / this.quality;
        this.material.uniforms.u_brightness.value = this.brightness;
        this.material.uniforms.u_isoValue.value = this.isoValue;
        this.material.uniforms.u_clipAxis.value = clipMap[this.clipPlane.axis] ?? -1;
        this.material.uniforms.u_clipValue.value = this.clipPlane.value;

        // Update camera position uniform each frame
        if (this.camera) {
            this.material.uniforms.u_cameraPos.value.copy(this.camera.position);
        }

        this.material.needsUpdate = true;
    }

    // ─── Loading UI ──────────────────────────────

    _showLoading(show) {
        if (this.loadingOverlay) {
            this.loadingOverlay.style.display = show ? 'flex' : 'none';
        }
    }

    _setProgress(pct, text) {
        if (this.progressBar) this.progressBar.style.width = pct + '%';
        if (this.progressText) this.progressText.textContent = text;
    }

    // ─── Screenshot ──────────────────────────────

    _takeScreenshot() {
        if (!this.renderer) return;
        this.renderer.render(this.scene, this.camera);
        const dataURL = this.renderer.domElement.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = dataURL;
        a.download = 'volume3d_screenshot.png';
        a.click();
        Helpers.showToast('Captura guardada', 'success');
    }
}
