"""
HeDiCOM — AI Segmentation Service v2.1
FastAPI server with TotalSegmentator + MONAI deep learning segmentation.

Key design:
  - Full volume segmented once → cached in memory (keyed by session ID)
  - Frontend requests individual slices from the cache (fast)
  - Mask data sent as base64-encoded uint8 for efficiency
  - TotalSegmentator runs in a thread pool (non-blocking)

Run:
    cd ai-service
    ..\\.venv\\Scripts\\python.exe -m uvicorn server:app --host 0.0.0.0 --port 8000 --timeout-keep-alive 600
"""

import io
import os
import sys
import time
import uuid
import json
import base64
import logging
import tempfile
import asyncio
import traceback
from pathlib import Path
from typing import Optional, List, Dict, Any
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from fastapi import FastAPI, File, UploadFile, Form, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

# ─── Configuration ──────────────────────────────

logger = logging.getLogger("ai-service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(name)s] %(levelname)s: %(message)s")

MODEL_DIR = Path(__file__).parent / "models"
MODEL_DIR.mkdir(exist_ok=True)

# Thread pool for CPU-heavy segmentation (1 worker to avoid OOM)
_executor = ThreadPoolExecutor(max_workers=1)

app = FastAPI(
    title="HeDiCOM AI Segmentation Service",
    version="2.1.0",
    description="Medical image segmentation powered by TotalSegmentator + MONAI"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Session-Id"],
)


# ─── Response Models ────────────────────────────

class SegmentationLabel(BaseModel):
    id: int
    name: str
    color: List[int]


class Finding(BaseModel):
    name: str
    description: str
    confidence: float
    severity: str
    location: str
    region: Optional[Dict[str, float]] = None


class AnalysisResponse(BaseModel):
    model: str
    findings: List[Finding]
    heatmap: Optional[List[float]] = None
    heatmap_width: Optional[int] = None
    heatmap_height: Optional[int] = None
    assessment: str
    processing_time: str


# ─── TotalSegmentator Labels & Colors ───────────

TOTALSEG_LABELS: Dict[int, str] = {
    1: "Bazo", 2: "Riñón derecho", 3: "Riñón izquierdo",
    4: "Vesícula biliar", 5: "Hígado", 6: "Estómago",
    7: "Páncreas", 8: "Glándula suprarrenal der.", 9: "Glándula suprarrenal izq.",
    10: "Pulmón sup. izq.", 11: "Pulmón inf. izq.",
    12: "Pulmón sup. der.", 13: "Pulmón medio der.",
    14: "Pulmón inf. der.", 15: "Esófago", 16: "Tráquea",
    17: "Glándula tiroides", 18: "Intestino delgado", 19: "Duodeno",
    20: "Colon", 21: "Vejiga urinaria", 22: "Próstata",
    23: "Quiste renal izq.", 24: "Quiste renal der.",
    25: "Corazón", 26: "Aorta", 27: "Vena cava inferior",
    28: "Vena porta y esplénica", 29: "Arteria pulmonar",
    30: "Art. ilíaca izq.", 31: "Art. ilíaca der.",
    32: "Vena ilíaca izq.", 33: "Vena ilíaca der.",
    34: "Húmero izq.", 35: "Húmero der.",
    36: "Escápula izq.", 37: "Escápula der.",
    38: "Clavícula izq.", 39: "Clavícula der.",
    40: "Fémur izq.", 41: "Fémur der.",
    42: "Cadera izq.", 43: "Cadera der.", 44: "Sacro",
    45: "L5", 46: "L4", 47: "L3", 48: "L2", 49: "L1",
    50: "T12", 51: "T11", 52: "T10", 53: "T9", 54: "T8",
    55: "T7", 56: "T6", 57: "T5", 58: "T4", 59: "T3", 60: "T2", 61: "T1",
    62: "C7", 63: "C6", 64: "C5", 65: "C4", 66: "C3", 67: "C2", 68: "C1",
    69: "Costillas izq.", 70: "Costillas der.",
    71: "Glúteo mayor izq.", 72: "Glúteo mayor der.",
    73: "Glúteo medio izq.", 74: "Glúteo medio der.",
    75: "Glúteo menor izq.", 76: "Glúteo menor der.",
    77: "Autóctono izq.", 78: "Autóctono der.",
    79: "Iliopsoas izq.", 80: "Iliopsoas der.",
    81: "Cerebro", 82: "Cráneo", 83: "Cerebelo",
    # ── Extended TotalSegmentator v2 labels (task="total") ──
    84: "Cara", 85: "Cartílago costal",
    86: "Mandíbula", 87: "Recto",
    88: "Claustro izq.", 89: "Claustro der.",
    90: "Seno maxilar izq.", 91: "Seno maxilar der.",
    92: "Músculo temporal izq.", 93: "Músculo temporal der.",
    94: "Globo ocular izq.", 95: "Globo ocular der.",
    96: "Músculo masetero izq.", 97: "Músculo masetero der.",
    98: "Glándula parótida izq.", 99: "Glándula parótida der.",
    100: "Nervio óptico izq.", 101: "Nervio óptico der.",
    102: "Grasa periocular izq.", 103: "Grasa periocular der.",
    104: "Tronco encefálico",
    105: "Vena yugular int. izq.", 106: "Vena yugular int. der.",
    107: "Art. carótida int. izq.", 108: "Art. carótida int. der.",
    109: "Art. carótida com. izq.", 110: "Art. carótida com. der.",
    111: "Glándula submandibular izq.", 112: "Glándula submandibular der.",
    113: "Seno esfenoidal", 114: "Seno frontal",
    115: "Seno etmoidal izq.", 116: "Seno etmoidal der.",
    117: "Conducto auditivo int. izq.", 118: "Conducto auditivo int. der.",
}

TOTALSEG_COLORS: Dict[int, List[int]] = {
    0: [0, 0, 0],
    1: [245, 150, 100], 2: [245, 200, 100], 3: [245, 200, 100],
    4: [200, 200, 50], 5: [180, 100, 80], 6: [150, 100, 80],
    7: [200, 150, 100], 8: [160, 80, 80], 9: [160, 80, 80],
    10: [50, 150, 100], 11: [50, 180, 100], 12: [100, 150, 80],
    13: [100, 180, 80], 14: [100, 180, 120], 15: [200, 50, 100],
    16: [150, 50, 70], 17: [80, 100, 200], 18: [60, 80, 200],
    19: [80, 60, 200], 20: [100, 60, 180], 21: [120, 50, 190],
    22: [150, 50, 170], 23: [100, 100, 200], 24: [100, 100, 200],
    25: [200, 80, 80], 26: [200, 100, 100], 27: [150, 50, 50],
    28: [180, 70, 70], 29: [200, 120, 120],
    30: [220, 140, 140], 31: [220, 140, 140],
    32: [180, 100, 100], 33: [180, 100, 100],
    34: [255, 245, 220], 35: [255, 245, 220],
    36: [245, 230, 200], 37: [245, 230, 200],
    38: [240, 220, 190], 39: [240, 220, 190],
    40: [255, 245, 200], 41: [255, 245, 200],
    42: [245, 230, 180], 43: [245, 230, 180], 44: [230, 200, 170],
    45: [220, 200, 180], 46: [220, 200, 180], 47: [220, 200, 180],
    48: [220, 200, 180], 49: [220, 200, 180],
    50: [210, 190, 170], 51: [210, 190, 170], 52: [210, 190, 170],
    53: [210, 190, 170], 54: [210, 190, 170], 55: [210, 190, 170],
    56: [210, 190, 170], 57: [210, 190, 170], 58: [210, 190, 170],
    59: [210, 190, 170], 60: [210, 190, 170], 61: [210, 190, 170],
    62: [200, 180, 160], 63: [200, 180, 160], 64: [200, 180, 160],
    65: [200, 180, 160], 66: [200, 180, 160], 67: [200, 180, 160],
    68: [200, 180, 160],
    69: [230, 220, 200], 70: [230, 220, 200],
    71: [180, 130, 130], 72: [180, 130, 130],
    73: [180, 140, 140], 74: [180, 140, 140],
    75: [180, 120, 120], 76: [180, 120, 120],
    77: [160, 140, 120], 78: [160, 140, 120],
    79: [140, 110, 110], 80: [140, 110, 110],
    81: [250, 200, 200], 82: [200, 200, 250], 83: [150, 200, 200],
    # ── Extended colors ──
    84: [255, 210, 180], 85: [230, 210, 190],
    86: [235, 225, 205], 87: [160, 80, 150],
    88: [180, 160, 200], 89: [180, 160, 200],
    90: [100, 180, 220], 91: [100, 180, 220],
    92: [190, 120, 120], 93: [190, 120, 120],
    94: [240, 240, 255], 95: [240, 240, 255],
    96: [170, 100, 100], 97: [170, 100, 100],
    98: [220, 180, 120], 99: [220, 180, 120],
    100: [255, 255, 100], 101: [255, 255, 100],
    102: [250, 230, 180], 103: [250, 230, 180],
    104: [130, 100, 80],
    105: [80, 80, 200], 106: [80, 80, 200],
    107: [220, 60, 60], 108: [220, 60, 60],
    109: [200, 80, 80], 110: [200, 80, 80],
    111: [200, 170, 100], 112: [200, 170, 100],
    113: [120, 200, 220], 114: [140, 210, 230],
    115: [110, 190, 210], 116: [110, 190, 210],
    117: [170, 140, 180], 118: [170, 140, 180],
}


# ─── Segmentation Cache ─────────────────────────

class SegmentationCache:
    """Stores full-volume segmentation results in memory for slice-by-slice retrieval."""

    def __init__(self, max_sessions: int = 3):
        self.max_sessions = max_sessions
        self._sessions: Dict[str, Dict[str, Any]] = {}  # session_id → result

    def store(self, session_id: str, seg_volume: np.ndarray,
              labels: List[SegmentationLabel], meta: Dict[str, Any]):
        # Evict oldest if full
        while len(self._sessions) >= self.max_sessions:
            oldest = next(iter(self._sessions))
            del self._sessions[oldest]

        self._sessions[session_id] = {
            "volume": seg_volume,   # shape: (num_slices, H, W), uint8
            "labels": labels,
            "meta": meta,
            "created": time.time(),
        }
        logger.info(f"Cached segmentation {session_id}: volume {seg_volume.shape}")

    def get_slice(self, session_id: str, slice_idx: int) -> Optional[Dict[str, Any]]:
        entry = self._sessions.get(session_id)
        if entry is None:
            return None
        vol = entry["volume"]
        if slice_idx < 0 or slice_idx >= vol.shape[0]:
            return None
        return {
            "mask": vol[slice_idx],
            "labels": entry["labels"],
            "meta": entry["meta"],
        }

    def get_info(self, session_id: str) -> Optional[Dict[str, Any]]:
        entry = self._sessions.get(session_id)
        if entry is None:
            return None
        return {
            "num_slices": entry["volume"].shape[0],
            "height": entry["volume"].shape[1],
            "width": entry["volume"].shape[2],
            "labels": entry["labels"],
            "meta": entry["meta"],
        }


seg_cache = SegmentationCache()


# ─── Segmentation Engine ────────────────────────

class SegmentationEngine:
    """Deep learning segmentation via TotalSegmentator."""

    def __init__(self):
        self._totalseg_available = False
        self._monai_available = False
        self._check_availability()

    def _check_availability(self):
        try:
            from totalsegmentator.python_api import totalsegmentator
            self._totalseg_available = True
            logger.info("✓ TotalSegmentator: AVAILABLE")
        except ImportError:
            logger.warning("✗ TotalSegmentator: NOT AVAILABLE")
        try:
            import monai
            self._monai_available = True
            logger.info(f"✓ MONAI {monai.__version__}: AVAILABLE")
        except ImportError:
            logger.warning("✗ MONAI: NOT AVAILABLE")

    def _run_totalseg_sync(
        self,
        dicom_bytes_list: List[bytes],
        task: str,
        fast: bool,
        roi_subset: Optional[List[str]],
    ) -> Dict[str, Any]:
        """Synchronous TotalSegmentator execution (runs in thread pool).

        Strategy:
        1. Write DICOM files as  slice_NNNNN.dcm  (N = frontend index).
        2. SimpleITK ImageSeriesReader reads them sorted by ImagePositionPatient
           → ``series_names``.  This defines the volume Z-ordering.
        3. Convert to NIfTI, run TotalSegmentator, get seg nibabel image.
        4. Round-trip the seg through NIfTI → read with SimpleITK so that
           ``GetArrayFromImage`` returns slices in the same Z-order as the
           volume that was built from ``series_names``.
        5. Map ``seg_array[k]`` → ``series_names[k]`` → extract frontend
           index from the filename → ``seg_for_frontend[frontend_idx]``.

        No Resample, no coordinate math, no manual flips.
        """
        import nibabel as nib
        import SimpleITK as sitk
        start_time = time.time()

        with tempfile.TemporaryDirectory(prefix="dicom_seg_") as tmpdir:
            tmpdir = Path(tmpdir)
            input_dir = tmpdir / "input"
            output_dir = tmpdir / "output"
            input_dir.mkdir()
            output_dir.mkdir()

            num_files = len(dicom_bytes_list)

            # ── 1. Write DICOM files (frontend index encoded in name) ──
            logger.info(f"Writing {num_files} DICOM files …")
            for i, dcm_bytes in enumerate(dicom_bytes_list):
                (input_dir / f"slice_{i:05d}.dcm").write_bytes(dcm_bytes)

            # ── 2. Read series with SimpleITK → sorted by position ─────
            logger.info("Reading DICOM series (SimpleITK) …")
            reader = sitk.ImageSeriesReader()
            series_ids = reader.GetGDCMSeriesIDs(str(input_dir))
            if not series_ids:
                raise ValueError("No valid DICOM series found")
            series_names = reader.GetGDCMSeriesFileNames(
                str(input_dir), series_ids[0]
            )

            # Map: volume-slice k  →  frontend file index
            vol_to_frontend: List[int] = []
            for sname in series_names:
                fname = Path(sname).name            # e.g. "slice_00042.dcm"
                idx = int(fname.replace("slice_", "").replace(".dcm", ""))
                vol_to_frontend.append(idx)
            logger.info(
                f"Series order: vol[0]→frontend[{vol_to_frontend[0]}], "
                f"vol[{len(vol_to_frontend)-1}]→frontend[{vol_to_frontend[-1]}]"
            )

            # Build the 3-D volume and save as NIfTI
            reader.SetFileNames(series_names)
            reader.SetOutputPixelType(sitk.sitkInt16)
            dicom_vol = reader.Execute()

            nifti_path = output_dir / "volume.nii.gz"
            sitk.WriteImage(dicom_vol, str(nifti_path))
            logger.info(
                f"Volume: size={dicom_vol.GetSize()}, "
                f"spacing={[round(s, 3) for s in dicom_vol.GetSpacing()]}, "
                f"origin={[round(o, 2) for o in dicom_vol.GetOrigin()]}"
            )

            # ── 3. Load NIfTI for TotalSegmentator ────────────────────
            input_nifti = nib.load(str(nifti_path))
            logger.info(
                f"nibabel shape={input_nifti.shape}, "
                f"affine diag={list(np.round(np.diag(input_nifti.affine)[:3], 3))}"
            )

            # ── 4. Run TotalSegmentator ────────────────────────────────
            logger.info(f"Running TotalSegmentator (task={task}, fast={fast}) …")
            from totalsegmentator.python_api import totalsegmentator

            kwargs = dict(
                input=input_nifti,
                output=None,
                task=task,
                fast=fast,
                device="cpu",
                quiet=False,
                verbose=True,
                skip_saving=True,
            )
            if roi_subset:
                kwargs["roi_subset"] = roi_subset

            seg_nifti = totalsegmentator(**kwargs)

            # ── 5. Extract labels ──────────────────────────────────────
            seg_data_nib = np.asarray(seg_nifti.dataobj, dtype=np.int16)
            unique_labels = np.unique(seg_data_nib)
            unique_labels = unique_labels[unique_labels > 0]
            logger.info(
                f"Found {len(unique_labels)} structures: "
                f"{list(unique_labels[:15])} …"
            )
            labels = [
                SegmentationLabel(
                    id=int(lid),
                    name=TOTALSEG_LABELS.get(int(lid), f"Estructura {lid}"),
                    color=TOTALSEG_COLORS.get(int(lid), [200, 200, 200]),
                )
                for lid in unique_labels
            ]

            # ── 6. Round-trip seg through NIfTI → SimpleITK ───────────
            #    This ensures GetArrayFromImage returns slices in
            #    the same Z-order as the original dicom_vol / series_names.
            seg_nib_img = nib.Nifti1Image(
                seg_data_nib.astype(np.int16), input_nifti.affine
            )
            seg_nifti_path = output_dir / "seg.nii.gz"
            nib.save(seg_nib_img, str(seg_nifti_path))
            seg_sitk = sitk.ReadImage(str(seg_nifti_path), sitk.sitkInt16)

            # GetArrayFromImage → (Z, Y, X)
            seg_array = sitk.GetArrayFromImage(seg_sitk)
            logger.info(
                f"seg_array shape={seg_array.shape}, "
                f"seg origin={[round(o, 2) for o in seg_sitk.GetOrigin()]}, "
                f"vol origin={[round(o, 2) for o in dicom_vol.GetOrigin()]}"
            )

            # ── 7. Detect & correct Z-flip ─────────────────────────────
            #    If the nibabel→SimpleITK round-trip flipped the Z axis,
            #    the seg origin will be at the opposite end from dicom_vol's
            #    origin.  Detect this and reverse if needed.
            vol_oz = dicom_vol.GetOrigin()[2]
            seg_oz = seg_sitk.GetOrigin()[2]
            vol_dz = dicom_vol.GetDirection()[8]   # Z-component of K-direction
            seg_dz = seg_sitk.GetDirection()[8]

            z_flipped = False
            # Case 1: direction signs differ
            if vol_dz * seg_dz < 0:
                z_flipped = True
                logger.warning(
                    f"Z-direction flip: vol_dz={vol_dz:.4f}, seg_dz={seg_dz:.4f}"
                )
            # Case 2: origins at opposite ends
            elif abs(vol_oz - seg_oz) > 1.0:
                vol_end_z = vol_oz + (dicom_vol.GetSize()[2] - 1) * dicom_vol.GetSpacing()[2] * vol_dz
                if abs(vol_end_z - seg_oz) < abs(vol_oz - seg_oz):
                    z_flipped = True
                    logger.warning(
                        f"Z-origin flip: vol_oz={vol_oz:.2f}, vol_end_z={vol_end_z:.2f}, "
                        f"seg_oz={seg_oz:.2f}"
                    )

            if z_flipped:
                seg_array = seg_array[::-1]
                logger.info("Applied Z-flip correction")

            # ── 8. Map volume slices → frontend file order ─────────────
            num_vol_slices = seg_array.shape[0]
            H, W = seg_array.shape[1], seg_array.shape[2]
            seg_for_frontend = np.zeros((num_files, H, W), dtype=np.uint8)

            for k in range(min(num_vol_slices, len(vol_to_frontend))):
                fidx = vol_to_frontend[k]
                if 0 <= fidx < num_files:
                    seg_for_frontend[fidx] = seg_array[k].astype(np.uint8)

            # ── 9. Diagnostics ─────────────────────────────────────────
            sample_indices = [
                0,
                num_files // 4,
                num_files // 2,
                3 * num_files // 4,
                num_files - 1,
            ]
            for si in sample_indices:
                sl = seg_for_frontend[si]
                sl_labels = np.unique(sl)
                sl_labels = sl_labels[sl_labels > 0]
                names = [
                    TOTALSEG_LABELS.get(int(l), f"?{l}")
                    for l in sl_labels[:6]
                ]
                logger.info(f"  frontend[{si}]: labels={names}")

            seg_for_frontend = np.ascontiguousarray(seg_for_frontend)

            processing_time = time.time() - start_time
            logger.info(
                f"Segmentation done in {processing_time:.1f}s — "
                f"{len(unique_labels)} structures in {num_files} slices"
            )

            return {
                "volume": seg_for_frontend,
                "labels": labels,
                "processing_time": processing_time,
                "structure_count": len(unique_labels),
                "model": f"TotalSegmentator v2 ({'fast' if fast else 'full'})",
                "task": task,
            }

    def _dicom_to_nifti(self, input_dir: Path, output_dir: Path) -> Path:
        """Convert DICOM directory to NIfTI file."""
        # Try dicom2nifti first
        try:
            import dicom2nifti
            dicom2nifti.convert_directory(str(input_dir), str(output_dir),
                                          compression=True, reorient=True)
            nifti_files = list(output_dir.glob("*.nii*"))
            if nifti_files:
                logger.info(f"dicom2nifti succeeded: {nifti_files[0].name}")
                return nifti_files[0]
        except Exception as e:
            logger.warning(f"dicom2nifti failed ({e}), trying SimpleITK...")

        # Fallback: SimpleITK
        import SimpleITK as sitk
        reader = sitk.ImageSeriesReader()
        dicom_names = reader.GetGDCMSeriesFileNames(str(input_dir))
        if not dicom_names:
            raise ValueError("No valid DICOM series found in directory")
        reader.SetFileNames(dicom_names)
        reader.SetOutputPixelType(sitk.sitkInt16)
        image = reader.Execute()
        out_path = output_dir / "volume.nii.gz"
        sitk.WriteImage(image, str(out_path))
        logger.info(f"SimpleITK conversion succeeded: {out_path.name}")
        return out_path

    def segment_single_slice_sync(
        self, pixel_data: np.ndarray, width: int, height: int, modality: str
    ) -> Dict[str, Any]:
        """Segment a single 2D slice using intensity-based tissue classification."""
        start_time = time.time()
        img = pixel_data.reshape(height, width).astype(np.float32)
        mask = np.zeros((height, width), dtype=np.uint8)

        if modality.upper() == "CT":
            labels = [
                SegmentationLabel(id=1, name="Aire / Exterior", color=[0, 0, 60]),
                SegmentationLabel(id=2, name="Pulmón", color=[100, 180, 255]),
                SegmentationLabel(id=3, name="Grasa", color=[255, 255, 100]),
                SegmentationLabel(id=4, name="Tejido blando", color=[255, 150, 120]),
                SegmentationLabel(id=5, name="Hueso esponjoso", color=[220, 200, 180]),
                SegmentationLabel(id=6, name="Hueso cortical", color=[255, 255, 240]),
            ]
            nz = img[img != 0]
            if len(nz) > 0:
                p5, p25, p50, p75, p95 = np.percentile(nz, [5, 25, 50, 75, 95])
                rng = max(p95 - p5, 1)
                norm = (img - p5) / rng
                mask[norm < 0.05] = 1
                mask[(norm >= 0.05) & (norm < 0.25)] = 2
                mask[(norm >= 0.25) & (norm < 0.40)] = 3
                mask[(norm >= 0.40) & (norm < 0.70)] = 4
                mask[(norm >= 0.70) & (norm < 0.85)] = 5
                mask[norm >= 0.85] = 6
        else:
            labels = [
                SegmentationLabel(id=1, name="Fondo", color=[0, 0, 0]),
                SegmentationLabel(id=2, name="LCR", color=[50, 100, 255]),
                SegmentationLabel(id=3, name="Sustancia gris", color=[200, 200, 200]),
                SegmentationLabel(id=4, name="Sustancia blanca", color=[255, 255, 255]),
                SegmentationLabel(id=5, name="Grasa", color=[255, 220, 150]),
            ]
            nz = img[img > 0]
            if len(nz) > 0:
                p10, p30, p60, p85 = np.percentile(nz, [10, 30, 60, 85])
                mask[img <= 0] = 1
                mask[(img > 0) & (img < p10)] = 1
                mask[(img >= p10) & (img < p30)] = 2
                mask[(img >= p30) & (img < p60)] = 3
                mask[(img >= p60) & (img < p85)] = 4
                mask[img >= p85] = 5

        return {
            "labels": labels,
            "mask": mask,
            "processing_time": time.time() - start_time,
        }


engine = SegmentationEngine()


# ─── Legacy Analysis Models ─────────────────────

class ModelRegistry:
    def __init__(self):
        self.models = {}
        self.available_models = {
            "chest_xray": {
                "name": "Chest X-Ray Analyzer", "modalities": ["CR", "DX"],
                "input_size": [224, 224],
                "labels": ["Atelectasis", "Cardiomegaly", "Effusion", "Infiltration",
                           "Mass", "Nodule", "Pneumonia", "Pneumothorax"]
            },
            "ct_head": {
                "name": "CT Head Analyzer", "modalities": ["CT"],
                "input_size": [256, 256],
                "labels": ["Epidural", "Subdural", "Subarachnoid", "Normal"]
            },
        }

    def get_model(self, model_id):
        if model_id not in self.available_models:
            raise ValueError(f"Unknown model: {model_id}")
        if model_id not in self.models:
            self.models[model_id] = {"id": model_id, **self.available_models[model_id]}
        return self.models[model_id]


registry = ModelRegistry()


def _encode_mask(mask_2d: np.ndarray) -> str:
    """Encode a 2D uint8 mask as base64 string."""
    return base64.b64encode(mask_2d.astype(np.uint8).tobytes()).decode("ascii")


# ─── API Endpoints ───────────────────────────────

@app.get("/api/v1/health")
async def health_check():
    return {
        "status": "online",
        "version": "2.1.0",
        "totalsegmentator": engine._totalseg_available,
        "monai": engine._monai_available,
        "models": list(registry.available_models.keys()),
        "segmentation_tasks": [
            "total", "total_mr", "lung_vessels", "cerebral_bleed",
            "hip_implant", "coronary_arteries", "body", "tissue"
        ]
    }


@app.get("/api/v1/models")
async def list_models():
    return {
        "models": [{"id": k, **v} for k, v in registry.available_models.items()],
        "segmentation_available": engine._totalseg_available,
    }


@app.post("/api/v1/segment/volume")
async def segment_volume(
    files: List[UploadFile] = File(...),
    task: str = Form("total"),
    fast: str = Form("true"),
    roi_subset: Optional[str] = Form(None),
    slice_index: Optional[int] = Form(None),
):
    """
    Segment a full DICOM volume with TotalSegmentator.

    1. Upload all DICOM slice files as multipart form data.
    2. Returns the mask for `slice_index` (or slice 0) plus a `session_id`.
    3. Use GET /api/v1/segment/cached/{session_id}/{slice_idx} to get other slices.

    Response mask is base64-encoded uint8 (H×W bytes).
    """
    if not engine._totalseg_available:
        raise HTTPException(503, "TotalSegmentator no está instalado")
    if len(files) < 3:
        raise HTTPException(400, "Se necesitan al menos 3 cortes DICOM")

    # Parse fast as bool (form data sends strings)
    fast_bool = str(fast).lower() in ("true", "1", "yes")

    try:
        logger.info(f"Receiving {len(files)} DICOM files for volume segmentation...")
        dicom_bytes = []
        for f in files:
            content = await f.read()
            dicom_bytes.append(content)
        logger.info(f"Received {len(dicom_bytes)} files, total {sum(len(b) for b in dicom_bytes) / 1e6:.1f} MB")

        roi_list = [s.strip() for s in roi_subset.split(",") if s.strip()] if roi_subset else None

        # Run TotalSegmentator in thread pool (CPU-heavy, don't block event loop)
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            _executor,
            engine._run_totalseg_sync,
            dicom_bytes, task, fast_bool, roi_list,
        )

        # Cache the full volume
        session_id = str(uuid.uuid4())[:12]
        seg_volume = result["volume"]  # (Z, H, W) uint8
        seg_cache.store(session_id, seg_volume, result["labels"], {
            "model": result["model"],
            "task": result["task"],
            "processing_time": f"{result['processing_time']:.1f}s",
            "structure_count": result["structure_count"],
        })

        # Return the requested slice (or slice 0)
        si = slice_index if (slice_index is not None and 0 <= slice_index < seg_volume.shape[0]) else 0
        slice_mask = seg_volume[si]

        labels_json = [{"id": l.id, "name": l.name, "color": l.color} for l in result["labels"]]

        return JSONResponse(content={
            "success": True,
            "session_id": session_id,
            "model": result["model"],
            "task": result["task"],
            "labels": labels_json,
            "num_slices": int(seg_volume.shape[0]),
            "slice_index": si,
            "mask_height": int(slice_mask.shape[0]),
            "mask_width": int(slice_mask.shape[1]),
            "mask_b64": _encode_mask(slice_mask),
            "processing_time": f"{result['processing_time']:.1f}s",
            "structure_count": result["structure_count"],
            "message": f"Segmentadas {result['structure_count']} estructuras en {result['processing_time']:.1f}s"
        })

    except HTTPException:
        raise
    except Exception as e:
        logger.error(traceback.format_exc())
        raise HTTPException(500, f"Error de segmentación: {str(e)}")


@app.get("/api/v1/segment/cached/{session_id}/{slice_idx}")
async def get_cached_slice(session_id: str, slice_idx: int):
    """Get a single slice mask from a cached volume segmentation."""
    data = seg_cache.get_slice(session_id, slice_idx)
    if data is None:
        raise HTTPException(404, "Sesión no encontrada o índice fuera de rango")
    return JSONResponse(content={
        "success": True,
        "session_id": session_id,
        "slice_index": slice_idx,
        "mask_height": int(data["mask"].shape[0]),
        "mask_width": int(data["mask"].shape[1]),
        "mask_b64": _encode_mask(data["mask"]),
        "labels": [{"id": l.id, "name": l.name, "color": l.color} for l in data["labels"]],
    })


@app.get("/api/v1/segment/cached/{session_id}")
async def get_cached_info(session_id: str):
    """Get metadata about a cached volume segmentation."""
    info = seg_cache.get_info(session_id)
    if info is None:
        raise HTTPException(404, "Sesión no encontrada")
    return JSONResponse(content={
        "success": True,
        "session_id": session_id,
        "num_slices": info["num_slices"],
        "height": info["height"],
        "width": info["width"],
        "labels": [{"id": l.id, "name": l.name, "color": l.color} for l in info["labels"]],
        **info["meta"],
    })


@app.post("/api/v1/segment/slice")
async def segment_single_slice(
    image: UploadFile = File(...),
    width: int = Form(...),
    height: int = Form(...),
    modality: str = Form("CT"),
    pixel_format: str = Form("uint16"),
):
    """Segment a single 2D slice (tissue classification). Returns base64 mask."""
    try:
        contents = await image.read()
        dtype_map = {"uint16": np.uint16, "int16": np.int16, "float32": np.float32}
        if pixel_format in dtype_map:
            pixel_data = np.frombuffer(contents, dtype=dtype_map[pixel_format]).astype(np.float32)
        else:
            pil = Image.open(io.BytesIO(contents)).convert('L')
            pixel_data = np.array(pil, dtype=np.float32).flatten()
            width, height = pil.size

        if len(pixel_data) != width * height:
            raise ValueError(f"Size mismatch: got {len(pixel_data)} pixels, expected {width}×{height}={width*height}")

        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            _executor,
            engine.segment_single_slice_sync,
            pixel_data, width, height, modality,
        )

        return JSONResponse(content={
            "success": True,
            "model": "Tissue Classification (CPU)",
            "task": "tissue",
            "labels": [{"id": l.id, "name": l.name, "color": l.color} for l in result["labels"]],
            "mask_height": height,
            "mask_width": width,
            "mask_b64": _encode_mask(result["mask"]),
            "processing_time": f"{result['processing_time']:.2f}s",
            "structure_count": len(result["labels"]),
            "message": f"Clasificación de tejidos: {len(result['labels'])} tipos",
        })
    except Exception as e:
        logger.error(traceback.format_exc())
        raise HTTPException(500, f"Error: {str(e)}")


@app.post("/api/v1/analyze/{model_id}", response_model=AnalysisResponse)
async def analyze_image(
    model_id: str,
    image: UploadFile = File(...),
    modality: str = Form("CR"),
    body_part: str = Form("CHEST"),
    window_width: float = Form(0),
    window_center: float = Form(0),
):
    """Legacy analysis endpoint (demo findings)."""
    start_time = time.time()
    try:
        model = registry.get_model(model_id)
    except ValueError:
        raise HTTPException(404, f"Model '{model_id}' not found")

    contents = await image.read()
    pil_image = Image.open(io.BytesIO(contents))
    if pil_image.mode != 'L':
        pil_image = pil_image.convert('L')
    target = tuple(model.get("input_size", [224, 224]))
    pil_image = pil_image.resize(target, Image.Resampling.LANCZOS)

    findings = [
        Finding(name="Análisis general",
                description="Sin hallazgos patológicos significativos.",
                confidence=0.90, severity="normal", location="General",
                region={"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8})
    ]

    return AnalysisResponse(
        model=model.get("name", model_id), findings=findings,
        assessment="Sin hallazgos patológicos significativos",
        processing_time=f"{(time.time() - start_time) * 1000:.0f}ms",
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, timeout_keep_alive=600)
