// MediaPipe dimuat saat dibutuhkan, agar UI tetap berfungsi walau CDN lambat atau gagal
let FilesetResolver, HandLandmarker;
async function loadMediaPipe() {
  if (HandLandmarker) return;
  ({ FilesetResolver, HandLandmarker } = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14"));
}

// [MOBILE] Deteksi perangkat sentuh/HP
const IS_MOBILE =
  /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ||
  matchMedia("(pointer: coarse)").matches;
// Dipakai CSS untuk menyembunyikan pengaturan rasio frame di PC (ukuran frame ditentukan gestur)
document.documentElement.classList.toggle("is-desktop", !IS_MOBILE);

const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_TIP: 12,
  RING_TIP: 16,
  PINKY_TIP: 20,
  MIDDLE_MCP: 9,
  RING_MCP: 13,
  PINKY_MCP: 17,
};

const PINCH_THRESHOLD = 0.055;
const FRAME_PADDING = 28;
const FREEZE_HOLD_MS = 250;
// Hitung mundur sebelum foto diambil (detik); sama di komputer dan HP
let COUNTDOWN_SECONDS = 3;
const TAP_CAPTURE_ASPECT_RATIOS = {
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};
let tapCaptureRatio = '3:4';
const FIST_HOLD_FRAMES = 12;
// [MOBILE] area snap lebih longgar di HP
const SNAP_DISTANCE_RATIO = IS_MOBILE ? 0.6 : 0.45;
let GRID = 3;
const LOAD_TIMEOUT_MS = 60000;

const PHOTOBOOTH_CONTRAST_ALPHA = 1.3;
const PHOTOBOOTH_BRIGHTNESS_BETA = 10;
const PHOTOBOOTH_NOISE_STD = 15;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const videoEl = document.getElementById("webcam");
const canvas = document.getElementById("sceneCanvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const cameraFlipBtn = document.getElementById("cameraFlipBtn");
const cameraFlashBtn = document.getElementById("cameraFlashBtn");
const cameraSettingsBtn = document.getElementById("cameraSettingsBtn");
const cameraSettingsPanel = document.getElementById("cameraSettingsPanel");
const cameraSettingsStatus = document.getElementById("cameraSettingsStatus");
const cameraCompositionGuide = document.getElementById("cameraCompositionGuide");
const cameraMobileControls = document.getElementById("cameraMobileControls");
const cameraFilterPanel = document.getElementById("cameraFilterPanel");
const cameraFilterToggleBtn = document.getElementById("cameraFilterToggleBtn");
const cameraLastPhotoBtn = document.getElementById("cameraLastPhotoBtn");
const cameraLastPhotoThumb = document.getElementById("cameraLastPhotoThumb");
const lastPhotoPreview = document.getElementById("lastPhotoPreview");
const lastPhotoPreviewImage = document.getElementById("lastPhotoPreviewImage");

const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const loadingOverlay = document.getElementById("loadingOverlay");
const loaderText = document.getElementById("loaderText");
const loaderRetry = document.getElementById("loaderRetry");
const errorBanner = document.getElementById("errorBanner");
const progressBadge = document.getElementById("progressBadge");
const progressText = document.getElementById("progressText");

const galleryStrip = document.getElementById("galleryStrip");
const galleryEmpty = document.getElementById("galleryEmpty");
const galleryCount = document.getElementById("galleryCount");
const downloadStripBtn = document.getElementById("downloadStripBtn");
const resetAllBtn = document.getElementById("resetAllBtn");
const stripCompleteMsg = document.getElementById("stripCompleteMsg");

let appState = "welcome";

const puzzle = {
  boardBox: null,
  pieces: [],
  solved: false,
  tileW: 0,
  tileH: 0,
};

let SHATTER_COLS = 6;
let SHATTER_ROWS = 6;
const SHATTER_DURATION_MS = 850;
const shatter = {
  active: false,
  startedAt: 0,
  fragments: [],
  pendingCanvas: null,
};

let STRIP_MAX_PHOTOS = 3;
const galleryEntries = [];
let cameraGuideMode = "grid";
let cameraFlashMode = "auto";
let cameraResolutionMode = "standard";
let cameraResolutionPresets = null;
let cameraFilterExpanded = true;
let cameraFilterPreviewUpdatedAt = 0;
let pendingGalleryFiles = [];
let galleryPuzzleQueue = [];
let galleryPuzzleMode = false;
let galleryPuzzleTotal = 0;
let galleryPuzzleCompleted = 0;
const galleryPuzzleActionBtn = document.getElementById("galleryPuzzleActionBtn");

function addToGallery(snapshotCanvas) {
  if (galleryEntries.length >= STRIP_MAX_PHOTOS) return;

  galleryEntries.push({ canvas: snapshotCanvas, time: Date.now() });
  saveSessionGallery();
  renderGalleryThumb(snapshotCanvas, galleryEntries.length);
  galleryCount.textContent = `${galleryEntries.length} / ${STRIP_MAX_PHOTOS}`;
  if (galleryEmpty) galleryEmpty.style.display = "none";
  updateLastPhotoPreview();

  if (galleryEntries.length >= STRIP_MAX_PHOTOS) {
    showStripComplete();

    // Auto-transition to edit photo screen
    const stripCanvas = createPhotoStripCanvas();
    if (stripCanvas) {
      currentEditCanvas = stripCanvas;
      appState = "edit_photo";
      const progressOverlay = document.getElementById("progressOverlay");
      if (progressOverlay) progressOverlay.style.display = "none";
      document.getElementById("app").style.display = "none";

      // Show printing animation
      const printingScreen = document.getElementById("printingScreen");
      const printingImage = document.getElementById("printingImage");

      if (printingScreen && printingImage) {
        printingImage.src = currentEditCanvas.toDataURL("image/png");
        printingImage.classList.remove("translate-y-0");
        printingImage.classList.add("-translate-y-[120%]");
        if (window.navigateToScreen) window.navigateToScreen('printingScreen');

        // Trigger animation
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            printingImage.classList.remove("-translate-y-[120%]");
            printingImage.classList.add("translate-y-0");
          });
        });

        // Wait for animation to finish, then go to edit screen
        setTimeout(() => {
          if (window.navigateToScreen) window.navigateToScreen('editPhotoScreen');
          const editCanvas = document.getElementById("editCanvas");
          editCanvas.width = currentEditCanvas.width;
          editCanvas.height = currentEditCanvas.height;
          editCanvas.style.boxSizing = "border-box";
          redrawEditCanvas();
        }, 3500);
      } else {
        // Fallback if elements not found
        if (window.navigateToScreen) window.navigateToScreen('editPhotoScreen');
        const editCanvas = document.getElementById("editCanvas");
        editCanvas.width = currentEditCanvas.width;
        editCanvas.height = currentEditCanvas.height;
        editCanvas.style.boxSizing = "border-box";
        redrawEditCanvas();
      }
    }

  }
}

function isStripFull() {
  return galleryEntries.length >= STRIP_MAX_PHOTOS;
}

function showStripComplete() {
  if (stripCompleteMsg) stripCompleteMsg.classList.add("visible");
  updateStripDownloadAvailability();
}

function hideStripComplete() {
  if (stripCompleteMsg) stripCompleteMsg.classList.remove("visible");
}

function updateStripDownloadAvailability() {
  if (!downloadStripBtn) return;
  downloadStripBtn.disabled = galleryEntries.length === 0;
}

const STRIP_FILE_BORDER = 36; // sebelumnya 24: bingkai lebih tebal agar motif terlihat
const STRIP_BOTTOM_PADDING = 120; // Extra padding for text
const STRIP_FILE_GAP = 16;
const STRIP_FILE_BG = "#ffffff";
let stripPhotoRects = []; // posisi tiap foto di strip (dipakai hiasan per foto)

function createPhotoStripCanvas() {
  if (galleryEntries.length === 0) return null;

  const entries = galleryEntries;
  const targetW = entries[0].canvas.width;
  const scaledHeights = entries.map((entry) =>
    Math.round(entry.canvas.height * (targetW / entry.canvas.width))
  );

  const totalH =
    STRIP_FILE_BORDER + STRIP_BOTTOM_PADDING +
    scaledHeights.reduce((sum, h) => sum + h, 0) +
    STRIP_FILE_GAP * (entries.length - 1);
  const totalW = targetW + STRIP_FILE_BORDER * 2;

  const stripCanvas = document.createElement("canvas");
  stripCanvas.width = totalW;
  stripCanvas.height = totalH;
  const stripCtx = stripCanvas.getContext("2d");

  let cursorY = STRIP_FILE_BORDER;
  stripPhotoRects = [];
  entries.forEach((entry, i) => {
    const h = scaledHeights[i];
    stripCtx.drawImage(entry.canvas, STRIP_FILE_BORDER, cursorY, targetW, h);
    stripPhotoRects.push({ x: STRIP_FILE_BORDER, y: cursorY, w: targetW, h });
    cursorY += h + STRIP_FILE_GAP;
  });

  return stripCanvas;
}

function downloadPhotoStrip() {
  const stripCanvas = createPhotoStripCanvas();
  if (!stripCanvas) return;

  stripCanvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    // Mengubah penamaan file unduhan agar default ID
    link.download = `puzzlecam_gallery_${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, "image/png");
}

function resetEverything() {
  galleryEntries.length = 0;
  clearSessionGallery();
  galleryStrip.innerHTML = "";
  galleryCount.textContent = `0 / ${STRIP_MAX_PHOTOS}`;
  updateLastPhotoPreview();
  if (galleryImportStatus) {
    galleryImportStatus.textContent = "";
    galleryImportStatus.classList.remove("is-error");
  }
  updateGalleryImportHint();
  if (galleryEmpty) {
    galleryEmpty.style.display = "block";
    galleryStrip.appendChild(galleryEmpty);
  }
  hideStripComplete();
  updateStripDownloadAvailability();
  resetPuzzleOnly();
  statusText.textContent = "all reset";
}

function renderGalleryThumb(snapshotCanvas, index) {
  const print = document.createElement("div");
  print.className = "print";

  const thumbCanvas = document.createElement("canvas");
  const THUMB_W = 220;
  const scale = THUMB_W / snapshotCanvas.width;
  thumbCanvas.width = THUMB_W;
  thumbCanvas.height = Math.round(snapshotCanvas.height * scale);
  thumbCanvas.getContext("2d").drawImage(snapshotCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);

  const label = document.createElement("div");
  label.className = "print-label";
  label.textContent = `#${String(index).padStart(2, "0")}`;

  print.appendChild(thumbCanvas);
  print.appendChild(label);
  galleryStrip.insertBefore(print, galleryStrip.firstChild);
}

function updateLastPhotoPreview() {
  const latest = galleryEntries[galleryEntries.length - 1];
  if (!latest) {
    cameraLastPhotoThumb?.removeAttribute("src");
    if (cameraLastPhotoThumb) cameraLastPhotoThumb.hidden = true;
    if (lastPhotoPreviewImage) lastPhotoPreviewImage.removeAttribute("src");
    if (cameraLastPhotoBtn) {
      cameraLastPhotoBtn.setAttribute("aria-label", "No saved photos yet");
      cameraLastPhotoBtn.title = "Finish a puzzle to save its photo here";
    }
    return;
  }

  const previewUrl = latest.canvas.toDataURL("image/jpeg", 0.82);
  if (cameraLastPhotoThumb) {
    cameraLastPhotoThumb.src = previewUrl;
    cameraLastPhotoThumb.hidden = false;
  }
  if (lastPhotoPreviewImage) lastPhotoPreviewImage.src = previewUrl;
  if (cameraLastPhotoBtn) {
    cameraLastPhotoBtn.setAttribute("aria-label", "View last saved photo");
    cameraLastPhotoBtn.title = "Preview the most recent photo in your strip";
  }
}

function renderGalleryEntries() {
  if (!galleryStrip) return;
  galleryStrip.innerHTML = "";
  if (!galleryEntries.length) {
    if (galleryEmpty) {
      galleryEmpty.style.display = "block";
      galleryStrip.appendChild(galleryEmpty);
    }
    if (galleryCount) galleryCount.textContent = `0 / ${STRIP_MAX_PHOTOS}`;
    updateLastPhotoPreview();
    return;
  }

  galleryEntries.forEach((entry, index) => renderGalleryThumb(entry.canvas, index + 1));
  if (galleryCount) galleryCount.textContent = `${galleryEntries.length} / ${STRIP_MAX_PHOTOS}`;
  if (galleryEmpty) galleryEmpty.style.display = "none";
  updateLastPhotoPreview();
}

function openLastPhotoPreview() {
  const hasPhoto = galleryEntries.length > 0;
  const preview = document.getElementById("lastPhotoPreview");
  if (!preview) return;
  const emptyMessage = document.getElementById("lastPhotoPreviewEmpty");
  const reuseButton = document.getElementById("lastPhotoReuseBtn");
  const deleteButton = document.getElementById("lastPhotoDeleteBtn");
  if (lastPhotoPreviewImage) lastPhotoPreviewImage.hidden = !hasPhoto;
  if (emptyMessage) emptyMessage.hidden = hasPhoto;
  if (reuseButton) reuseButton.hidden = !hasPhoto || isStripFull();
  if (deleteButton) deleteButton.hidden = !hasPhoto;
  preview.hidden = false;
  document.getElementById("lastPhotoCloseBtn")?.focus();
}

function closeLastPhotoPreview() {
  if (lastPhotoPreview) lastPhotoPreview.hidden = true;
}

function replayLastPhoto() {
  const latest = galleryEntries[galleryEntries.length - 1];
  if (!latest || appState !== "tracking" || isStripFull() || galleryPuzzleMode) return;

  const visible = getVisibleCanvasRect();
  const aspect = latest.canvas.width / latest.canvas.height;
  let width = visible.w * 0.82;
  let height = width / aspect;
  if (height > visible.h * 0.66) {
    height = visible.h * 0.66;
    width = height * aspect;
  }
  const box = {
    x: Math.round(visible.x + (visible.w - width) / 2),
    y: Math.round(visible.y + (visible.h - height) / 2),
    width: Math.max(GRID, Math.round(width)),
    height: Math.max(GRID, Math.round(height)),
  };
  const puzzleCanvas = document.createElement("canvas");
  puzzleCanvas.width = box.width;
  puzzleCanvas.height = box.height;
  const puzzleContext = puzzleCanvas.getContext("2d");
  puzzleContext.imageSmoothingQuality = "high";
  puzzleContext.drawImage(latest.canvas, 0, 0, box.width, box.height);
  closeLastPhotoPreview();
  preparePuzzleFromCanvas(puzzleCanvas, box);
}

function deleteLastPhoto() {
  if (!galleryEntries.length) return;
  const confirmed = window.confirm("Delete the most recent photo from your photo strip?");
  if (!confirmed) return;

  galleryEntries.pop();
  saveSessionGallery();
  renderGalleryEntries();
  hideStripComplete();
  updateStripDownloadAvailability();
  updateGalleryImportHint();
  closeLastPhotoPreview();
}

function resetPuzzleOnly() {
  puzzle.boardBox = null;
  puzzle.pieces = [];
  puzzle.solved = false;
  puzzle.fullPhotoboothCanvas = null;
  if (galleryPuzzleActionBtn) galleryPuzzleActionBtn.classList.remove("is-visible");
  appState = "tracking";
  countdown.active = false;
  drag.activeHand = null;
  drag.piece = null;
  shatter.active = false;
  shatter.fragments = [];
  shatter.pendingCanvas = null;
  fistHoldCounter = 0;
  lastSeenFrame.box = null;
  lastSeenFrame.at = 0;
  updateProgressBadge();
  const progressOverlay = document.getElementById("progressOverlay");
  if (progressOverlay) progressOverlay.style.display = "flex";
}

function fitCanvasToWindow() {
  // Let Tailwind CSS class 'w-full h-full object-cover' handle the canvas sizing natively.
}

window.addEventListener("resize", fitCanvasToWindow);

let cameraFacingMode = "user";
let cameraSwitchInProgress = false;

function stopCameraStream() {
  const stream = videoEl.srcObject;
  if (!stream) return;
  stream.getTracks().forEach((track) => track.stop());
  videoEl.srcObject = null;
}

async function initWebcam() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser does not support camera access (getUserMedia).");
  }
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: isMobile ? 1280 : 1920 },
      height: { ideal: isMobile ? 720 : 1080 },
      facingMode: cameraFacingMode
    },
    audio: false,
  });
  videoEl.srcObject = stream;

  await new Promise((resolve) => {
    videoEl.onloadedmetadata = () => {
      videoEl.play();
      resolve();
    };
  });

  if (!galleryPuzzleMode) {
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    fitCanvasToWindow();
  }
  cameraResolutionMode = "standard";
  syncCameraCapabilities();
  updateCameraFilterPreviews(true);
}

function getActiveVideoTrack() {
  return videoEl.srcObject?.getVideoTracks?.()[0] || null;
}

function setCameraSettingsMessage(message, isError = false) {
  if (!cameraSettingsStatus) return;
  cameraSettingsStatus.textContent = message;
  cameraSettingsStatus.classList.toggle("is-error", isError);
}

function syncCameraCapabilities() {
  const track = getActiveVideoTrack();
  const capabilities = track?.getCapabilities?.() || {};
  const settings = track?.getSettings?.() || {};
  const isRearCamera = settings.facingMode === "environment" || cameraFacingMode === "environment";

  if (cameraFlashBtn) {
    const hasTorch = IS_MOBILE && isRearCamera && capabilities.torch === true;
    cameraFlashBtn.hidden = !hasTorch;
    if (!hasTorch) cameraFlashMode = "auto";
    updateFlashButton();
  }

  const resolutionSection = document.getElementById("cameraResolutionSection");
  const resolutionOptions = document.getElementById("cameraResolutionOptions");
  const resolutionReadout = document.getElementById("cameraResolutionReadout");
  const widthRange = capabilities.width;
  const heightRange = capabilities.height;
  if (
    resolutionSection && resolutionOptions && resolutionReadout &&
    Number.isFinite(widthRange?.max) && Number.isFinite(heightRange?.max)
  ) {
    const clamp = (value, range) => Math.max(range.min || 1, Math.min(value, range.max));
    const standard = {
      width: clamp(1280, widthRange),
      height: clamp(720, heightRange),
    };
    const high = { width: widthRange.max, height: heightRange.max };
    const highIsDifferent =
      high.width > standard.width * 1.1 || high.height > standard.height * 1.1;

    cameraResolutionPresets = { standard, high };
    resolutionSection.hidden = false;
    const highButton = resolutionOptions.querySelector('[data-camera-resolution="high"]');
    if (highButton) highButton.hidden = !highIsDifferent;
    const activeMode = cameraResolutionMode === "high" && highIsDifferent ? "high" : "standard";
    cameraResolutionMode = activeMode;
    updateResolutionButtons(activeMode);
    resolutionReadout.textContent = `Current: ${settings.width || standard.width} × ${settings.height || standard.height}`;
  } else {
    cameraResolutionPresets = null;
    if (resolutionSection) resolutionSection.hidden = true;
  }

  const exposureSection = document.getElementById("cameraExposureSection");
  const exposureSlider = document.getElementById("cameraExposureSlider");
  const exposureValue = document.getElementById("cameraExposureValue");
  const exposureRange = capabilities.exposureCompensation;
  if (
    exposureSection && exposureSlider && exposureValue &&
    Number.isFinite(exposureRange?.min) && Number.isFinite(exposureRange?.max)
  ) {
    exposureSection.hidden = false;
    exposureSlider.min = String(exposureRange.min);
    exposureSlider.max = String(exposureRange.max);
    exposureSlider.step = String(exposureRange.step || 0.1);
    const currentExposure = settings.exposureCompensation;
    exposureSlider.value = String(Number.isFinite(currentExposure) ? currentExposure : 0);
    exposureValue.value = exposureSlider.value;
    exposureValue.textContent = exposureSlider.value;
  } else if (exposureSection) {
    exposureSection.hidden = true;
  }
}

function updateFlashButton() {
  if (!cameraFlashBtn) return;
  const label = document.getElementById("cameraFlashLabel");
  const icon = cameraFlashBtn.querySelector(".material-symbols-outlined");
  const flashLabels = {
    auto: ["Auto", "flash_auto"],
    on: ["On", "flash_on"],
    off: ["Off", "flash_off"],
  };
  const [text, iconName] = flashLabels[cameraFlashMode];
  if (label) label.textContent = text;
  if (icon) icon.textContent = iconName;
  cameraFlashBtn.setAttribute("aria-label", `Flash ${text.toLowerCase()}`);
  cameraFlashBtn.setAttribute("aria-pressed", String(cameraFlashMode === "on"));
}

async function cycleFlashMode() {
  const track = getActiveVideoTrack();
  if (!track || cameraFacingMode !== "environment") return;
  const modes = ["auto", "on", "off"];
  const previousMode = cameraFlashMode;
  const nextMode = modes[(modes.indexOf(previousMode) + 1) % modes.length];
  try {
    await track.applyConstraints({ advanced: [{ torch: nextMode === "on" }] });
    cameraFlashMode = nextMode;
    updateFlashButton();
    setCameraSettingsMessage(
      nextMode === "auto"
        ? "Auto leaves flash behavior to the camera; some browsers do not trigger a flash."
        : `Torch ${nextMode === "on" ? "on" : "off"}.`
    );
  } catch (error) {
    cameraFlashMode = previousMode;
    updateFlashButton();
    setCameraSettingsMessage(`Could not change flash: ${error.message}`, true);
  }
}

function turnOffTorchAfterCapture() {
  if (cameraFlashMode !== "on") return;
  const track = getActiveVideoTrack();
  cameraFlashMode = "off";
  updateFlashButton();
  track?.applyConstraints({ advanced: [{ torch: false }] }).catch((error) => {
    showError(`Could not turn off the camera torch: ${error.message}`);
  });
}

function updateResolutionButtons(mode) {
  document.querySelectorAll("[data-camera-resolution]").forEach((button) => {
    const selected = button.dataset.cameraResolution === mode;
    button.setAttribute("aria-pressed", String(selected));
  });
}

async function setCameraResolution(mode) {
  const track = getActiveVideoTrack();
  const preset = cameraResolutionPresets?.[mode];
  if (!track || !preset) return;
  const previousMode = cameraResolutionMode;
  try {
    await track.applyConstraints({
      width: { ideal: preset.width },
      height: { ideal: preset.height },
    });
    cameraResolutionMode = mode;
    updateResolutionButtons(mode);
    const settings = track.getSettings?.() || {};
    if (Number.isFinite(settings.width) && Number.isFinite(settings.height)) {
      canvas.width = settings.width;
      canvas.height = settings.height;
      fitCanvasToWindow();
    }
    const readout = document.getElementById("cameraResolutionReadout");
    if (readout) {
      readout.textContent = `Using ${settings.width || preset.width} × ${settings.height || preset.height}`;
    }
    setCameraSettingsMessage("");
  } catch (error) {
    cameraResolutionMode = previousMode;
    updateResolutionButtons(previousMode);
    setCameraSettingsMessage(`Could not change resolution: ${error.message}`, true);
  }
}

async function switchCamera() {
  if (!IS_MOBILE || appState !== "tracking" || cameraSwitchInProgress || !videoEl.srcObject) return;

  const previousFacingMode = cameraFacingMode;
  const currentStream = videoEl.srcObject;
  cameraSwitchInProgress = true;
  cameraFlipBtn.disabled = true;
  statusText.textContent = "switching camera…";
  currentStream.getTracks().forEach((track) => track.stop());
  videoEl.srcObject = null;
  cameraFacingMode = previousFacingMode === "user" ? "environment" : "user";

  try {
    await initWebcam();
    const activeTrack = videoEl.srcObject?.getVideoTracks()[0];
    const activeFacingMode = activeTrack?.getSettings?.().facingMode;
    if (activeFacingMode && activeFacingMode !== cameraFacingMode) {
      throw new Error("The requested camera is not available on this device.");
    }
    statusText.textContent = cameraFacingMode === "user" ? "front camera" : "back camera";
  } catch (switchError) {
    stopCameraStream();
    cameraFacingMode = previousFacingMode;

    try {
      await initWebcam();
      showError(`Could not switch camera: ${switchError.message}`);
      statusText.textContent = "camera switch failed";
    } catch (restoreError) {
      showError(`Could not switch camera or restore the previous camera: ${restoreError.message}`);
      statusText.textContent = "camera unavailable";
    }
  } finally {
    cameraSwitchInProgress = false;
    cameraFlipBtn.disabled = false;
  }
}

function withTimeout(promise, ms, timeoutMessage) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let handLandmarkerPreloadPromise = null;

function initHandLandmarker() {
  if (!handLandmarkerPreloadPromise) {
    handLandmarkerPreloadPromise = (async () => {
      let vision;
      try {
        await withTimeout(loadMediaPipe(), LOAD_TIMEOUT_MS, "Timeout loading MediaPipe library.");
        vision = await withTimeout(
          FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
          ),
          LOAD_TIMEOUT_MS,
          "Timeout loading MediaPipe (WASM) runtime. Check your internet connection or ensure cdn.jsdelivr.net is not blocked."
        );
        visionInstance = vision;
      } catch (err) {
        throw err;
      }

      // Early WebGL check to prevent activeTexture undefined crashes
      let useGPU = false;
      try {
        const testCanvas = document.createElement("canvas");
        const gl = testCanvas.getContext("webgl") || testCanvas.getContext("experimental-webgl");
        if (gl) {
          useGPU = true;
          const loseContextExt = gl.getExtension('WEBGL_lose_context');
          if (loseContextExt) loseContextExt.loseContext();
        }
      } catch (e) {
        useGPU = false;
      }

      if (useGPU) {
        try {
          const handLandmarker = await withTimeout(
            HandLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath:
                  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
                delegate: "GPU",
              },
              runningMode: "video",
              numHands: 2,
              minHandDetectionConfidence: 0.6,
              minHandPresenceConfidence: 0.6,
              minTrackingConfidence: 0.6,
            }),
            LOAD_TIMEOUT_MS,
            "Timeout downloading HandLandmarker model (~10MB) using GPU."
          );
          return handLandmarker;
        } catch (gpuErr) {
          console.warn("[PuzzleCam] Failed using GPU delegate, retrying with CPU...", gpuErr);
        }
      }

      try {
        const handLandmarker = await withTimeout(
          HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
              delegate: "CPU",
            },
            runningMode: "video",
            numHands: 2,
            minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6,
            minTrackingConfidence: 0.6,
          }),
          LOAD_TIMEOUT_MS,
          "Timeout downloading HandLandmarker model (~10MB) using CPU. Check your connection or ensure storage.googleapis.com is not blocked."
        );
        return handLandmarker;
      } catch (cpuErr) {
        throw cpuErr;
      }
    })();
  }
  return handLandmarkerPreloadPromise;
}

window.preloadHandLandmarker = () => { initHandLandmarker().catch(console.error); };

let isFallbackActive = false;
async function fallbackToCPU() {
  if (isFallbackActive) return;
  isFallbackActive = true;
  console.warn("[PuzzleCam] WebGL error detected. Falling back to CPU...");
  statusText.textContent = "WebGL error, switching to CPU...";

  try {
    const oldLandmarker = handLandmarker;
    handLandmarker = null;
    if (oldLandmarker) {
      console.log("[PuzzleCam] Discarding broken WebGL landmarker instance without calling close() to prevent deadlocks.");
    }

    await withTimeout(loadMediaPipe(), LOAD_TIMEOUT_MS, "Timeout loading MediaPipe library.");
    const vision = visionInstance || await withTimeout(
      FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      ),
      LOAD_TIMEOUT_MS,
      "Timeout loading MediaPipe (WASM) runtime for CPU fallback."
    );

    handLandmarker = await withTimeout(
      HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "CPU",
        },
        runningMode: "video",
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      }),
      LOAD_TIMEOUT_MS,
      "Timeout initializing HandLandmarker model for CPU fallback."
    );
    console.log("[PuzzleCam] CPU Fallback successfully initialized.");
    statusText.textContent = "Connected (CPU Fallback)";
  } catch (err) {
    console.error("[PuzzleCam] Failed to fall back to CPU:", err);
    showError("WebGL crashed, and CPU fallback failed. Please refresh the page.");
    statusText.textContent = "Fallback Failed";
  } finally {
    isFallbackActive = false;
  }
}

function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// [MOBILE] Cubitan yang lebih stabil di HP:
// jarak diukur dalam piksel, relatif terhadap ukuran telapak, dengan hysteresis
// (mulai mencubit lebih ketat, melepas lebih longgar). Di desktop perilaku tidak berubah.
const PINCH_ON_RATIO = 0.3;
const PINCH_OFF_RATIO = 0.45;
const pinchState = {};

function isPinching(landmarks, key = "default") {
  if (!IS_MOBILE) {
    return dist2D(landmarks[LM.THUMB_TIP], landmarks[LM.INDEX_TIP]) < PINCH_THRESHOLD;
  }
  const palm =
    Math.hypot(
      (landmarks[LM.WRIST].x - landmarks[LM.MIDDLE_MCP].x) * canvas.width,
      (landmarks[LM.WRIST].y - landmarks[LM.MIDDLE_MCP].y) * canvas.height
    ) || 1;
  const gap = Math.hypot(
    (landmarks[LM.THUMB_TIP].x - landmarks[LM.INDEX_TIP].x) * canvas.width,
    (landmarks[LM.THUMB_TIP].y - landmarks[LM.INDEX_TIP].y) * canvas.height
  );
  const ratio = gap / palm;
  const was = pinchState[key] === true;
  const now = was ? ratio < PINCH_OFF_RATIO : ratio < PINCH_ON_RATIO;
  pinchState[key] = now;
  return now;
}

function isFist(landmarks) {
  const wrist = landmarks[LM.WRIST];
  const pairs = [
    [LM.INDEX_TIP, LM.INDEX_MCP],
    [LM.MIDDLE_TIP, LM.MIDDLE_MCP],
    [LM.RING_TIP, LM.RING_MCP],
    [LM.PINKY_TIP, LM.PINKY_MCP],
  ];
  let curled = 0;
  for (const [tipIdx, mcpIdx] of pairs) {
    if (dist2D(landmarks[tipIdx], wrist) < dist2D(landmarks[mcpIdx], wrist)) curled++;
  }
  return curled >= 4;
}

function toPixel(landmarkNorm) {
  return { x: landmarkNorm.x * canvas.width, y: landmarkNorm.y * canvas.height };
}

function mirrorLandmarkX(landmark) {
  return { x: cameraFacingMode === "user" ? 1 - landmark.x : landmark.x, y: landmark.y };
}

function computeHandFrame(indexTipA, indexTipB) {
  const a = toPixel(indexTipA);
  const b = toPixel(indexTipB);

  const minX = Math.min(a.x, b.x) - FRAME_PADDING;
  const maxX = Math.max(a.x, b.x) + FRAME_PADDING;
  const minY = Math.min(a.y, b.y) - FRAME_PADDING;
  const maxY = Math.max(a.y, b.y) + FRAME_PADDING;

  const x = Math.max(0, minX);
  const y = Math.max(0, minY);
  const width = Math.min(canvas.width, maxX) - x;
  const height = Math.min(canvas.height, maxY) - y;

  return { x, y, width, height };
}

const freezeGate = { holding: false, since: 0 };

const FRAME_GRACE_MS = 450;
const lastSeenFrame = { box: null, at: 0 };

const countdown = {
  active: false,
  startedAt: 0,
};

function startCountdown(frameBox) {
  puzzle.boardBox = { ...frameBox };
  appState = "countdown";
  countdown.active = true;
  countdown.startedAt = performance.now();
}

function drawCountdownOverlay(box) {
  const elapsed = (performance.now() - countdown.startedAt) / 1000;
  const remaining = COUNTDOWN_SECONDS - elapsed;

  if (remaining <= 0) {
    finishCountdownAndCapture(box);
    return;
  }

  applyBWInsideBox(box);

  ctx.save();
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.width, box.height);

  const n = Math.ceil(remaining);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  ctx.fillStyle = "rgba(10,10,8,0.45)";
  ctx.fillRect(box.x, box.y, box.width, box.height);

  ctx.font = `${Math.max(48, Math.min(box.width, box.height) * 0.4)}px 'IBM Plex Mono', monospace`;
  ctx.fillStyle = "#f5c518";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(n), cx, cy);
  ctx.restore();

  statusText.textContent = `mengambil gambar dalam ${n}…`;
}

function gaussianNoise(std) {
  const u1 = Math.random() || 1e-6;
  const u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * std;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function preparePuzzleFromCanvas(sourceCanvas, box) {
  const tileW = Math.floor(sourceCanvas.width / GRID);
  const tileH = Math.floor(sourceCanvas.height / GRID);
  const pieces = [];

  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const sx = col * tileW;
      const sy = row * tileH;
      const w = col === GRID - 1 ? sourceCanvas.width - sx : tileW;
      const h = row === GRID - 1 ? sourceCanvas.height - sy : tileH;

      const pieceCanvas = document.createElement("canvas");
      pieceCanvas.width = w;
      pieceCanvas.height = h;
      const pieceContext = pieceCanvas.getContext("2d");
      pieceContext.imageSmoothingQuality = "high";
      pieceContext.drawImage(sourceCanvas, sx, sy, w, h, 0, 0, w, h);

      pieces.push({
        row, col,
        canvas: pieceCanvas,
        w, h,
        x: 0, y: 0,
        placed: false,
        dragging: false,
      });
    }
  }

  const slots = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      slots.push({ x: box.x + col * tileW, y: box.y + row * tileH });
    }
  }
  shuffle(slots);

  pieces.forEach((piece, i) => {
    piece.x = slots[i].x;
    piece.y = slots[i].y;
    if (isNearOwnCell(piece, box, tileW, tileH)) {
      snapPieceToCell(piece, box, tileW, tileH);
    }
  });

  puzzle.fullPhotoboothCanvas = sourceCanvas;
  puzzle.boardBox = box;
  puzzle.pieces = pieces;
  puzzle.tileW = tileW;
  puzzle.tileH = tileH;
  puzzle.solved = pieces.every((piece) => piece.placed);
  appState = "puzzle";
  fistHoldCounter = 0;
  updateProgressBadge();
}

function finishCountdownAndCapture(box) {
  countdown.active = false;

  const mirroredFrame = document.createElement("canvas");
  mirroredFrame.width = canvas.width;
  mirroredFrame.height = canvas.height;
  const mirroredCtx = mirroredFrame.getContext("2d");
  mirroredCtx.save();
  if (cameraFacingMode === "user") {
    mirroredCtx.translate(mirroredFrame.width, 0);
    mirroredCtx.scale(-1, 1);
  }
  mirroredCtx.filter = getFilterString(); // APPLY FILTER TO THE SNAPSHOT
  mirroredCtx.drawImage(videoEl, 0, 0, mirroredFrame.width, mirroredFrame.height);
  mirroredCtx.filter = 'none'; // RESET
  mirroredCtx.restore();
  filterOverlay(mirroredCtx, 0, 0, mirroredFrame.width, mirroredFrame.height, true); // termasuk butiran dan pendar

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = Math.max(1, Math.round(box.width));
  cropCanvas.height = Math.max(1, Math.round(box.height));
  const cropCtx = cropCanvas.getContext("2d");
  cropCtx.drawImage(
    mirroredFrame,
    box.x, box.y, box.width, box.height,
    0, 0, cropCanvas.width, cropCanvas.height
  );

  turnOffTorchAfterCapture();
  preparePuzzleFromCanvas(cropCanvas, box);
}

const drag = {
  activeHand: null,
  piece: null,
  offsetX: 0,
  offsetY: 0,
};

function isNearOwnCell(piece, box, tileW, tileH) {
  const correctX = box.x + piece.col * tileW;
  const correctY = box.y + piece.row * tileH;
  const dx = piece.x - correctX;
  const dy = piece.y - correctY;
  const tolerance = Math.min(tileW, tileH) * SNAP_DISTANCE_RATIO;
  return Math.sqrt(dx * dx + dy * dy) < tolerance;
}

function reconcilePlacedState(box, tileW, tileH) {
  if (!box || !puzzle.pieces.length) return false;
  for (const piece of puzzle.pieces) {
    if (piece.displacing || piece.dragging) continue;
    piece.placed = isNearOwnCell(piece, box, tileW, tileH);
  }
  return puzzle.pieces.every((p) => p.placed);
}

function snapPieceToCell(piece, box, tileW, tileH) {
  displaceCellOccupant(piece, piece.row, piece.col, box, tileW, tileH);
  piece.x = box.x + piece.col * tileW;
  piece.y = box.y + piece.row * tileH;
  piece.placed = true;
}

function displaceCellOccupant(piece, targetRow, targetCol, box, tileW, tileH) {
  const cellX = box.x + targetCol * tileW;
  const cellY = box.y + targetRow * tileH;

  const occupant = puzzle.pieces.find((p) => {
    if (p === piece || p.displacing) return false;
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    return (
      cx >= cellX && cx < cellX + tileW &&
      cy >= cellY && cy < cellY + tileH
    );
  });
  if (!occupant) return;

  if (occupant.row === targetRow && occupant.col === targetCol && occupant.placed) {
    return;
  }

  occupant.placed = false;

  const freeCells = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      if (row === targetRow && col === targetCol) continue;
      const cx0 = box.x + col * tileW;
      const cy0 = box.y + row * tileH;
      const taken = puzzle.pieces.some((p) => {
        if (p === occupant || p === piece || p.displacing) return false;
        const cx = p.x + p.w / 2;
        const cy = p.y + p.h / 2;
        return cx >= cx0 && cx < cx0 + tileW && cy >= cy0 && cy < cy0 + tileH;
      });
      if (!taken) freeCells.push({ row, col });
    }
  }

  let targetSlot;
  if (freeCells.length > 0) {
    targetSlot = freeCells[Math.floor(Math.random() * freeCells.length)];
  } else {
    targetSlot = { row: occupant.row, col: occupant.col };
  }

  const targetX = box.x + targetSlot.col * tileW;
  const targetY = box.y + targetSlot.row * tileH;

  animateDisplacement(occupant, targetX, targetY, box);
}

const DISPLACE_ANIM_MS = 220;

function animateDisplacement(piece, targetX, targetY, box) {
  const startX = piece.x;
  const startY = piece.y;
  const startedAt = performance.now();

  piece.displacing = true;

  function step() {
    const t = Math.min(1, (performance.now() - startedAt) / DISPLACE_ANIM_MS);
    const eased = 1 - Math.pow(1 - t, 3);

    piece.x = startX + (targetX - startX) * eased;
    piece.y = startY + (targetY - startY) * eased;

    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      piece.x = targetX;
      piece.y = targetY;
      piece.displacing = false;
      clampPieceToBoard(piece);
    }
  }

  requestAnimationFrame(step);
}

function findNearestPiece(px, py) {
  let best = null;
  let bestDist = Infinity;
  for (const piece of puzzle.pieces) {
    if (piece.displacing) continue;
    const cx = piece.x + piece.w / 2;
    const cy = piece.y + piece.h / 2;
    const d = Math.hypot(px - cx, py - cy);
    // [MOBILE] area ambil lebih luas di HP
    if (d < Math.max(piece.w, piece.h) * (IS_MOBILE ? 1.0 : 0.75) && d < bestDist) {
      best = piece;
      bestDist = d;
    }
  }
  return best;
}

function handleDragForHand(handLabel, pinching, indexPx) {
  if (pinching) {
    if (drag.activeHand === null) {
      const candidate = findNearestPiece(indexPx.x, indexPx.y);
      if (candidate) {
        drag.activeHand = handLabel;
        drag.piece = candidate;
        drag.offsetX = indexPx.x - candidate.x;
        drag.offsetY = indexPx.y - candidate.y;
        candidate.dragging = true;
        candidate.placed = false;
      }
    } else if (drag.activeHand === handLabel && drag.piece) {
      drag.piece.x = indexPx.x - drag.offsetX;
      drag.piece.y = indexPx.y - drag.offsetY;
    }
  } else {
    if (drag.activeHand === handLabel && drag.piece) {
      const piece = drag.piece;
      piece.dragging = false;
      if (isNearOwnCell(piece, puzzle.boardBox, puzzle.tileW, puzzle.tileH)) {
        snapPieceToCell(piece, puzzle.boardBox, puzzle.tileW, puzzle.tileH);
      } else {
        const box = puzzle.boardBox;
        const cx = piece.x + piece.w / 2;
        const cy = piece.y + piece.h / 2;
        const dropCol = Math.min(
          GRID - 1,
          Math.max(0, Math.floor((cx - box.x) / puzzle.tileW))
        );
        const dropRow = Math.min(
          GRID - 1,
          Math.max(0, Math.floor((cy - box.y) / puzzle.tileH))
        );

        piece.x = box.x + dropCol * puzzle.tileW;
        piece.y = box.y + dropRow * puzzle.tileH;
        piece.placed = (dropCol === piece.col && dropRow === piece.row);

        displaceCellOccupant(piece, dropRow, dropCol, box, puzzle.tileW, puzzle.tileH);
      }
      drag.activeHand = null;
      drag.piece = null;
      puzzle.solved = reconcilePlacedState(puzzle.boardBox, puzzle.tileW, puzzle.tileH);
      updateProgressBadge();
    }
  }
}

function clampPieceToBoard(piece) {
  const box = puzzle.boardBox;
  piece.x = Math.min(Math.max(piece.x, box.x), box.x + box.width - piece.w);
  piece.y = Math.min(Math.max(piece.y, box.y), box.y + box.height - piece.h);
}

function drawBoardAndPieces() {
  const box = puzzle.boardBox;

  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.15)";
  ctx.fillRect(box.x, box.y, box.width, box.height);

  ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      ctx.strokeRect(box.x + col * puzzle.tileW, box.y + row * puzzle.tileH, puzzle.tileW, puzzle.tileH);
    }
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "rgba(245,197,24,0.45)";
  ctx.lineWidth = 1.5;
  for (let i = 1; i < GRID; i++) {
    ctx.beginPath();
    ctx.moveTo(box.x + i * puzzle.tileW, box.y);
    ctx.lineTo(box.x + i * puzzle.tileW, box.y + box.height);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(box.x, box.y + i * puzzle.tileH);
    ctx.lineTo(box.x + box.width, box.y + i * puzzle.tileH);
    ctx.stroke();
  }
  ctx.restore();

  const sorted = [...puzzle.pieces].sort((a, b) => (a.dragging ? 1 : 0) - (b.dragging ? 1 : 0));

  for (const piece of sorted) {
    ctx.save();
    if (piece.dragging) {
      ctx.shadowColor = "rgba(245,197,24,0.9)";
      ctx.shadowBlur = 14;
    }
    ctx.drawImage(piece.canvas, piece.x, piece.y, piece.w, piece.h);
    ctx.strokeStyle = piece.placed ? "#5fae6e" : "rgba(234,229,214,0.85)";
    ctx.lineWidth = piece.dragging ? 3 : 2;
    ctx.strokeRect(piece.x, piece.y, piece.w, piece.h);
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = puzzle.solved ? "#5fae6e" : "#f5c518";
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.width, box.height);
  ctx.restore();

  if (puzzle.solved) {
    ctx.save();
    ctx.fillStyle = "rgba(95,174,110,0.15)";
    ctx.fillRect(box.x, box.y, box.width, box.height);
    ctx.restore();
  }
}

function updateProgressBadge() {
  const puzzleSolvedBanner = document.getElementById("puzzleSolvedBanner");
  if (appState !== "puzzle") {
    progressBadge.classList.add("hidden");
    progressBadge.classList.remove("visible", "solved");
    puzzleSolvedBanner.classList.add("hidden");
    return;
  }
  progressBadge.classList.remove("hidden");
  const placedCount = puzzle.pieces.filter((p) => p.placed).length;
  progressText.textContent = `${placedCount} / ${puzzle.pieces.length} pieces placed`;
  progressBadge.classList.add("visible");
  progressBadge.classList.toggle("solved", puzzle.solved);
  if (galleryPuzzleActionBtn) {
    galleryPuzzleActionBtn.classList.toggle("is-visible", galleryPuzzleMode && puzzle.solved);
  }

  if (puzzle.solved) {
    puzzleSolvedBanner.classList.remove("hidden");
  } else {
    puzzleSolvedBanner.classList.add("hidden");
  }
}

function drawVideoFrame() {
  ctx.save();
  if (cameraFacingMode === "user") {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.filter = getFilterString();
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  ctx.filter = "none";
  ctx.restore();
  filterOverlay(ctx, 0, 0, canvas.width, canvas.height, false);
}

function applyBWInsideBox(box) {
  const x = Math.max(0, Math.round(box.x));
  const y = Math.max(0, Math.round(box.y));
  const w = Math.min(canvas.width - x, Math.round(box.width));
  const h = Math.min(canvas.height - y, Math.round(box.height));
  if (w <= 0 || h <= 0) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.filter = getFilterString();
  if (cameraFacingMode === "user") {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

  ctx.restore();
  filterOverlay(ctx, x, y, w, h, false); // efek ringan untuk tampilan langsung
}

function drawLiveFrameOverlay(box) {
  ctx.save();
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 3;
  ctx.strokeRect(box.x, box.y, box.width, box.height);

  const cornerLen = 18;
  ctx.lineWidth = 4;
  const corners = [
    [box.x, box.y, 1, 1],
    [box.x + box.width, box.y, -1, 1],
    [box.x, box.y + box.height, 1, -1],
    [box.x + box.width, box.y + box.height, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + cornerLen * dy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + cornerLen * dx, cy);
    ctx.stroke();
  }
  ctx.restore();
}

function isPointInBoard(px, py, box) {
  if (!box) return false;
  return (
    px >= box.x &&
    px <= box.x + box.width &&
    py >= box.y &&
    py <= box.y + box.height
  );
}

function drawHandSkeleton(landmarksPx) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(255,255,255,0.85)";
  ctx.shadowBlur = 10;
  ctx.strokeStyle = "white";
  ctx.lineWidth = 3;

  for (const [iA, iB] of HAND_CONNECTIONS) {
    const a = landmarksPx[iA];
    const b = landmarksPx[iB];
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  ctx.shadowBlur = 6;
  ctx.fillStyle = "white";
  for (const p of landmarksPx) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawHandSkeletonsOverBoard(handsLandmarks, box) {
  if (!box || !handsLandmarks || handsLandmarks.length === 0) return;

  for (const lm of handsLandmarks) {
    const landmarksPx = lm.map((pt) => toPixel(mirrorLandmarkX(pt)));
    const overBoard = landmarksPx.some((p) => isPointInBoard(p.x, p.y, box));
    if (overBoard) {
      drawHandSkeleton(landmarksPx);
    }
  }
}

function startShatter(sourceCanvas, box) {
  const cols = SHATTER_COLS;
  const rows = SHATTER_ROWS;
  const fragW = sourceCanvas.width / cols;
  const fragH = sourceCanvas.height / rows;
  const fragments = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const sx = col * fragW;
      const sy = row * fragH;

      const fragCanvas = document.createElement("canvas");
      fragCanvas.width = Math.ceil(fragW);
      fragCanvas.height = Math.ceil(fragH);
      fragCanvas.getContext("2d").drawImage(
        sourceCanvas,
        sx, sy, fragW, fragH,
        0, 0, fragCanvas.width, fragCanvas.height
      );

      const cx = box.x + sx + fragW / 2;
      const cy = box.y + sy + fragH / 2;

      const boardCx = box.x + box.width / 2;
      const boardCy = box.y + box.height / 2;
      const dirX = cx - boardCx;
      const dirY = cy - boardCy;
      const dirLen = Math.max(1, Math.hypot(dirX, dirY));
      const speed = 90 + Math.random() * 160;

      fragments.push({
        canvas: fragCanvas,
        x: cx,
        y: cy,
        w: fragW,
        h: fragH,
        vx: (dirX / dirLen) * speed + (Math.random() - 0.5) * 40,
        vy: (dirY / dirLen) * speed + (Math.random() - 0.5) * 40 - 60,
        rotation: 0,
        rotationSpeed: (Math.random() - 0.5) * 6,
        gravity: 220 + Math.random() * 80,
      });
    }
  }

  shatter.fragments = fragments;
  shatter.active = true;
  shatter.startedAt = performance.now();
  appState = "shattering";
}

function updateAndDrawShatter() {
  const elapsedMs = performance.now() - shatter.startedAt;
  const t = Math.min(1, elapsedMs / SHATTER_DURATION_MS);

  if (t >= 1) {
    finishShatter();
    return;
  }

  const dt = 1 / 60;
  const fadeStart = 0.45;

  ctx.save();
  for (const frag of shatter.fragments) {
    frag.x += frag.vx * dt;
    frag.y += frag.vy * dt;
    frag.vy += frag.gravity * dt;
    frag.rotation += frag.rotationSpeed * dt;

    const alpha = t < fadeStart ? 1 : Math.max(0, 1 - (t - fadeStart) / (1 - fadeStart));
    const scale = 1 - t * 0.25;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(frag.x, frag.y);
    ctx.rotate(frag.rotation);
    ctx.scale(scale, scale);
    ctx.drawImage(frag.canvas, -frag.w / 2, -frag.h / 2, frag.w, frag.h);
    ctx.restore();
  }
  ctx.restore();
}

function finishShatter() {
  shatter.active = false;
  shatter.fragments = [];
  if (shatter.pendingCanvas) {
    addToGallery(shatter.pendingCanvas);
    shatter.pendingCanvas = null;
  }

  if (galleryPuzzleMode && appState !== "edit_photo") {
    galleryPuzzleCompleted += 1;
    if (galleryPuzzleQueue.length) {
      startNextGalleryPuzzle();
      return;
    }
    finishGalleryPuzzleSession();
    return;
  }

  if (appState === "edit_photo") {
    galleryPuzzleMode = false;
    galleryPuzzleQueue = [];
    document.getElementById('app').classList.remove('gallery-puzzle-mode');
  } else {
    resetPuzzleOnly();
  }
}

function handleFistReset() {
  if (appState !== "puzzle") {
    statusText.textContent = "reset (fist)";
    resetPuzzleOnly();
    return;
  }

  const reallySolved = reconcilePlacedState(puzzle.boardBox, puzzle.tileW, puzzle.tileH);
  puzzle.solved = reallySolved;

  if (reallySolved && puzzle.fullPhotoboothCanvas) {
    shatter.pendingCanvas = puzzle.fullPhotoboothCanvas;
    startShatter(puzzle.fullPhotoboothCanvas, puzzle.boardBox);
  } else {
    statusText.textContent = "reset (fist)";
    resetPuzzleOnly();
  }
}

if (galleryPuzzleActionBtn) {
  galleryPuzzleActionBtn.addEventListener("click", () => {
    if (!galleryPuzzleMode || !puzzle.solved) return;
    galleryPuzzleActionBtn.classList.remove("is-visible");
    handleFistReset();
  });
}

let handLandmarker = null;
let visionInstance = null;
let fistHoldCounter = 0;

function galleryPuzzleStatusMessage() {
  return `Photo ${galleryPuzzleCompleted + 1} of ${galleryPuzzleTotal}: drag the pieces into place, then choose Save & Continue.`;
}

function processResults(result) {
  if (appState === "edit_photo" || appState === "welcome") {
    return;
  }

  if (appState === "shattering") {
    updateAndDrawShatter();
    statusText.textContent = "saving…";
    return;
  }

  const handsLandmarks = result.landmarks || [];
  const noHands = handsLandmarks.length === 0;

  if (noHands) {
    statusDot.className = puzzle.solved ? "status-dot solved" : "status-dot";
    fistHoldCounter = 0;
    freezeGate.holding = false;

    // [MOBILE] jangan lepas kepingan yang sedang digeser dengan jari/mouse
    if (drag.activeHand && drag.activeHand !== "touch" && drag.piece) {
      handleDragForHand(drag.activeHand, false, { x: drag.piece.x, y: drag.piece.y });
    }

    if (appState === "tracking") {
      const sinceLastSeen = performance.now() - lastSeenFrame.at;
      if (lastSeenFrame.box && sinceLastSeen < FRAME_GRACE_MS) {
        applyBWInsideBox(lastSeenFrame.box);
        drawLiveFrameOverlay(lastSeenFrame.box);
      }
      statusText.textContent = isStripFull()
        ? "gallery full - download or reset to continue"
        : "searching for hands…";
      return;
    }

    if (appState === "countdown") {
      drawCountdownOverlay(puzzle.boardBox);
      return;
    }

    if (appState === "puzzle") {
      puzzle.solved = reconcilePlacedState(puzzle.boardBox, puzzle.tileW, puzzle.tileH);
      updateProgressBadge();
      drawBoardAndPieces();
      statusText.textContent = galleryPuzzleMode
        ? (puzzle.solved ? "Puzzle solved! Choose Save & Continue or hold a fist to save." : galleryPuzzleStatusMessage())
        : (puzzle.solved ? "puzzle selesai! kepalkan tangan untuk menyimpan" : "susun puzzle menggunakan gestur pinch");
      return;
    }

    return;
  }

  statusDot.className = puzzle.solved ? "status-dot solved" : "status-dot live";

  const anyFist = handsLandmarks.some((lm) => isFist(lm));
  const draggingNow = drag.activeHand !== null && drag.piece !== null;
  if (anyFist && !draggingNow && appState !== "tracking") {
    fistHoldCounter++;
    if (fistHoldCounter >= FIST_HOLD_FRAMES) {
      fistHoldCounter = 0;
      handleFistReset();
      return;
    }
  } else {
    fistHoldCounter = 0;
  }

  if (appState === "tracking") {
    if (isStripFull()) {
      statusText.textContent = "galeri penuh — unduh atau reset untuk lanjut";
      return;
    }
    if (handsLandmarks.length === 2) {
      const [handA, handB] = handsLandmarks;
      const indexA = mirrorLandmarkX(handA[LM.INDEX_TIP]);
      const indexB = mirrorLandmarkX(handB[LM.INDEX_TIP]);
      const frameBox = computeHandFrame(indexA, indexB);

      if (frameBox.width > 4 && frameBox.height > 4) {
        applyBWInsideBox(frameBox);
        drawLiveFrameOverlay(frameBox);
        lastSeenFrame.box = frameBox;
        lastSeenFrame.at = performance.now();
      }

      const bothPinching = isPinching(handA, "A") && isPinching(handB, "B");
      if (bothPinching && frameBox.width > 40 && frameBox.height > 40) {
        if (!freezeGate.holding) {
          freezeGate.holding = true;
          freezeGate.since = performance.now();
        }
        statusDot.className = "status-dot armed";
        statusText.textContent = "tahan gestur pinch…";

        if (performance.now() - freezeGate.since > FREEZE_HOLD_MS) {
          freezeGate.holding = false;
          startCountdown(frameBox);
        }
      } else {
        freezeGate.holding = false;
        statusText.textContent = "tangan terdeteksi";
      }
    } else {
      freezeGate.holding = false;
      const sinceLastSeen = performance.now() - lastSeenFrame.at;
      if (lastSeenFrame.box && sinceLastSeen < FRAME_GRACE_MS) {
        applyBWInsideBox(lastSeenFrame.box);
        drawLiveFrameOverlay(lastSeenFrame.box);
        statusText.textContent = "tangan terdeteksi";
      } else {
        statusText.textContent = "tangan terdeteksi";
      }
    }
    return;
  }

  if (appState === "countdown") {
    drawCountdownOverlay(puzzle.boardBox);
    return;
  }

  if (appState === "puzzle") {
    const labelsPresent = new Set();
    const handedness = result.handedness || [];

    handsLandmarks.forEach((lm, i) => {
      const label = handedness[i] && handedness[i][0] ? handedness[i][0].categoryName : (i === 0 ? "Left" : "Right");
      labelsPresent.add(label);
      const pinching = isPinching(lm, label);
      const indexPx = toPixel(mirrorLandmarkX(lm[LM.INDEX_TIP]));
      handleDragForHand(label, pinching, smoothPoint(label, indexPx, pinching));
    });

    // [MOBILE] jangan lepas kepingan yang sedang digeser dengan jari/mouse
    if (drag.activeHand && drag.activeHand !== "touch" && !labelsPresent.has(drag.activeHand) && drag.piece) {
      handleDragForHand(drag.activeHand, false, { x: drag.piece.x, y: drag.piece.y });
    }

    if (!drag.piece) {
      puzzle.solved = reconcilePlacedState(puzzle.boardBox, puzzle.tileW, puzzle.tileH);
      updateProgressBadge();
    }

    drawBoardAndPieces();
    drawHandSkeletonsOverBoard(handsLandmarks, puzzle.boardBox);

    statusText.textContent = galleryPuzzleMode
      ? (puzzle.solved ? "Puzzle solved! Choose Save & Continue or hold a fist to save." : galleryPuzzleStatusMessage())
      : (puzzle.solved
        ? (fistHoldCounter > 0
          ? `menyimpan… tahan kepalan tangan (${fistHoldCounter}/${FIST_HOLD_FRAMES})`
          : "puzzle selesai! kepalkan tangan untuk menyimpan")
        : "susun puzzle menggunakan gestur pinch");
  }
}

let lastDetectTime = 0;
let loopRunning = false;
let currentLandmarks = [];
let currentHandedness = [];

function updateHandTracking(nowMs) {
  if (!handLandmarker) return;

  if (nowMs - lastDetectTime >= 30) {
    lastDetectTime = nowMs;
    try {
      const result = handLandmarker.detectForVideo(videoEl, nowMs);
      currentLandmarks = result.landmarks || [];
      currentHandedness = result.handedness || [];
    } catch (detectErr) {
      console.error("[PuzzleCam] Detection error:", detectErr);
      if (detectErr.message && (detectErr.message.includes("activeTexture") || detectErr.message.includes("WebGL"))) {
        fallbackToCPU();
      }
    }
  }

  processResults({ landmarks: currentLandmarks, handedness: currentHandedness });
}

function renderLoop() {
  if (!loopRunning) return;
  const activeStates = ["tracking", "countdown", "freeze", "puzzle", "shattering"];
  const cameraFrameReady = activeStates.includes(appState) && videoEl.srcObject && videoEl.readyState >= 2;

  if (cameraFrameReady) {
    // Always draw the video frame so the camera preview never freezes
    drawVideoFrame();
    if (handLandmarker) {
      updateHandTracking(performance.now());
    } else if (galleryPuzzleMode && appState === "puzzle") {
      drawBoardAndPieces();
      updateProgressBadge();
    }
  } else if (galleryPuzzleMode && appState === "puzzle") {
    drawBoardAndPieces();
    updateProgressBadge();
  }

  requestAnimationFrame(renderLoop);
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.style.display = "block";
}

function showLoaderError(message) {
  loaderText.textContent = message;
  loaderText.style.color = "#e0533d";
  loaderRetry.classList.remove("hidden");
}

function resetLoaderUI() {
  loadingOverlay.style.display = "";
  loadingOverlay.classList.remove("hidden");
  loaderText.style.color = "";
  loaderText.textContent = "memuat model HandLandmarker…";
  loaderRetry.classList.add("hidden");
  errorBanner.style.display = "none";
}

async function boot({ galleryPuzzle = false } = {}) {
  if (galleryPuzzle) {
    loadingOverlay.style.display = "none";
    errorBanner.style.display = "none";
  } else {
    resetLoaderUI();
  }

  let settled = false;
  const watchdogMs = (LOAD_TIMEOUT_MS * 2) + 5000;
  const watchdog = setTimeout(() => {
    if (!settled) {
      if (galleryPuzzle) {
        showError("Hand tracking took too long to load. You can still drag the pieces with touch or mouse.");
      } else {
        showLoaderError("Loading process took too long. Click try again or check your connection.");
      }
    }
  }, watchdogMs);

  const cancelGalleryBoot = () => {
    if (!galleryPuzzle || galleryPuzzleMode) return false;
    stopCameraStream();
    settled = true;
    clearTimeout(watchdog);
    loadingOverlay.style.display = galleryPuzzleMode ? "none" : "";
    return true;
  };

  try {
    if (cancelGalleryBoot()) return;

    if (!videoEl.srcObject) {
      await initWebcam();
    }
    if (cancelGalleryBoot()) return;

    if (!handLandmarker) {
      handLandmarker = await initHandLandmarker();
    }
    if (cancelGalleryBoot()) return;

    settled = true;
    clearTimeout(watchdog);
    loadingOverlay.classList.add("hidden");
    loadingOverlay.style.display = galleryPuzzleMode ? "none" : "";
    const progressOverlay = document.getElementById("progressOverlay");
    if (progressOverlay) progressOverlay.style.display = "flex";
    if (!galleryPuzzleMode) statusText.textContent = "siap";
    setupMobileUI(); // [MOBILE]

    if (!loopRunning) {
      loopRunning = true;
      requestAnimationFrame(renderLoop);
    }
  } catch (err) {
    settled = true;
    clearTimeout(watchdog);
    const message = err && err.name === "NotAllowedError"
      ? "Camera permission denied. Enable it in browser settings and click try again."
      : err && err.name === "NotFoundError"
        ? "No webcam found."
        : (err && err.message) || "Failed to start application.";
    if (galleryPuzzleMode) {
      stopCameraStream();
      showError(`${message} Hand tracking is unavailable; use touch or mouse to move pieces.`);
    } else {
      showLoaderError(message);
    }
  }
}

loaderRetry.addEventListener("click", () => {
  boot();
});

if (downloadStripBtn) {
  downloadStripBtn.addEventListener("click", downloadPhotoStrip);
  updateStripDownloadAvailability();
}

if (resetAllBtn) {
  resetAllBtn.addEventListener("click", () => {
    const confirmed = window.confirm(
      "Are you sure you want to delete all photos in the gallery and start over?"
    );
    if (confirmed) resetEverything();
  });
}

// ================= WELCOME SCREEN LOGIC =================
let selectedFilter = 'none';
let currentLayout = '3';

// Filter tambahan: Warm Glow diganti Golden Hour (hasilnya mirip), dan 4 filter baru dibuat dengan
// menyalin tombol yang ada. Dilakukan sebelum tombol dikumpulkan agar handler klik ikut terpasang.
(function setupExtraFilters() {
  const first = document.querySelector('.filter-btn');
  if (!first) return;
  const container = first.parentElement;
  const buttons = () => Array.from(container.querySelectorAll('.filter-btn'));
  const byId = (id) => buttons().find((b) => b.getAttribute('data-filter') === id);

  const warm = byId('warm');
  if (warm) {
    warm.setAttribute('data-filter', 'golden');
    warm.textContent = 'Golden Hour';
  }
  const template = byId('bw') || first;
  [['pastel', 'Pastel Dream'], ['faded', 'Faded Film'], ['noir', 'Noir Booth'], ['glow', 'Dreamy Glow']].forEach(([id, label]) => {
    if (byId(id)) return;
    const b = template.cloneNode(true);
    b.setAttribute('data-filter', id);
    b.textContent = label;
    container.appendChild(b);
  });
  // Urutan tampil dikelompokkan menurut suasana
  ['none', 'pastel', 'korean', 'golden', 'faded', 'vintage', 'glow', 'bw', 'noir', 'cool'].forEach((id) => {
    const b = byId(id);
    if (b) container.appendChild(b);
  });
})();

const filterBtns = document.querySelectorAll('.filter-btn');
const cameraFilterSelect = document.getElementById('cameraFilterSelect');
const cameraFilterRail = document.getElementById("cameraFilterRail");
const cameraFilterPreviewCanvases = new Map();

if (cameraFilterRail) {
  filterBtns.forEach((button) => {
    const filterId = button.getAttribute("data-filter");
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "camera-filter-swatch";
    swatch.dataset.cameraFilter = filterId;
    swatch.setAttribute("aria-label", `Use ${button.textContent.trim()} filter`);
    swatch.setAttribute("aria-pressed", button.getAttribute("aria-pressed") === "true" ? "true" : "false");
    if (button.getAttribute("aria-pressed") === "true") swatch.classList.add("is-selected");
    const preview = document.createElement("canvas");
    preview.className = "camera-filter-preview";
    preview.width = 96;
    preview.height = 64;
    const label = document.createElement("span");
    label.textContent = button.textContent.trim();
    swatch.append(preview, label);
    swatch.addEventListener("click", () => setSelectedFilter(filterId));
    cameraFilterRail.appendChild(swatch);
    cameraFilterPreviewCanvases.set(filterId, preview);
  });
}

function updateCameraFilterPreviews(force = false) {
  if (!cameraFilterExpanded || !videoEl.videoWidth || !videoEl.videoHeight) return;
  const now = performance.now();
  if (!force && now - cameraFilterPreviewUpdatedAt < 800) return;
  cameraFilterPreviewUpdatedAt = now;

  cameraFilterPreviewCanvases.forEach((preview, filterId) => {
    const previewContext = preview.getContext("2d");
    if (!previewContext) return;
    previewContext.save();
    if (cameraFacingMode === "user") {
      previewContext.translate(preview.width, 0);
      previewContext.scale(-1, 1);
    }
    previewContext.filter = getFilterString(filterId);
    previewContext.drawImage(videoEl, 0, 0, preview.width, preview.height);
    previewContext.restore();
  });
}

function setCameraFilterExpanded(expanded) {
  cameraFilterExpanded = expanded;
  if (cameraFilterPanel) cameraFilterPanel.dataset.expanded = String(expanded);
  if (cameraFilterRail) cameraFilterRail.hidden = !expanded;
  if (cameraFilterToggleBtn) {
    cameraFilterToggleBtn.setAttribute("aria-expanded", String(expanded));
    cameraFilterToggleBtn.setAttribute("aria-label", expanded ? "Collapse filters" : "Expand filters");
  }
  const icon = document.getElementById("cameraFilterToggleIcon");
  if (icon) icon.textContent = expanded ? "keyboard_arrow_up" : "keyboard_arrow_down";
  if (expanded) updateCameraFilterPreviews(true);
}

cameraFilterToggleBtn?.addEventListener("click", () => {
  setCameraFilterExpanded(!cameraFilterExpanded);
});
cameraFilterPanel?.addEventListener("click", (event) => {
  if (!cameraFilterExpanded && !cameraFilterToggleBtn?.contains(event.target)) {
    setCameraFilterExpanded(true);
  }
});
setCameraFilterExpanded(cameraFilterExpanded);

function setSelectedFilter(filterId) {
  const selectedButton = Array.from(filterBtns).find(
    (button) => button.getAttribute('data-filter') === filterId
  );
  if (!selectedButton) return;

  filterBtns.forEach((button) => {
    button.classList.remove('bg-on-surface-variant', 'text-white', 'border-transparent');
    button.classList.add('bg-surface-container-highest', 'text-on-surface', 'border-outline/20');
    button.setAttribute('aria-pressed', 'false');
  });
  selectedButton.classList.add('bg-on-surface-variant', 'text-white', 'border-transparent');
  selectedButton.classList.remove('bg-surface-container-highest', 'text-on-surface', 'border-outline/20');
  selectedButton.setAttribute('aria-pressed', 'true');
  selectedFilter = filterId;
  if (cameraFilterSelect) cameraFilterSelect.value = filterId;
  updateCameraFilterPreviews(true);
  document.querySelectorAll(".camera-filter-swatch").forEach((swatch) => {
    const selected = swatch.dataset.cameraFilter === filterId;
    swatch.classList.toggle("is-selected", selected);
    swatch.setAttribute("aria-pressed", String(selected));
  });
  if (galleryImportStatus?.textContent) {
    galleryImportStatus.textContent = "";
    galleryImportStatus.classList.remove("is-error");
  }
  updateSetupSummary();
  scheduleSessionSave();
}

function updateSetupSummary() {
  const selectedGrid = document.querySelector('.grid-btn[aria-pressed="true"]');
  const selectedLayout = document.querySelector('.layout-btn[aria-pressed="true"]');
  const selectedFilterButton = document.querySelector('.filter-btn[aria-pressed="true"]');
  const selectedCountdown = document.querySelector('.countdown-btn[aria-pressed="true"]');
  const summaryValues = {
    setupGridValue: `${selectedGrid?.dataset.grid || 3} × ${selectedGrid?.dataset.grid || 3}`,
    setupLayoutValue: `${selectedLayout?.dataset.layout || 3} PHOTOS`,
    setupFilterValue: selectedFilterButton?.textContent.trim().toUpperCase() || 'ORIGINAL',
    setupCountdownValue: `${selectedCountdown?.dataset.countdown || 3} SEC`,
    setupRatioValue: tapCaptureRatio,
  };

  Object.entries(summaryValues).forEach(([id, value]) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  });

  // Ringkasan pilihan di kepala tiap bagian lipat
  const head = (key, text) => {
    const element = document.querySelector(`[data-head="${key}"]`);
    if (element) element.textContent = text;
  };
  head('1', `${summaryValues.setupGridValue} · ${selectedLayout?.dataset.layout || 3} photos`);
  head('2', selectedFilterButton?.textContent.trim() || 'Original');
  head('3', `${selectedCountdown?.dataset.countdown || 3} sec${IS_MOBILE ? ` · ${tapCaptureRatio}` : ''}`);
}

filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => setSelectedFilter(btn.getAttribute('data-filter')));
});

if (cameraFilterSelect) {
  cameraFilterSelect.addEventListener('change', () => setSelectedFilter(cameraFilterSelect.value));
}

const countdownBtns = document.querySelectorAll('.countdown-btn');
function setCountdown(seconds) {
  if (![3, 5, 10].includes(seconds)) return;
  COUNTDOWN_SECONDS = seconds;
  countdownBtns.forEach((option) => {
    const selected = Number(option.dataset.countdown) === seconds;
    option.classList.toggle('is-selected', selected);
    option.setAttribute('aria-pressed', String(selected));
  });
  updateSetupSummary();
  scheduleSessionSave();
}

countdownBtns.forEach((button) => {
  button.addEventListener('click', () => {
    const seconds = Number(button.getAttribute('data-countdown'));
    setCountdown(seconds);
  });
});

const captureRatioBtns = document.querySelectorAll('.capture-ratio-btn');
function setTapCaptureRatio(ratio) {
  if (!Object.prototype.hasOwnProperty.call(TAP_CAPTURE_ASPECT_RATIOS, ratio)) return;
  const previousRatio = tapCaptureRatio;
  tapCaptureRatio = ratio;
  if (ratio !== previousRatio) {
    if (ratio === '9:16') setCameraFilterExpanded(false);
    else if (previousRatio === '9:16') setCameraFilterExpanded(true);
  }
  captureRatioBtns.forEach((option) => {
    const selected = option.dataset.captureRatio === ratio;
    option.setAttribute('aria-pressed', String(selected));
    option.classList.toggle('is-selected', selected);
  });
  updateSetupSummary();
  scheduleSessionSave();
}

captureRatioBtns.forEach((button) => {
  button.addEventListener('click', () => setTapCaptureRatio(button.dataset.captureRatio));
});

document.getElementById("cameraSettingsBtn")?.addEventListener("click", () => {
  if (!IS_MOBILE || appState !== "tracking" || galleryPuzzleMode) return;
  cameraSettingsPanel.hidden = false;
  cameraSettingsBtn.setAttribute("aria-expanded", "true");
  document.getElementById("cameraSettingsCloseBtn")?.focus();
});

function closeCameraSettings() {
  if (!cameraSettingsPanel) return;
  cameraSettingsPanel.hidden = true;
  cameraSettingsBtn?.setAttribute("aria-expanded", "false");
}

document.getElementById("cameraSettingsCloseBtn")?.addEventListener("click", closeCameraSettings);
cameraFlashBtn?.addEventListener("click", cycleFlashMode);
document.querySelectorAll("[data-camera-resolution]").forEach((button) => {
  button.addEventListener("click", () => setCameraResolution(button.dataset.cameraResolution));
});

const cameraExposureSlider = document.getElementById("cameraExposureSlider");
if (cameraExposureSlider) {
  cameraExposureSlider.addEventListener("input", () => {
    const value = document.getElementById("cameraExposureValue");
    if (value) {
      value.value = cameraExposureSlider.value;
      value.textContent = cameraExposureSlider.value;
    }
  });
  cameraExposureSlider.addEventListener("change", async () => {
    const track = getActiveVideoTrack();
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ exposureCompensation: Number(cameraExposureSlider.value) }],
      });
      setCameraSettingsMessage("");
    } catch (error) {
      setCameraSettingsMessage(`Could not adjust exposure: ${error.message}`, true);
      syncCameraCapabilities();
    }
  });
}

document.querySelectorAll(".camera-guide-btn").forEach((button) => {
  button.addEventListener("click", () => {
    cameraGuideMode = button.dataset.cameraGuide;
    document.querySelectorAll(".camera-guide-btn").forEach((option) => {
      const selected = option === button;
      option.classList.toggle("is-selected", selected);
      option.setAttribute("aria-pressed", String(selected));
    });
    cameraCompositionGuide.dataset.guide = cameraGuideMode;
    cameraCompositionGuide.hidden = cameraGuideMode === "off" || appState !== "tracking";
  });
});

cameraLastPhotoBtn?.addEventListener("click", () => openLastPhotoPreview());
document.getElementById("lastPhotoCloseBtn")?.addEventListener("click", closeLastPhotoPreview);
document.getElementById("lastPhotoPreview")?.addEventListener("click", (event) => {
  if (event.target.id === "lastPhotoPreview") closeLastPhotoPreview();
});
document.getElementById("lastPhotoReuseBtn")?.addEventListener("click", replayLastPhoto);
document.getElementById("lastPhotoDeleteBtn")?.addEventListener("click", deleteLastPhoto);
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeCameraSettings();
  closeLastPhotoPreview();
});

const galleryImportBtn = document.getElementById('galleryImportBtn');
const galleryFileInput = document.getElementById('galleryFileInput');
const galleryImportHint = document.getElementById('galleryImportHint');
const galleryImportStatus = document.getElementById('galleryImportStatus');

function updateGalleryImportHint() {
  if (!galleryImportHint) return;
  const remaining = Math.max(0, STRIP_MAX_PHOTOS - galleryEntries.length);
  galleryImportHint.textContent = remaining
    ? `Choose up to ${remaining} photo${remaining === 1 ? '' : 's'}, then solve each or add them directly.`
    : 'All photo slots are filled. Continue to your scrapbook.';
}

function loadCanvasFromFile(file) {
  return new Promise((resolve, reject) => {
    const imageUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const photoCanvas = document.createElement('canvas');
        photoCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        photoCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const photoContext = photoCanvas.getContext('2d');
        if (!photoContext) throw new Error('Could not prepare this image.');
        photoContext.imageSmoothingQuality = 'high';
        photoContext.filter = getFilterString();
        photoContext.drawImage(image, 0, 0, photoCanvas.width, photoCanvas.height);
        photoContext.filter = 'none';
        filterOverlay(photoContext, 0, 0, photoCanvas.width, photoCanvas.height, true);
        resolve(photoCanvas);
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      reject(new Error(`Could not read "${file.name}". Please choose another image.`));
    };
    image.src = imageUrl;
  });
}

async function importGalleryPhotos(playPuzzle) {
  const files = pendingGalleryFiles;
  pendingGalleryFiles = [];
  const choiceScreen = document.getElementById('galleryChoiceScreen');
  choiceScreen.classList.remove('is-open');
  const remaining = STRIP_MAX_PHOTOS - galleryEntries.length;
  if (remaining <= 0) {
    galleryImportStatus.textContent = 'All photo slots are already filled.';
    galleryImportStatus.classList.add('is-error');
    galleryFileInput.value = '';
    return;
  }

  const selectedFiles = files.slice(0, remaining);
  let added = 0;
  let importError = '';
  const importedCanvases = [];
  for (const file of selectedFiles) {
    if (!file.type.startsWith('image/')) {
      importError = `"${file.name}" is not an image file.`;
      break;
    }
    try {
      importedCanvases.push(await loadCanvasFromFile(file));
    } catch (error) {
      importError = error.message || 'Could not load the selected image.';
      break;
    }
  }

  galleryFileInput.value = '';
  if (importError) {
    galleryImportStatus.classList.add('is-error');
    galleryImportStatus.textContent = importError;
    return;
  }

  galleryImportStatus.textContent = '';
  galleryImportStatus.classList.remove('is-error');
  if (playPuzzle) {
    startGalleryPuzzleSession(importedCanvases);
    return;
  }

  importedCanvases.forEach((photo) => {
    addToGallery(photo);
    added += 1;
  });
  updateGalleryImportHint();

  if (added > 0 && !isStripFull()) {
    const shotsLeft = STRIP_MAX_PHOTOS - galleryEntries.length;
    galleryImportStatus.textContent = `${added} photo${added === 1 ? '' : 's'} added. Capture ${shotsLeft} more with your camera.`;
    openTutorial('start');
  }
}

function setGalleryPuzzleCanvasSize() {
  const stageRect = document.getElementById('stage').getBoundingClientRect();
  const scale = Math.min(1, 1280 / Math.max(stageRect.width, stageRect.height));
  canvas.width = Math.max(1, Math.round(stageRect.width * scale));
  canvas.height = Math.max(1, Math.round(stageRect.height * scale));
}

function startNextGalleryPuzzle() {
  const photo = galleryPuzzleQueue.shift();
  if (!photo) {
    finishGalleryPuzzleSession();
    return;
  }

  setGalleryPuzzleCanvasSize();
  const aspect = photo.width / photo.height;
  let boardWidth = canvas.width * 0.84;
  let boardHeight = boardWidth / aspect;
  const maxBoardHeight = canvas.height * 0.66;
  if (boardHeight > maxBoardHeight) {
    boardHeight = maxBoardHeight;
    boardWidth = boardHeight * aspect;
  }

  const box = {
    x: Math.round((canvas.width - boardWidth) / 2),
    y: Math.round((canvas.height - boardHeight) / 2),
    width: Math.max(GRID, Math.round(boardWidth)),
    height: Math.max(GRID, Math.round(boardHeight)),
  };
  const puzzleCanvas = document.createElement('canvas');
  puzzleCanvas.width = box.width;
  puzzleCanvas.height = box.height;
  const puzzleContext = puzzleCanvas.getContext('2d');
  puzzleContext.imageSmoothingQuality = 'high';
  puzzleContext.drawImage(photo, 0, 0, box.width, box.height);
  preparePuzzleFromCanvas(puzzleCanvas, box);

  statusText.textContent = galleryPuzzleStatusMessage();
  if (galleryPuzzleActionBtn) galleryPuzzleActionBtn.classList.remove('is-visible');
}

function startGalleryPuzzleSession(photos) {
  if (!photos.length) return;
  galleryPuzzleQueue = photos.slice();
  galleryPuzzleTotal = photos.length;
  galleryPuzzleCompleted = 0;
  galleryPuzzleMode = true;
  document.getElementById('app').classList.add('gallery-puzzle-mode');

  if (window.navigateToScreen) {
    window.navigateToScreen('app');
  } else {
    document.getElementById('welcomeScreen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
  }

  loadingOverlay.style.display = 'none';
  errorBanner.style.display = 'none';
  const progressOverlay = document.getElementById('progressOverlay');
  if (progressOverlay) progressOverlay.style.display = 'flex';
  setupMobileUI();
  startNextGalleryPuzzle();

  if (!loopRunning) {
    loopRunning = true;
    requestAnimationFrame(renderLoop);
  }
  boot({ galleryPuzzle: true });
}

function finishGalleryPuzzleSession() {
  const added = galleryPuzzleCompleted;
  galleryPuzzleMode = false;
  galleryPuzzleQueue = [];
  document.getElementById('app').classList.remove('gallery-puzzle-mode');
  if (galleryPuzzleActionBtn) galleryPuzzleActionBtn.classList.remove('is-visible');
  resetPuzzleOnly();
  if (window.navigateToScreen) {
    window.navigateToScreen('welcomeScreen');
  } else {
    document.getElementById('app').style.display = 'none';
    document.getElementById('welcomeScreen').style.display = 'flex';
    window.onScreenChange?.('welcomeScreen');
  }

  const remaining = Math.max(0, STRIP_MAX_PHOTOS - galleryEntries.length);
  galleryImportStatus.textContent = isStripFull()
    ? `${added} gallery photo${added === 1 ? '' : 's'} solved. Your strip is ready!`
    : `${added} gallery photo${added === 1 ? '' : 's'} solved. Capture ${remaining} more with your camera.`;
  updateGalleryImportHint();
}

if (galleryImportBtn && galleryFileInput) {
  galleryImportBtn.addEventListener('click', () => galleryFileInput.click());
  galleryFileInput.addEventListener('change', async () => {
    const files = Array.from(galleryFileInput.files || []);
    const remaining = STRIP_MAX_PHOTOS - galleryEntries.length;
    if (!files.length || remaining <= 0) return;

    const chosen = files.slice(0, remaining);
    const cropped = window.cropGalleryFiles ? await window.cropGalleryFiles(chosen) : chosen;
    if (!cropped) {
      galleryFileInput.value = '';
      return;
    }
    pendingGalleryFiles = cropped;
    const count = Math.min(files.length, remaining);
    document.getElementById('galleryChoiceCount').textContent =
      files.length > remaining
        ? `${files.length} selected; the first ${count} will be used for this strip.`
        : `${count} photo${count === 1 ? '' : 's'} selected.`;
    document.getElementById('galleryChoiceScreen').classList.add('is-open');
    document.getElementById('galleryPlayPuzzleBtn').focus();
  });
}

document.getElementById('galleryPlayPuzzleBtn').addEventListener('click', async () => {
  await importGalleryPhotos(true);
});

document.getElementById('galleryUseDirectBtn').addEventListener('click', async () => {
  await importGalleryPhotos(false);
});

function closeGalleryChoice() {
  pendingGalleryFiles = [];
  galleryFileInput.value = '';
  document.getElementById('galleryChoiceScreen').classList.remove('is-open');
}

document.getElementById('galleryChoiceCancelBtn').addEventListener('click', closeGalleryChoice);
document.getElementById('galleryChoiceScreen').addEventListener('click', (event) => {
  if (event.target.id === 'galleryChoiceScreen') closeGalleryChoice();
});
document.getElementById('galleryChoiceScreen').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeGalleryChoice();
});

updateGalleryImportHint();

const gridBtns = document.querySelectorAll('.grid-btn');
gridBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    gridBtns.forEach(b => {
      b.classList.remove('border-primary', 'shadow-lg');
      b.classList.add('border-outline-variant/20', 'shadow-sm');
      b.setAttribute('aria-pressed', 'false');
      b.querySelector('.active-indicator').classList.add('opacity-0');
      b.querySelector('.active-indicator').classList.remove('opacity-100');
    });
    btn.classList.add('border-primary', 'shadow-lg');
    btn.classList.remove('border-outline-variant/20', 'shadow-sm');
    btn.setAttribute('aria-pressed', 'true');
    btn.querySelector('.active-indicator').classList.remove('opacity-0');
    btn.querySelector('.active-indicator').classList.add('opacity-100');
    GRID = parseInt(btn.getAttribute('data-grid'));
    SHATTER_COLS = GRID * 2;
    SHATTER_ROWS = GRID * 2;
    updateSetupSummary();
    scheduleSessionSave();
  });
});

const layoutBtns = document.querySelectorAll('.layout-btn');
layoutBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const nextLayout = btn.getAttribute('data-layout');
    if (nextLayout !== currentLayout && galleryEntries.length > 0) {
      const confirmed = window.confirm(
        'Changing the photo layout will remove the photos already selected for this strip. Continue?'
      );
      if (!confirmed) return;
      resetEverything();
    }

    layoutBtns.forEach(b => {
      b.classList.remove('border-primary', 'shadow-lg');
      b.classList.add('border-outline-variant/20', 'shadow-sm');
      b.setAttribute('aria-pressed', 'false');
      b.querySelector('.active-indicator').classList.add('opacity-0');
      b.querySelector('.active-indicator').classList.remove('opacity-100');
    });
    btn.classList.add('border-primary', 'shadow-lg');
    btn.classList.remove('border-outline-variant/20', 'shadow-sm');
    btn.setAttribute('aria-pressed', 'true');
    btn.querySelector('.active-indicator').classList.remove('opacity-0');
    btn.querySelector('.active-indicator').classList.add('opacity-100');
    currentLayout = nextLayout;
    STRIP_MAX_PHOTOS = parseInt(currentLayout);
    updateSetupSummary();
    scheduleSessionSave();
    galleryCount.textContent = `0 / ${STRIP_MAX_PHOTOS}`;
    updateGalleryImportHint();
  });
});

// ================= PANDUAN GESTUR TANGAN (popup saat START) =================
// Popup ini selalu muncul sebelum kamera menyala dan hanya membahas gestur tangan.
// Cara bermain lengkap (komputer & HP) ada di panduan "Rules" / ikon "?" (lihat openRules).
const GUIDE_LANGUAGE_STORAGE_KEY = 'memorielle-guide-language';
const GUIDE_TEXT = {
  en: {
    languageLabel: 'Guide language',
    tutorial: {
      title: 'Hand Gesture Guide',
      subtitle: 'Three simple gestures before you begin.',
      startButton: 'Got it, Start Camera!',
      infoButton: 'Got it',
      mobileNote: 'On mobile, gestures are optional. You can also use the buttons and touchscreen. Tap the ? icon for full instructions.',
      steps: [
        {
          title: '1. Capture the Moment',
          text: 'Make a frame with both index fingers, then pinch with both hands and hold briefly. Your photo is taken after the countdown.',
        },
        {
          title: '2. Assemble the Puzzle',
          text: 'Pinch a puzzle piece, move it into place, then release your pinch to drop it.',
        },
        {
          title: '3. Save Your Keepsake',
          text: 'Make a fist and hold briefly to save your finished photo to the gallery.',
        },
      ],
    },
    rules: {
      navLabel: 'Rules',
      openTitle: 'How to play',
      title: 'How to Play',
      subtitle: 'From taking photos to saving your keepsake.',
      closeTitle: 'Close guide',
      ok: 'Got it',
      gestureLink: 'Open the hand-gesture guide',
      desktopLabel: 'Desktop:',
      mobileLabel: 'Mobile:',
      tipsTitle: 'Tips:',
      tips: 'Use good lighting. On desktop, keep both hands clearly visible to the camera. On mobile, prop up your device so your hands are free.',
      setupTitle: 'Choose your setup',
      setupBody: 'Choose a photo layout (2, 3, or 4 photos), puzzle size (3 × 3 or 4 × 4), and a countdown duration. You can choose a filter before or during the camera session. Gallery photos can be solved as puzzles or added directly.',
      captureTitle: 'Capture a photo',
      captureDesktop: 'Frame your shot with both index fingers, then pinch with both hands and hold briefly.',
      captureMobile: 'Tap Ambil Foto (Take Photo), then pose during the {seconds}-second countdown.',
      solveTitle: 'Solve the puzzle',
      solveIntro: 'Your photo is shuffled into pieces. Correctly placed pieces lock into place with a green outline.',
      solveDesktop: 'Pinch and drag a piece into place, or drag it with your mouse.',
      solveMobile: 'Drag the pieces with your finger.',
      saveTitle: 'Save or retake',
      saveIntro: 'After solving the puzzle:',
      saveDesktop: 'Make a fist and hold to save.',
      saveMobile: 'Tap Simpan (Save).',
      retakeIntro: 'To take another photo:',
      retakeDesktop: 'Make a fist before the puzzle is solved.',
      retakeMobile: 'Tap Ulang (Retake).',
      repeatTitle: 'Fill the photo strip',
      repeatBody: (count) => `Repeat steps 2–4 until all ${count} photo slots are filled. On mobile, tap the photo counter at the top to view earlier photos.`,
      decorateTitle: 'Decorate and save',
      decorateBody: 'In the editor, use Frame for colors and details, Stickers to add and arrange decorations, and Caption to write a note. Remove stickers with Delete sticker, then select Save Photo to download.',
    },
  },
  id: {
    languageLabel: 'Bahasa panduan',
    tutorial: {
      title: 'Panduan Gestur Tangan',
      subtitle: 'Pahami tiga gestur sederhana ini sebelum mulai.',
      startButton: 'Mengerti, Mulai Kamera!',
      infoButton: 'Mengerti',
      mobileNote: 'Di HP, gestur bersifat opsional. Kamu juga bisa memakai tombol dan layar sentuh. Ketuk ikon ? untuk panduan lengkap.',
      steps: [
        {
          title: '1. Ambil Momen',
          text: 'Buat bingkai dengan kedua telunjuk, lalu cubit dengan kedua tangan dan tahan sebentar. Foto diambil setelah hitung mundur.',
        },
        {
          title: '2. Susun Puzzle',
          text: 'Cubit kepingan puzzle, geser ke posisi yang benar, lalu lepaskan cubitan untuk menaruhnya.',
        },
        {
          title: '3. Simpan Kenangan',
          text: 'Kepalkan tangan dan tahan sebentar untuk menyimpan hasil foto ke galeri.',
        },
      ],
    },
    rules: {
      navLabel: 'Panduan',
      openTitle: 'Cara bermain',
      title: 'Cara Bermain',
      subtitle: 'Dari mengambil foto hingga menyimpan kenangan.',
      closeTitle: 'Tutup panduan',
      ok: 'Mengerti',
      gestureLink: 'Buka panduan gestur tangan',
      desktopLabel: 'Komputer:',
      mobileLabel: 'HP:',
      tipsTitle: 'Tips:',
      tips: 'Gunakan pencahayaan yang cukup. Di komputer, pastikan kedua tangan terlihat jelas oleh kamera. Di HP, sandarkan perangkat agar tanganmu bebas.',
      setupTitle: 'Atur sesi',
      setupBody: 'Pilih layout foto (2, 3, atau 4 foto), ukuran puzzle (3 × 3 atau 4 × 4), dan durasi hitung mundur. Filter bisa dipilih sebelum atau saat kamera aktif. Foto dari galeri bisa disusun sebagai puzzle atau langsung dimasukkan.',
      captureTitle: 'Ambil foto',
      captureDesktop: 'Buat bingkai dengan kedua telunjuk, lalu cubit dengan kedua tangan dan tahan sebentar.',
      captureMobile: 'Ketuk Ambil Foto, lalu bergaya selama hitung mundur {seconds} detik.',
      solveTitle: 'Susun puzzle',
      solveIntro: 'Foto diacak menjadi beberapa kepingan. Kepingan yang berada di posisi benar akan terkunci dengan bingkai hijau.',
      solveDesktop: 'Cubit dan geser kepingan, atau seret menggunakan mouse.',
      solveMobile: 'Geser kepingan dengan jari.',
      saveTitle: 'Simpan atau ulangi',
      saveIntro: 'Setelah puzzle selesai:',
      saveDesktop: 'Kepalkan tangan dan tahan untuk menyimpan.',
      saveMobile: 'Ketuk Simpan.',
      retakeIntro: 'Untuk mengambil foto ulang:',
      retakeDesktop: 'Kepalkan tangan sebelum puzzle selesai.',
      retakeMobile: 'Ketuk Ulang.',
      repeatTitle: 'Penuhi strip foto',
      repeatBody: (count) => `Ulangi langkah 2–4 sampai semua ${count} slot foto terisi. Di HP, ketuk penghitung foto di bagian atas untuk melihat foto sebelumnya.`,
      decorateTitle: 'Hias dan simpan',
      decorateBody: 'Di editor, gunakan Frame untuk warna dan detail, Stickers untuk menambah dan mengatur hiasan, serta Caption untuk menulis catatan. Hapus stiker dengan tombol Delete sticker, lalu tekan Save Photo untuk mengunduh.',
    },
  },
};

let guideLanguage = localStorage.getItem(GUIDE_LANGUAGE_STORAGE_KEY) === 'id' ? 'id' : 'en';

function updateGuideLanguageButtons(root = document) {
  const copy = GUIDE_TEXT[guideLanguage];
  root.querySelectorAll('.guide-language-toggle').forEach((toggle) => {
    toggle.setAttribute('aria-label', copy.languageLabel);
  });
  root.querySelectorAll('[data-guide-language]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.guideLanguage === guideLanguage));
  });
}

function setGuideLanguage(language) {
  if (language !== 'en' && language !== 'id') {
    console.error(`Unsupported guide language: ${language}`);
    return;
  }

  guideLanguage = language;
  localStorage.setItem(GUIDE_LANGUAGE_STORAGE_KEY, guideLanguage);
  updateGuideLanguageButtons();
  updateTutorialText();

  const copy = GUIDE_TEXT[guideLanguage];
  const navLabel = document.getElementById('rulesNavLabel');
  if (navLabel) navLabel.textContent = copy.rules.navLabel;
  const navButton = document.getElementById('rulesNavButton');
  if (navButton) navButton.setAttribute('aria-label', copy.rules.navLabel);
  document.querySelectorAll('[data-guide-help]').forEach((button) => {
    button.title = copy.rules.openTitle;
  });

  if (rulesScreenEl && rulesScreenEl.style.display === 'flex') {
    renderRulesContent();
  }
}

function updateTutorialText() {
  const root = document.getElementById('tutorialScreen');
  if (!root) return;

  const copy = GUIDE_TEXT[guideLanguage].tutorial;
  root.querySelector('#tutorialTitle').textContent = copy.title;
  root.querySelector('#tutorialSubtitle').textContent = copy.subtitle;
  root.querySelectorAll('.gap-6 > div').forEach((row, i) => {
    const step = copy.steps[i];
    if (!step) return;
    const heading = row.querySelector('h3');
    const text = row.querySelector('p');
    if (heading) heading.textContent = step.title;
    if (text) text.textContent = step.text;
  });

  if (IS_MOBILE) {
    const stepsBox = root.querySelector('.gap-6');
    let note = document.getElementById('tutorialMobileNote');
    if (!note && stepsBox) {
      note = document.createElement('p');
      note.id = 'tutorialMobileNote';
      note.style.cssText =
        "margin-top:20px;font:600 12px 'Nunito Sans',sans-serif;color:#504444;opacity:.85;";
      stepsBox.insertAdjacentElement('afterend', note);
    }
    if (note) note.textContent = copy.mobileNote;
  } else {
    document.getElementById('tutorialMobileNote')?.remove();
  }

  updateGuideLanguageButtons(root);
  if (tutorialGotItBtn) {
    tutorialGotItBtn.textContent = tutorialMode === 'start' ? copy.startButton : copy.infoButton;
  }
}

function startCameraFlow() {
  document.getElementById('tutorialScreen').style.display = 'none';

  if (window.navigateToScreen) {
    window.navigateToScreen('app');
  } else {
    document.getElementById('welcomeScreen').style.display = 'none';
    document.getElementById('app').style.display = 'flex';
  }

  appState = 'tracking';
  boot();
}

// ---- Popup gestur selalu tampil saat START; Rules / ikon "?" membuka panduan bermain lengkap ----
let tutorialMode = 'start'; // 'start' = lanjut menyalakan kamera, 'info' = hanya membaca
const tutorialGotItBtn = document.getElementById('tutorialGotItBtn');
const tutorialScreenEl = document.getElementById('tutorialScreen');
let rulesScreenEl = null;

document.querySelectorAll('#tutorialLanguageToggle [data-guide-language]').forEach((button) => {
  button.addEventListener('click', () => setGuideLanguage(button.dataset.guideLanguage));
});
setGuideLanguage(guideLanguage);

function isTutorialOpen() {
  const isOpen = (el) => !!el && el.style.display === 'flex';
  return isOpen(tutorialScreenEl) || isOpen(rulesScreenEl);
}

function openTutorial(mode) {
  tutorialMode = mode;
  updateTutorialText();
  tutorialScreenEl.style.display = 'flex';
}

document.getElementById('startBtn').addEventListener('click', () => {
  openTutorial('start'); // selalu tampil sebelum kamera menyala
});

if (tutorialGotItBtn) {
  tutorialGotItBtn.addEventListener('click', () => {
    if (tutorialMode === 'start') {
      startCameraFlow();
    } else {
      tutorialScreenEl.style.display = 'none';
    }
  });
}

const cameraBackBtn = document.getElementById('cameraBackBtn');
if (cameraBackBtn) {
  cameraBackBtn.addEventListener('click', () => {
    if (galleryPuzzleMode) {
      const confirmed = window.confirm(
        'Leave the gallery puzzle? The current photo and any remaining selected photos will not be added.'
      );
      if (!confirmed) return;
      galleryPuzzleMode = false;
      galleryPuzzleQueue = [];
      document.getElementById('app').classList.remove('gallery-puzzle-mode');
      resetPuzzleOnly();
      galleryImportStatus.textContent =
        'Gallery puzzle closed. Photos already solved remain in your strip.';
      updateGalleryImportHint();
    }

    if (cameraFlashMode === "on") {
      stopCameraStream();
      cameraFlashMode = "off";
      updateFlashButton();
    }
    closeCameraSettings();
    closeLastPhotoPreview();

    if (window.navigateToScreen) {
      window.navigateToScreen('welcomeScreen', false);
      history.replaceState({ screen: 'welcomeScreen' }, '', window.location.pathname);
    } else {
      document.getElementById('app').style.display = 'none';
      document.getElementById('welcomeScreen').style.display = 'flex';
      window.onScreenChange?.('welcomeScreen');
    }
  });
}

if (cameraFlipBtn) {
  cameraFlipBtn.style.display = 'none';
  cameraFlipBtn.addEventListener('click', switchCamera);
}

// Mode baca saja: mengetuk latar gelap juga menutup popup gestur
if (tutorialScreenEl) {
  tutorialScreenEl.addEventListener('click', (e) => {
    if (e.target === tutorialScreenEl && tutorialMode === 'info') {
      tutorialScreenEl.style.display = 'none';
    }
  });
}

// ---- Panduan Bermain (Rules): cara bermain lengkap untuk komputer dan HP ----
function closeRules() {
  if (rulesScreenEl) rulesScreenEl.style.display = 'none';
}

function buildRulesScreen() {
  if (rulesScreenEl) return rulesScreenEl;

  const el = document.createElement('div');
  el.id = 'rulesScreen';
  el.style.cssText =
    'position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;' +
    'background:rgba(0,0,0,.8);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:16px;';
  el.innerHTML = `
    <div id="rulesCard" style="position:relative;width:100%;max-width:520px;max-height:88vh;overflow-y:auto;
      background:rgba(251,249,245,.97);border:1px solid rgba(130,116,115,.25);border-radius:24px;
      padding:28px 24px 22px;box-shadow:0 20px 50px rgba(0,0,0,.35);">
      <button id="rulesCloseX" type="button" title="Close guide"
        style="position:absolute;top:12px;right:12px;width:32px;height:32px;border-radius:9999px;border:none;
        background:#efeeea;cursor:pointer;display:flex;align-items:center;justify-content:center;">
        <span class="material-symbols-outlined" style="font-size:20px;color:#504444;">close</span>
      </button>
      <h2 id="rulesTitle" style="margin:0 0 4px;font:700 24px 'Courier Prime',monospace;color:#754738;text-align:center;"></h2>
      <p id="rulesSubtitle" style="margin:0 0 16px;font:400 13px 'Nunito Sans',sans-serif;color:#504444;text-align:center;"></p>
      <div id="rulesLanguageToggle" class="guide-language-toggle" role="group" aria-label="Guide language">
        <button class="guide-language-button" type="button" data-guide-language="en" aria-pressed="true">English</button>
        <button class="guide-language-button" type="button" data-guide-language="id" aria-pressed="false">Bahasa Indonesia</button>
      </div>
      <div id="rulesBody"></div>
      <button id="rulesOkBtn" type="button"
        style="width:100%;padding:12px 0;border:none;border-radius:9999px;background:#754738;color:#fff8e9;
        font:700 15px 'Courier Prime',monospace;cursor:pointer;touch-action:manipulation;"></button>
      <button id="rulesGestureBtn" type="button"
        style="display:block;margin:12px auto 0;padding:6px 10px;border:none;background:none;color:#7b5455;
        font:600 12px 'Nunito Sans',sans-serif;text-decoration:underline;cursor:pointer;"></button>
    </div>`;
  document.body.appendChild(el);

  el.addEventListener('click', (e) => {
    if (e.target === el) closeRules();
  });
  el.querySelector('#rulesCloseX').addEventListener('click', closeRules);
  el.querySelector('#rulesOkBtn').addEventListener('click', closeRules);
  el.querySelector('#rulesGestureBtn').addEventListener('click', () => {
    closeRules();
    openTutorial('info');
  });
  el.querySelectorAll('[data-guide-language]').forEach((button) => {
    button.addEventListener('click', () => setGuideLanguage(button.dataset.guideLanguage));
  });

  rulesScreenEl = el;
  return el;
}

function renderRulesContent() {
  const el = rulesScreenEl;
  if (!el) return;

  const copy = GUIDE_TEXT[guideLanguage].rules;
  const n = STRIP_MAX_PHOTOS;
  const captureMobile = copy.captureMobile.replace('{seconds}', String(COUNTDOWN_SECONDS));
  const lbl = (text) => `<b style="color:#81513a;">${text}</b>`;
  const pair = (desktop, mobile) =>
    IS_MOBILE
      ? `${lbl(copy.mobileLabel)} ${mobile}<br>${lbl(copy.desktopLabel)} ${desktop}`
      : `${lbl(copy.desktopLabel)} ${desktop}<br>${lbl(copy.mobileLabel)} ${mobile}`;
  const step = (num, title, body) => `
    <div style="display:flex;gap:14px;margin-bottom:18px;">
      <div style="flex:0 0 28px;height:28px;border-radius:9999px;background:#7b5455;color:#fff;
        font:700 14px 'Courier Prime',monospace;display:flex;align-items:center;justify-content:center;">${num}</div>
      <div style="flex:1;min-width:0;">
        <div style="font:700 15px 'Nunito Sans',sans-serif;color:#1b1c1a;margin-bottom:4px;">${title}</div>
        <div style="font:400 13px/1.6 'Nunito Sans',sans-serif;color:#504444;">${body}</div>
      </div>
    </div>`;

  const tips =
    `<div style="margin:4px 0 20px;padding:12px 14px;border-radius:12px;background:#efeeea;
      font:400 12px/1.5 'Nunito Sans',sans-serif;color:#504444;">
      <b>${copy.tipsTitle}</b> ${copy.tips}</div>`;

  el.querySelector('#rulesTitle').textContent = copy.title;
  el.querySelector('#rulesSubtitle').textContent = copy.subtitle;
  el.querySelector('#rulesCloseX').title = copy.closeTitle;
  el.querySelector('#rulesOkBtn').textContent = copy.ok;
  el.querySelector('#rulesGestureBtn').textContent = copy.gestureLink;
  el.querySelector('#rulesBody').innerHTML =
    [
      step(1, copy.setupTitle, copy.setupBody),
      step(2, copy.captureTitle, pair(copy.captureDesktop, captureMobile)),
      step(3, copy.solveTitle,
        `${copy.solveIntro}<br>${pair(copy.solveDesktop, copy.solveMobile)}`),
      step(4, copy.saveTitle,
        `${copy.saveIntro}<br>${pair(copy.saveDesktop, copy.saveMobile)}` +
        `<br>${copy.retakeIntro}<br>${pair(copy.retakeDesktop, copy.retakeMobile)}`),
      step(5, copy.repeatTitle, copy.repeatBody(n)),
      step(6, copy.decorateTitle, copy.decorateBody),
    ].join('') + tips;

  updateGuideLanguageButtons(el);
}

function openRules() {
  const el = buildRulesScreen();
  renderRulesContent();
  el.style.display = 'flex';
  const card = el.querySelector('#rulesCard');
  if (card) card.scrollTop = 0;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeRules();
  if (tutorialMode === 'info' && tutorialScreenEl) tutorialScreenEl.style.display = 'none';
});

// Tombol untuk membuka panduan bermain kapan saja
function setupHelpButtons() {
  // 1. Tombol "Rules" di header layar pemilihan (sebelumnya belum berfungsi)
  const rulesBtn = document.querySelector('#welcomeScreen nav button');
  if (rulesBtn) rulesBtn.addEventListener('click', openRules);

  // 2. Ikon "?" di header layar pemilihan, khusus HP (menu "Rules" disembunyikan di layar kecil)
  const headerRow = document.querySelector('#welcomeScreen header > div');
  if (headerRow) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = GUIDE_TEXT[guideLanguage].rules.openTitle;
    b.dataset.guideHelp = 'true';
    b.className =
      'md:hidden flex items-center justify-center w-10 h-10 rounded-full bg-surface-container-highest text-on-surface-variant';
    b.innerHTML = '<span class="material-symbols-outlined">help_outline</span>';
    b.addEventListener('click', openRules);
    headerRow.appendChild(b);
  }

  // 3. Ikon "?" di layar permainan, di samping tombol fullscreen
  const fsBtn = document.getElementById('fullscreenBtn');
  if (fsBtn) {
    const h = document.createElement('button');
    h.type = 'button';
    h.title = GUIDE_TEXT[guideLanguage].rules.openTitle;
    h.dataset.guideHelp = 'true';
    h.className =
      'pointer-events-auto bg-white/90 h-7 w-7 rounded-full shadow-sm flex items-center justify-center text-primary hover:bg-white transition-transform hover:scale-105 active:scale-95';
    h.innerHTML = '<span class="material-symbols-outlined text-[14px]">help_outline</span>';
    h.addEventListener('click', openRules);
    fsBtn.insertAdjacentElement('afterend', h);
  }
}
safeSetup(setupHelpButtons);

// ---- Landing page: "How it Works" disesuaikan dengan cara kerja aplikasi yang sebenarnya ----
// (teks bawaan di index.html membahas unggah foto dan ekspor PDF, yang tidak ada di aplikasi ini)
function updateHowItWorks() {
  const sec = document.getElementById('how-it-works');
  if (!sec) return;

  const title = sec.querySelector('h2');
  if (title && title.nextElementSibling) {
    title.nextElementSibling.textContent = 'Three simple steps from camera to keepsake.';
  }

  const steps = [
    {
      icon: 'photo_camera',
      title: 'Capture the Moment',
      text: 'Frame your shot with both hands in front of the camera and pinch to snap, or just tap the capture button on your phone. Hold still for the countdown.',
    },
    {
      icon: 'extension',
      title: 'Solve the Puzzle',
      text: 'Your photo breaks into shuffled pieces. Drag them back into place with a hand pinch, or simply slide them with your finger.',
    },
    {
      icon: 'auto_fix_high',
      title: 'Decorate & Save',
      text: 'Pick a frame color and style, add stickers in any color, write a little memory log, then download your finished photo strip.',
    },
  ];

  sec.querySelectorAll('.space-y-24 > div').forEach((row, i) => {
    const step = steps[i];
    if (!step) return;
    const h3 = row.querySelector('h3');
    const p = row.querySelector('p');
    const icon = row.querySelector('.material-symbols-outlined');
    if (h3) h3.textContent = step.title;
    if (p) p.textContent = step.text;
    if (icon) icon.textContent = step.icon;
  });
}
safeSetup(updateHowItWorks);

// ================= FILTER FOTO =================
// Filter CSS dasar (dipakai di tampilan langsung dan di foto akhir) ditambah efek lapisan:
// warna lembut (pastel, golden, faded), butiran film (noir), dan pendar (glow).
// Efek berat (butiran dan pendar) hanya dipasang pada foto akhir agar tampilan langsung tetap lancar di HP.
const CANVAS_FILTER_SUPPORTED =
  typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

function getFilterString(filterId = selectedFilter) {
  switch (filterId) {
    case 'bw': return 'grayscale(100%) contrast(120%)';
    case 'vintage': return 'sepia(50%) contrast(120%) saturate(80%)';
    case 'korean': return 'brightness(110%) contrast(90%) saturate(110%) sepia(10%)';
    case 'warm': // nama lama; sekarang sama dengan Golden Hour
    case 'golden': return 'sepia(25%) saturate(135%) hue-rotate(-12deg) brightness(104%) contrast(104%)';
    case 'cool': return 'saturate(110%) contrast(100%) hue-rotate(180deg) brightness(105%)';
    case 'pastel': return 'brightness(112%) contrast(88%) saturate(88%) hue-rotate(-6deg)';
    case 'faded': return 'contrast(86%) brightness(108%) saturate(82%) sepia(10%)';
    case 'noir': return 'grayscale(100%) contrast(145%) brightness(94%)';
    case 'glow': return 'brightness(106%) saturate(112%) contrast(96%)';
    default: return 'none';
  }
}

let grainTile = null;
function getGrainTile() {
  if (grainTile) return grainTile;
  const t = document.createElement('canvas');
  t.width = 200;
  t.height = 200;
  const tc = t.getContext('2d');
  const img = tc.createImageData(200, 200);
  const rng = seededRng(5150);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + Math.round((rng() - 0.5) * 120);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  tc.putImageData(img, 0, 0);
  grainTile = t;
  return t;
}

// Efek lapisan di area (x, y, w, h) setelah gambar kamera digambar dengan filter CSS-nya
function filterOverlay(c, x, y, w, h, final) {
  const f = selectedFilter;
  if (!['pastel', 'golden', 'warm', 'faded', 'noir', 'glow'].includes(f)) return;
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.filter = 'none';
  if (f === 'pastel') {
    c.globalCompositeOperation = 'soft-light';
    c.fillStyle = 'rgba(255,182,210,0.28)';
    c.fillRect(x, y, w, h);
  } else if (f === 'golden' || f === 'warm') {
    c.globalCompositeOperation = 'soft-light';
    c.fillStyle = 'rgba(255,170,60,0.3)';
    c.fillRect(x, y, w, h);
  } else if (f === 'faded') {
    // Hitam diangkat menjadi abu-abu hangat: tampilan matte seperti foto film yang pudar
    c.globalCompositeOperation = 'lighten';
    c.fillStyle = 'rgb(44,38,36)';
    c.fillRect(x, y, w, h);
  } else if (f === 'noir' && final) {
    c.globalCompositeOperation = 'overlay';
    c.globalAlpha = 0.45;
    c.fillStyle = c.createPattern(getGrainTile(), 'repeat');
    c.fillRect(x, y, w, h);
  } else if (f === 'glow' && final && CANVAS_FILTER_SUPPORTED) {
    // Pendar lembut: salinan buram yang dilayarkan (screen) di atas foto
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(w));
    tmp.height = Math.max(1, Math.round(h));
    const t = tmp.getContext('2d');
    t.filter = `blur(${Math.max(4, Math.round(Math.max(w, h) * 0.012))}px) brightness(118%)`;
    t.drawImage(c.canvas, x, y, w, h, 0, 0, tmp.width, tmp.height);
    c.globalCompositeOperation = 'screen';
    c.globalAlpha = 0.5;
    c.drawImage(tmp, x, y);
  }
  c.restore();
}

// Tanggal oranye ala kamera digital lama di pojok kanan bawah foto: '26 12 14
function drawDateStamp(ctx, x, y, w, h, when) {
  const d = when ? new Date(when) : new Date();
  const two = (n) => String(n).padStart(2, '0');
  const text = `'${String(d.getFullYear()).slice(-2)} ${two(d.getMonth() + 1)} ${two(d.getDate())}`;
  const size = Math.max(16, Math.round(Math.min(w, h) * 0.075));
  ctx.save();
  ctx.font = `700 ${size}px 'Courier Prime', 'Courier New', monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const px = x + w - size * 0.7;
  const py = y + h - size * 0.6;
  ctx.shadowColor = 'rgba(255,110,0,0.75)';
  ctx.shadowBlur = size * 0.35;
  ctx.fillStyle = '#ff9a2e';
  ctx.fillText(text, px, py);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#ffb457';
  ctx.fillText(text, px, py);
  ctx.restore();
}

// ================= EDIT PHOTO SCREEN LOGIC =================
let currentEditCanvas = null;
let currentBorderColor = '#ffffff';
let placedStickers = [];

// Tambahan warna bingkai pastel (HTML hanya punya 5 warna); ditambahkan sebelum tombol dikumpulkan
(function addExtraBorderColors() {
  const container = document.getElementById('borderOptions');
  if (!container) return;
  [
    ['#cfe8d5', 'Mint'],
    ['#d9ccf0', 'Lavender'],
    ['#fbe9a6', 'Butter'],
    ['#ffd2b8', 'Peach'],
    ['#e8a6c4', 'Bubblegum'],
  ].forEach(([color, name]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className =
      'border-btn w-10 h-10 rounded-full border-2 border-transparent shadow-sm hover:scale-110 transition-transform active:scale-95';
    b.style.backgroundColor = color;
    b.setAttribute('data-border', color);
    b.title = name;
    container.appendChild(b);
  });
})();

const borderBtns = document.querySelectorAll('.border-btn');
borderBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    borderBtns.forEach(b => b.classList.remove('border-primary'));
    borderBtns.forEach(b => b.classList.add('border-transparent'));

    if (btn.getAttribute('data-border') === '#ffffff') {
      btn.classList.add('border-primary');
      btn.classList.remove('border-transparent');
    } else {
      btn.classList.remove('border-transparent');
      btn.classList.add('border-primary');
    }

    currentBorderColor = btn.getAttribute('data-border');
    renderFrameStylePreviews();
    redrawEditCanvas();
  });
});

const stickerBtns = document.querySelectorAll('.sticker-btn');
stickerBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    if (!currentEditCanvas) return;
    const emoji = btn.textContent.trim();
    const { x, y } = stickerSpawnPoint();

    // Tiap stiker punya warna sendiri: warna pilihan di palet, atau warna asli tombolnya
    const iconEl = btn.querySelector('.material-symbols-outlined');
    const baseColor = iconEl ? getComputedStyle(iconEl).color : '#7b5455';
    placedStickers.push({ kind: 'icon', emoji, x, y, size: 80, rot: 0, baseColor, color: currentStickerColor || baseColor });
    setSelectedSticker(placedStickers.length - 1);
  });
});

// ================= WARNA STIKER =================
// Warna stiker tidak lagi mengikuti warna bingkai. Setiap stiker punya warna sendiri,
// bisa diganti lewat palet: ketuk stiker di foto untuk memilihnya, lalu pilih warna.
let selectedStickerIndex = -1;
let currentStickerColor = null; // null = pakai warna asli tombol stiker ("Auto")
const STICKER_COLORS = [
  '#7b5455', '#446279', '#5e604d', '#ff9800', '#e0533d',
  '#5fae6e', '#f4c2c2', '#f5c518', '#ffffff', '#1b1c1a',
];

function syncStickerColorUI() {
  const bar = document.getElementById('stickerColorBar');
  if (!bar) return;
  const s = placedStickers[selectedStickerIndex];
  let active;
  if (s) {
    active = s.color === s.baseColor ? 'auto' : String(s.color).toLowerCase();
  } else {
    active = currentStickerColor ? currentStickerColor.toLowerCase() : 'auto';
  }
  bar.querySelectorAll('[data-color]').forEach((el) => {
    el.classList.toggle('on', el.dataset.color === active);
  });
  const hint = document.getElementById('stickerColorHint');
  if (hint) {
    hint.textContent = s
      ? (s.kind === 'emoji' ? '(emoji keep their own colors)' : '(sticker selected)')
      : '(for the next sticker)';
  }
}

function setSelectedSticker(i) {
  selectedStickerIndex = i;
  syncStickerColorUI();
  syncStickerControls();
  if (i >= 0) showEditorTab('stickers', false);
  redrawEditCanvas();
}

// color = string warna, atau null untuk kembali ke warna asli stiker
function applyStickerColor(color) {
  currentStickerColor = color;
  const s = placedStickers[selectedStickerIndex];
  if (s && s.kind !== 'emoji') s.color = color || s.baseColor;
  syncStickerColorUI();
  redrawEditCanvas();
}

function setupStickerColorPicker() {
  const firstBtn = document.querySelector('.sticker-btn');
  const grid = firstBtn && firstBtn.parentElement;
  if (!grid || document.getElementById('stickerColorBar')) return;

  const bar = document.createElement('div');
  bar.id = 'stickerColorBar';
  bar.className = 'pc-block';

  const title = document.createElement('div');
  title.className = 'pc-title';
  title.innerHTML =
    '<span class="material-symbols-outlined">palette</span>Sticker Color <span id="stickerColorHint" class="pc-hint"></span>';
  bar.appendChild(title);

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;';
  bar.appendChild(row);

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = 'pc-pill';
  autoBtn.dataset.color = 'auto';
  autoBtn.title = 'Original sticker color';
  autoBtn.textContent = 'Auto';
  autoBtn.addEventListener('click', () => applyStickerColor(null));
  row.appendChild(autoBtn);

  STICKER_COLORS.forEach((color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-swatch';
    b.dataset.color = color;
    b.title = color;
    b.style.background = color;
    b.addEventListener('click', () => applyStickerColor(color));
    row.appendChild(b);
  });

  // Pemilih warna bebas
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = '#7b5455';
  custom.title = 'Other color';
  custom.className = 'pc-colorpick';
  custom.addEventListener('input', () => applyStickerColor(custom.value));
  row.appendChild(custom);

  grid.insertAdjacentElement('afterend', bar);
  syncStickerColorUI();
}
safeSetup(setupStickerColorPicker);

// ================= BINGKAI (FRAME) AESTHETIC =================
// Selain warna, bingkai punya gaya (polkadot, gingham, hati, bintang, bunga, ...) dan hiasan
// (jahitan, pita). Semuanya digambar dengan path kanvas, tanpa gambar eksternal.
let currentFrameStyle = 'solid';
// Hiasan bingkai yang aktif (bisa dipilih beberapa sekaligus). Klip, paku, pita, kancing, dan lainnya
// kini menjadi stiker di paket Craft/Scrapbook supaya bisa diletakkan di mana saja.
const frameDeco = {
  grain: true, dateStamp: false, washi: false, photoTape: false, corners: false, doubleLine: false, stitch: false, scallop: false,
};
let currentPhotoStyle = 'flat';
const PHOTO_STYLES = [
  { id: 'flat', label: 'Flat' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'tilted', label: 'Tilted' },
  { id: 'rounded', label: 'Rounded' },
];

function hexToRgb(hex) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return { r: 255, g: 255, b: 255 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

// t = 0 -> warna asli, t = 1 -> warna "other"
function mixHex(hex, other, t) {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  const m = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${m(a.r, b.r)},${m(a.g, b.g)},${m(a.b, b.b)})`;
}

function colorLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// Warna motif: lebih gelap di bingkai terang, lebih terang di bingkai gelap
function frameAccent(base) {
  return colorLuminance(base) > 0.75 ? mixHex(base, '#7b5455', 0.4) : mixHex(base, '#ffffff', 0.55);
}

function pathHeart(ctx, cx, cy, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.9);
  ctx.bezierCurveTo(cx - s * 1.4, cy + s * 0.1, cx - s * 1.0, cy - s * 1.0, cx, cy - s * 0.35);
  ctx.bezierCurveTo(cx + s * 1.0, cy - s * 1.0, cx + s * 1.4, cy + s * 0.1, cx, cy + s * 0.9);
  ctx.closePath();
}

function pathStar(ctx, cx, cy, r, points = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? r : r * inner;
    const ang = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawDaisy(ctx, cx, cy, r, petalColor, centerColor) {
  ctx.fillStyle = petalColor;
  for (let i = 0; i < 5; i++) {
    const ang = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * r * 0.6, cy + Math.sin(ang) * r * 0.6, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = centerColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

function pathRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Menjalankan fn(x, y) di titik-titik berselang-seling (susunan batu bata) yang menutupi kanvas
function eachStaggered(w, h, step, fn) {
  for (let row = 0, y = step / 2; y < h + step; row++, y += step) {
    const off = row % 2 ? step / 2 : 0;
    for (let x = off + step / 2; x < w + step; x += step) fn(x, y);
  }
}

// Pengacak berbenih agar motif acak (serat kraft, teks koran, coretan) selalu sama setiap digambar ulang
function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Menggambar motif bingkai di seluruh kanvas (foto digambar di atasnya, jadi motif tampak di tepi)
function drawFramePattern(ctx, w, h, base, style, scale = 1) {
  if (!style || style === 'solid') return;
  const s = scale;
  const accent = frameAccent(base);
  ctx.save();
  switch (style) {
    case 'dots': {
      ctx.fillStyle = accent;
      eachStaggered(w, h, 34 * s, (x, y) => {
        ctx.beginPath();
        ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }
    case 'gingham': {
      const cell = 26 * s;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.35;
      for (let y = 0, i = 0; y < h; y += cell, i++) {
        if (i % 2 === 0) ctx.fillRect(0, y, w, cell);
      }
      for (let x = 0, i = 0; x < w; x += cell, i++) {
        if (i % 2 === 0) ctx.fillRect(x, 0, cell, h);
      }
      break;
    }
    case 'stripes': {
      const band = 20 * s;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.45;
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-Math.PI / 4);
      const len = Math.hypot(w, h);
      for (let x = -len; x < len; x += band * 2) ctx.fillRect(x, -len, band, len * 2);
      break;
    }
    case 'hearts': {
      ctx.fillStyle = accent;
      eachStaggered(w, h, 46 * s, (x, y) => {
        pathHeart(ctx, x, y, 18 * s);
        ctx.fill();
      });
      break;
    }
    case 'stars': {
      const step = 54 * s;
      eachStaggered(w, h, step, (x, y) => {
        ctx.fillStyle = accent;
        pathStar(ctx, x, y, 12 * s);
        ctx.fill();
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(x + step / 2, y, 3 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });
      break;
    }
    case 'flowers': {
      eachStaggered(w, h, 58 * s, (x, y) => {
        drawDaisy(ctx, x, y, 14 * s, accent, '#f5c518');
      });
      break;
    }
    // ---- Kertas scrapbook ----
    case 'kraft': {
      // Kertas kraft: nuansa cokelat di atas warna bingkai, dengan serat dan bintik
      const rng = seededRng(11);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#b58a5a';
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      const fibers = Math.max(40, Math.min(2600, Math.round((w * h) / (900 * s * s))));
      ctx.lineCap = 'round';
      for (let i = 0; i < fibers; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const len = (5 + rng() * 14) * s;
        const ang = rng() * Math.PI;
        ctx.strokeStyle = rng() < 0.6 ? 'rgba(92,62,32,0.22)' : 'rgba(255,240,215,0.3)';
        ctx.lineWidth = Math.max(0.6, (0.8 + rng() * 0.8) * s);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(70,45,20,0.25)';
      for (let i = 0; i < fibers / 3; i++) ctx.fillRect(rng() * w, rng() * h, 1.4 * s, 1.4 * s);
      break;
    }
    case 'lined': {
      // Kertas buku tulis: garis biru, garis margin merah, dan lubang binder
      const light = colorLuminance(base) > 0.5;
      const gap = 30 * s;
      ctx.strokeStyle = light ? 'rgba(80,130,200,0.5)' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = Math.max(1, 1.5 * s);
      for (let y = gap; y < h; y += gap) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.strokeStyle = light ? 'rgba(224,83,61,0.55)' : 'rgba(255,150,130,0.7)';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.beginPath();
      ctx.moveTo(26 * s, 0);
      ctx.lineTo(26 * s, h);
      ctx.stroke();
      ctx.fillStyle = light ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.3)';
      [0.12, 0.5, 0.88].forEach((f) => {
        ctx.beginPath();
        ctx.arc(12 * s, h * f, 5.5 * s, 0, Math.PI * 2);
        ctx.fill();
      });
      break;
    }
    case 'grid': {
      // Kertas milimeter / kotak-kotak
      const light = colorLuminance(base) > 0.5;
      const g = 20 * s;
      for (let i = 0, x = 0; x < w; i++, x += g) {
        ctx.strokeStyle = light ? (i % 5 === 0 ? 'rgba(100,150,200,0.55)' : 'rgba(100,150,200,0.3)') : (i % 5 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)');
        ctx.lineWidth = Math.max(0.8, (i % 5 === 0 ? 1.6 : 1) * s);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let i = 0, y = 0; y < h; i++, y += g) {
        ctx.strokeStyle = light ? (i % 5 === 0 ? 'rgba(100,150,200,0.55)' : 'rgba(100,150,200,0.3)') : (i % 5 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)');
        ctx.lineWidth = Math.max(0.8, (i % 5 === 0 ? 1.6 : 1) * s);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      break;
    }
    case 'news': {
      // Kertas koran: sedikit menguning, kolom teks abu-abu kecil dan judul tebal
      const rng = seededRng(5);
      const light = colorLuminance(base) > 0.5;
      if (light) {
        ctx.globalAlpha = 0.3;
        ctx.fillStyle = '#d9cfae';
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = light ? 'rgba(50,50,50,0.38)' : 'rgba(255,255,255,0.35)';
      const colW = 120 * s;
      const gutter = 14 * s;
      const lineH = 10 * s;
      for (let cx = 6 * s; cx < w; cx += colW + gutter) {
        for (let y = 6 * s; y < h; y += lineH) {
          const r = rng();
          if (r < 0.06) {
            ctx.fillRect(cx, y, colW * (0.5 + rng() * 0.5), 6 * s);
            y += 6 * s;
          } else if (r < 0.13) {
            y += lineH * 0.8;
          } else {
            ctx.fillRect(cx, y, colW * (0.55 + rng() * 0.45), 2.2 * s);
          }
        }
      }
      break;
    }
    case 'airmail': {
      // Pinggiran surat pos udara: garis diagonal merah dan biru
      const band = 16 * s;
      const period = band * 4;
      ctx.globalAlpha = 0.9;
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-Math.PI / 4);
      const len = Math.hypot(w, h);
      for (let x = -len; x < len; x += period) {
        ctx.fillStyle = '#e0533d';
        ctx.fillRect(x, -len, band, len * 2);
        ctx.fillStyle = '#446279';
        ctx.fillRect(x + band * 2, -len, band, len * 2);
      }
      break;
    }
    case 'doodle': {
      // Coretan tangan: hati, bintang, gelombang, matahari, plus, dan spiral
      const rng = seededRng(21);
      const light = colorLuminance(base) > 0.5;
      ctx.strokeStyle = light ? 'rgba(90,70,70,0.45)' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = Math.max(1, 1.8 * s);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      let i = 0;
      eachStaggered(w, h, 56 * s, (x, y) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((rng() - 0.5) * 0.7);
        const k = i++ % 6;
        if (k === 0) {
          pathHeart(ctx, 0, 0, 18 * s);
          ctx.stroke();
        } else if (k === 1) {
          pathStar(ctx, 0, 0, 10 * s, 5, 0.45);
          ctx.stroke();
        } else if (k === 2) {
          ctx.beginPath();
          ctx.moveTo(-14 * s, 0);
          for (let j = 0; j < 4; j++) {
            ctx.quadraticCurveTo(-14 * s + j * 7 * s + 3.5 * s, (j % 2 ? 4 : -4) * s, -14 * s + (j + 1) * 7 * s, 0);
          }
          ctx.stroke();
        } else if (k === 3) {
          ctx.beginPath();
          ctx.arc(0, 0, 6 * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          for (let a = 0; a < 8; a++) {
            const ang = (a * Math.PI) / 4;
            ctx.moveTo(Math.cos(ang) * 9 * s, Math.sin(ang) * 9 * s);
            ctx.lineTo(Math.cos(ang) * 13 * s, Math.sin(ang) * 13 * s);
          }
          ctx.stroke();
        } else if (k === 4) {
          ctx.beginPath();
          ctx.moveTo(-6 * s, 0);
          ctx.lineTo(6 * s, 0);
          ctx.moveTo(0, -6 * s);
          ctx.lineTo(0, 6 * s);
          ctx.stroke();
        } else {
          ctx.beginPath();
          for (let a = 0; a < 12; a += 0.4) ctx.lineTo(Math.cos(a) * a * s, Math.sin(a) * a * s);
          ctx.stroke();
        }
        ctx.restore();
      });
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

// Pita memilih warna yang kontras dengan bingkai agar selalu terlihat
const TAPE_CANDIDATES = ['#f4a6b8', '#abcae5', '#f7d774', '#a8d8b9', '#c3b1e1', '#ffbf9b', '#7b5455', '#446279'];

function colorDistance(h1, h2) {
  const a = hexToRgb(h1);
  const b = hexToRgb(h2);
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function pickTapeColors(base) {
  const MIN_DIST = 70;
  const visible = TAPE_CANDIDATES.filter((c) => colorDistance(c, base) >= MIN_DIST);
  // Jika tak ada yang cukup kontras, pakai yang paling berbeda
  const pool = visible.length >= 2
    ? visible
    : [...TAPE_CANDIDATES].sort((a, b) => colorDistance(b, base) - colorDistance(a, base));
  const first = pool[0];
  const second = pool.find((c) => c !== first && colorDistance(c, first) >= 45) || pool[1] || first;
  return [first, second];
}

// Potongan pita (washi tape)
function drawTapePiece(ctx, cx, cy, ang, color, tw, th, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.globalAlpha = 0.85;
  // Bayangan tipis agar pita tetap terpisah dari bingkai
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 5 * s;
  ctx.shadowOffsetY = 2 * s;
  ctx.fillStyle = color;
  ctx.fillRect(-tw / 2, -th / 2, tw, th);
  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#ffffff';
  for (let x = -tw / 2 + 8 * s; x < tw / 2; x += 16 * s) ctx.fillRect(x, -th / 2, 6 * s, th);
  ctx.restore();
}

// Pita washi selebar bingkai (variant 0 = garis, 1 = titik)
function drawWashiBand(ctx, x, y, bw, bh, color, s, variant) {
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.shadowColor = 'rgba(0,0,0,0.2)';
  ctx.shadowBlur = 4 * s;
  ctx.shadowOffsetY = 1.5 * s;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, bw, bh);
  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = '#ffffff';
  if (variant === 0) {
    for (let xx = x + 6 * s; xx < x + bw; xx += 16 * s) ctx.fillRect(xx, y, 6 * s, bh);
  } else {
    for (let xx = x + 8 * s; xx < x + bw; xx += 18 * s) {
      for (let yy = y + bh * 0.3; yy < y + bh; yy += bh * 0.45) {
        ctx.beginPath();
        ctx.arc(xx, yy, 2.4 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

// Palet warna tiap kertas scrapbook, agar pita dan hiasan menyatu dengan gaya bingkainya
function framePalette(style, base) {
  const P = {
    kraft: { tapes: ['#f3e7cf', '#c97b5a', '#a9b79b'], ink: '#5a3d27' },
    lined: { tapes: ['#9ec1e6', '#f5d77a', '#f2b5c4'], ink: '#35527a' },
    grid: { tapes: ['#a8d8c0', '#f4a38c', '#9ec1e6'], ink: '#35627a' },
    news: { tapes: ['#e8e1cf', '#c8453b', '#4b4b4b'], ink: '#2f2f2f' },
    airmail: { tapes: ['#e0533d', '#446279', '#f3ead7'], ink: '#33405a' },
    doodle: { tapes: ['#f4a6b8', '#abcae5', '#f7d774'], ink: '#6a5555' },
  };
  if (P[style]) return P[style];
  const [a, b] = pickTapeColors(base);
  return { tapes: [a, b, '#f7d774'], ink: colorLuminance(base) > 0.6 ? '#6a5555' : '#fff8e7' };
}

// Tiga warna pita yang cukup kontras dengan warna bingkai
function frameTapes(style, base) {
  const pal = framePalette(style, base).tapes;
  const ok = pal.filter((c) => colorDistance(c, base) >= 55);
  const pool = ok.length >= 2 ? ok : pickTapeColors(base).concat(pal);
  return [pool[0], pool[1] || pool[0], pool[2] || pool[0]];
}

// Butiran kertas dan vignette halus di seluruh bingkai (di balik foto)
function drawPaperGrain(ctx, w, h, base, s) {
  const rng = seededRng(97);
  const light = colorLuminance(base) > 0.5;
  ctx.save();
  const n = Math.min(4200, Math.round((w * h) / (380 * s * s)));
  for (let i = 0; i < n; i++) {
    const x = rng() * w;
    const y = rng() * h;
    ctx.fillStyle = i % 2
      ? (light ? 'rgba(90,70,50,0.07)' : 'rgba(255,255,255,0.06)')
      : (light ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.12)');
    ctx.fillRect(x, y, (1 + rng() * 1.6) * s, (1 + rng() * 1.6) * s);
  }
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(60,40,20,0.10)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// Hiasan di BALIK foto: butiran kertas dan tepi bergelombang (renda)
function drawFrameBehind(ctx, w, h, base, deco, style, scale = 1) {
  if (!deco) return;
  const s = scale;
  const [c1] = frameTapes(style, base);

  if (deco.grain) drawPaperGrain(ctx, w, h, base, s);

  if (deco.scallop) {
    const r = 9 * s;
    const stepS = r * 2;
    ctx.save();
    ctx.fillStyle = c1;
    ctx.globalAlpha = 0.9;
    for (let x = r; x < w + r; x += stepS) {
      ctx.beginPath();
      ctx.arc(x, 0, r, 0, Math.PI);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, h, r, Math.PI, Math.PI * 2);
      ctx.fill();
    }
    for (let y = r; y < h + r; y += stepS) {
      ctx.beginPath();
      ctx.arc(0, y, r, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(w, y, r, Math.PI / 2, Math.PI * 1.5);
      ctx.fill();
    }
    ctx.restore();
  }
}

// Hiasan di ATAS foto dan catatan. rects: posisi tiap foto beserta kartunya (lihat layoutRects)
function drawFrameFront(ctx, w, h, base, deco, rects, style, scale = 1) {
  if (!deco) return;
  const s = scale;
  const [c1, c2] = frameTapes(style, base);
  const pal = framePalette(style, base);
  const lightFrame = colorLuminance(base) > 0.6;
  const rs = rects || [];

  // Menjalankan fn pada tiap foto dengan putaran yang sama dengan kartunya
  const eachRect = (fn) => rs.forEach((r, i) => {
    ctx.save();
    if (r.rot) {
      ctx.translate(r.cx, r.cy);
      ctx.rotate(r.rot);
      ctx.translate(-r.cx, -r.cy);
    }
    fn(r, i);
    ctx.restore();
  });

  if (deco.doubleLine) {
    eachRect((r) => {
      ctx.strokeStyle = lightFrame ? hexToRgba(pal.ink, 0.55) : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.5 * s;
      ctx.strokeRect(r.cardX - 5.5 * s, r.cardY - 5.5 * s, r.cardW + 11 * s, r.cardH + 11 * s);
      ctx.strokeStyle = lightFrame ? hexToRgba(pal.ink, 0.3) : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1 * s;
      ctx.strokeRect(r.cardX - 9 * s, r.cardY - 9 * s, r.cardW + 18 * s, r.cardH + 18 * s);
    });
  }

  if (deco.stitch) {
    ctx.save();
    ctx.setLineDash([10 * s, 7 * s]);
    ctx.lineWidth = Math.max(1.5, 2.5 * s);
    ctx.strokeStyle = lightFrame ? hexToRgba(pal.ink, 0.6) : 'rgba(255,255,255,0.85)';
    const m = 12 * s;
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);
    ctx.restore();
  }

  if (deco.washi) {
    drawWashiBand(ctx, 0, 8 * s, w, 24 * s, c1, s, 0);
    drawWashiBand(ctx, 0, h - 18 * s, w, 16 * s, c2, s, 1);
  }

  if (deco.corners) {
    const L = 30 * s;
    const o = 2 * s;
    const cornerColor = lightFrame ? pal.ink : '#fff8e7';
    eachRect((r) => {
      ctx.save();
      ctx.fillStyle = cornerColor;
      ctx.shadowColor = 'rgba(0,0,0,0.28)';
      ctx.shadowBlur = 4 * s;
      ctx.shadowOffsetY = 1.5 * s;
      const tri = (x, y, dx, dy) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * L, y);
        ctx.lineTo(x, y + dy * L);
        ctx.closePath();
        ctx.fill();
      };
      tri(r.x - o, r.y - o, 1, 1);
      tri(r.x + r.w + o, r.y - o, -1, 1);
      tri(r.x - o, r.y + r.h + o, 1, -1);
      tri(r.x + r.w + o, r.y + r.h + o, -1, -1);
      ctx.restore();
    });
  }

  if (deco.photoTape) {
    eachRect((r, i) => {
      drawTapePiece(ctx, r.cardX + r.cardW * 0.5, r.cardY, (i % 2 === 0 ? -1 : 1) * 0.06, i % 2 === 0 ? c1 : c2, 84 * s, 26 * s, s);
    });
  }
}

const FRAME_STYLES = [
  { id: 'solid', label: 'Plain', group: 'classic' },
  { id: 'dots', label: 'Dots', group: 'classic' },
  { id: 'gingham', label: 'Gingham', group: 'classic' },
  { id: 'stripes', label: 'Stripes', group: 'classic' },
  { id: 'hearts', label: 'Hearts', group: 'classic' },
  { id: 'stars', label: 'Stars', group: 'classic' },
  { id: 'flowers', label: 'Flowers', group: 'classic' },
  { id: 'kraft', label: 'Kraft', group: 'scrapbook' },
  { id: 'lined', label: 'Lined', group: 'scrapbook' },
  { id: 'grid', label: 'Graph', group: 'scrapbook' },
  { id: 'news', label: 'News', group: 'scrapbook' },
  { id: 'airmail', label: 'Airmail', group: 'scrapbook' },
  { id: 'doodle', label: 'Doodle', group: 'scrapbook' },
];

// Hiasan yang bisa dinyalakan bersamaan (urutan = urutan tombol)
const FRAME_DECOS = [
  ['grain', 'Paper Grain'],
  ['dateStamp', 'Date Stamp'],
  ['washi', 'Washi Strips'],
  ['photoTape', 'Photo Tape'],
  ['corners', 'Photo Corners'],
  ['doubleLine', 'Photo Outline'],
  ['stitch', 'Stitching'],
  ['scallop', 'Lace Edge'],
];

// Pratinjau kecil tiap gaya memakai warna bingkai yang sedang dipilih
function renderFrameStylePreviews() {
  const bar = document.getElementById('frameStyleBar');
  if (!bar) return;
  const base = currentBorderColor || '#ffffff';
  bar.querySelectorAll('canvas[data-style]').forEach((c) => {
    const pctx = c.getContext('2d');
    pctx.clearRect(0, 0, c.width, c.height);
    pctx.fillStyle = base;
    pctx.fillRect(0, 0, c.width, c.height);
    drawFramePattern(pctx, c.width, c.height, base, c.dataset.style, 0.6);
    // kotak abu-abu di tengah mewakili foto
    pctx.fillStyle = '#e4e2de';
    pctx.fillRect(c.width * 0.28, c.height * 0.28, c.width * 0.44, c.height * 0.44);
  });
  renderPhotoStylePreviews();
}

function syncFrameStyleUI() {
  const bar = document.getElementById('frameStyleBar');
  if (!bar) return;
  bar.querySelectorAll('button[data-style]').forEach((chip) => {
    chip.classList.toggle('on', chip.dataset.style === currentFrameStyle);
  });
  bar.querySelectorAll('button[data-photo]').forEach((chip) => {
    chip.classList.toggle('on', chip.dataset.photo === currentPhotoStyle);
  });
  bar.querySelectorAll('button[data-toggle]').forEach((pill) => {
    pill.classList.toggle('on', !!frameDeco[pill.dataset.toggle]);
  });
}

function setupFrameStylePicker() {
  const colors = document.getElementById('borderOptions');
  if (!colors || document.getElementById('frameStyleBar')) return;

  const bar = document.createElement('div');
  bar.id = 'frameStyleBar';
  bar.className = 'pc-block';

  const makeTitle = (icon, text, hint) => {
    const t = document.createElement('div');
    t.className = 'pc-title';
    t.innerHTML =
      `<span class="material-symbols-outlined">${icon}</span>${text}` +
      (hint ? ` <span class="pc-hint">${hint}</span>` : '');
    return t;
  };

  // --- Kertas (gaya bingkai)
  bar.appendChild(makeTitle('texture', 'Paper'));
  [['classic', 'Classic'], ['scrapbook', 'Scrapbook Paper']].forEach(([groupId, groupLabel]) => {
    const label = document.createElement('div');
    label.className = 'pc-sub';
    label.textContent = groupLabel;
    bar.appendChild(label);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:8px;';
    FRAME_STYLES.filter((st) => st.group === groupId).forEach((st) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pc-chip';
      chip.dataset.style = st.id;
      chip.innerHTML = `<canvas width="64" height="64" data-style="${st.id}"></canvas><span>${st.label}</span>`;
      chip.addEventListener('click', () => {
        currentFrameStyle = st.id;
        syncFrameStyleUI();
        redrawEditCanvas();
      });
      grid.appendChild(chip);
    });
    bar.appendChild(grid);
  });

  // --- Gaya foto
  const photoTitle = makeTitle('photo_library', 'Photo Style');
  photoTitle.style.marginTop = '18px';
  bar.appendChild(photoTitle);
  const photoGrid = document.createElement('div');
  photoGrid.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:8px;';
  PHOTO_STYLES.forEach((ps) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'pc-chip';
    chip.dataset.photo = ps.id;
    chip.innerHTML = `<canvas width="64" height="64" data-photo="${ps.id}"></canvas><span>${ps.label}</span>`;
    chip.addEventListener('click', () => {
      currentPhotoStyle = ps.id;
      syncFrameStyleUI();
      redrawEditCanvas();
    });
    photoGrid.appendChild(chip);
  });
  bar.appendChild(photoGrid);

  // --- Hiasan bingkai
  const decoTitle = makeTitle('auto_awesome', 'Details', '(pick several)');
  decoTitle.style.marginTop = '18px';
  bar.appendChild(decoTitle);
  const extras = document.createElement('div');
  extras.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
  FRAME_DECOS.forEach(([key, label]) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'pc-pill';
    pill.dataset.toggle = key;
    pill.textContent = label;
    pill.addEventListener('click', () => {
      frameDeco[key] = !frameDeco[key];
      syncFrameStyleUI();
      redrawEditCanvas();
    });
    extras.appendChild(pill);
  });
  bar.appendChild(extras);

  const tip = document.createElement('div');
  tip.className = 'pc-hint';
  tip.style.cssText = 'margin-top:10px;line-height:1.5;';
  tip.textContent = 'Looking for clips, pins, tape, or buttons? They are in the Stickers tab, so you can place them anywhere.';
  bar.appendChild(tip);

  colors.insertAdjacentElement('afterend', bar);
  renderFrameStylePreviews();
  syncFrameStyleUI();
}
safeSetup(setupFrameStylePicker);


// ================= CATATAN (MEMORY LOG) =================
// Gaya catatan: otomatis | teks saja | label | panel. Warna teks: otomatis | putih | hitam.
// Teks saja memakai putih/hitam menyesuaikan bingkai; label dan panel memakai latar kebalikannya.
// Catatan panjang otomatis dipecah menjadi beberapa baris (paragraf), maksimal 4 baris.
let captionStyle = 'auto';
let captionInk = 'auto';
let captionFontId = 'typewriter';
const CAPTION_MAX_LINES = 4;
const CAPTION_BASE_PANEL_H = STRIP_BOTTOM_PADDING - STRIP_FILE_GAP - 20; // tinggi area catatan untuk 1 baris
const CAPTION_PANEL_RADIUS = 0; // 0 = persegi panjang bersudut lurus; isi mis. 16 untuk sudut membulat
const CAPTION_LABEL_RADIUS = 0; // label juga bersudut lurus agar menyatu dengan foto

// Pilihan font catatan. scale menyamakan ukuran visual antar font, lh = tinggi baris.
const CAPTION_FONTS = [
  { id: 'typewriter', label: 'Typewriter', family: "'Courier Prime', monospace", weight: '700', scale: 1, lh: 1.35, ui: 13 },
  { id: 'hand', label: 'Handwriting', family: "'Nanum Pen Script', cursive", weight: '400', scale: 1.5, lh: 1.15, ui: 17 },
  { id: 'gaegu', label: 'Gaegu', family: "'Gaegu', cursive", weight: '700', scale: 1.2, lh: 1.25, ui: 15 },
  { id: 'baloo', label: 'Baloo', family: "'Baloo 2', sans-serif", weight: '700', scale: 1, lh: 1.3, ui: 14 },
  { id: 'dancing', label: 'Dancing', family: "'Dancing Script', cursive", weight: '700', scale: 1.15, lh: 1.25, ui: 15 },
];

function captionFontDef() {
  return CAPTION_FONTS.find((f) => f.id === captionFontId) || CAPTION_FONTS[0];
}

function captionFontCss(size) {
  const f = captionFontDef();
  return `${f.weight} ${size}px ${f.family}`;
}

// Courier Prime dan Nanum Pen Script sudah dimuat index.html; sisanya dimuat di sini
function loadExtraCaptionFonts() {
  if (document.getElementById('captionFontsLink')) return;
  const link = document.createElement('link');
  link.id = 'captionFontsLink';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Gaegu:wght@400;700&family=Baloo+2:wght@600;700&family=Dancing+Script:wght@600;700&display=swap';
  document.head.appendChild(link);
}

// Kanvas hanya bisa memakai font yang sudah selesai dimuat
function ensureCaptionFont(def) {
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  return document.fonts.load(`${def.weight} 22px ${def.family}`, 'Aa').catch(() => {});
}

function rectPath(ctx, x, y, w, h, r) {
  if (r > 0) {
    pathRoundRect(ctx, x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
  }
}

// Memecah teks menjadi baris-baris yang tidak melebihi maxW (huruf dipatahkan jika satu kata terlalu panjang)
function wrapCaption(ctx, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  const breakLongWord = (word) => {
    let chunk = '';
    for (const ch of word) {
      if (chunk && ctx.measureText(chunk + ch).width > maxW) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    return chunk;
  };

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxW) {
      line = test;
      continue;
    }
    if (line) {
      lines.push(line);
      line = '';
    }
    line = ctx.measureText(word).width <= maxW ? word : breakLongWord(word);
  }
  if (line) lines.push(line);
  return lines;
}

// Menghitung baris, ukuran huruf, dan tambahan tinggi kanvas yang dibutuhkan catatan
function layoutCaption(ctx, w, text) {
  const f = captionFontDef();
  const maxW = w - STRIP_FILE_BORDER * 2 - 48;
  const minSize = Math.round(14 * f.scale);
  let size = Math.round(22 * f.scale);
  let lines;
  for (;;) {
    ctx.font = captionFontCss(size);
    lines = wrapCaption(ctx, text, maxW);
    if (lines.length <= CAPTION_MAX_LINES || size <= minSize) break;
    size -= 2;
  }
  if (lines.length > CAPTION_MAX_LINES) {
    lines = lines.slice(0, CAPTION_MAX_LINES);
    let last = lines[CAPTION_MAX_LINES - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    lines[CAPTION_MAX_LINES - 1] = `${last}…`;
  }
  const lineH = Math.round(size * f.lh);
  const blockH = lines.length * lineH;
  const panelH = Math.max(CAPTION_BASE_PANEL_H, blockH + 28);
  return { lines, size, fontCss: captionFontCss(size), lineH, blockH, panelH, extra: panelH - CAPTION_BASE_PANEL_H };
}

function drawCaption(ctx, w, h, base, layout, inset = STRIP_FILE_BORDER) {
  let mode = captionStyle;
  if (mode === 'auto') mode = currentFrameStyle === 'solid' ? 'text' : 'label';

  const frameIsLight = colorLuminance(base) >= 0.55;
  let ink;
  if (captionInk === 'white') ink = '#ffffff';
  else if (captionInk === 'black') ink = '#1b1c1a';
  else ink = mode === 'text' && !frameIsLight ? '#ffffff' : '#1b1c1a';
  const plate = ink === '#ffffff' ? '#1b1c1a' : '#ffffff';

  const { lines, fontCss, lineH, blockH, panelH, extra } = layout;
  const py = h - STRIP_BOTTOM_PADDING - extra + STRIP_FILE_GAP; // tepi atas area catatan
  const cy = py + panelH / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = fontCss;

  if (mode === 'panel') {
    // Persegi panjang selebar foto, di area bawah strip
    rectPath(ctx, inset, py, w - inset * 2, panelH, CAPTION_PANEL_RADIUS);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (mode === 'label') {
    // Label selebar teks, bersudut lurus
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const pw = Math.min(textW + 40, w - 24);
    const ph = blockH + 20;
    rectPath(ctx, (w - pw) / 2, cy - ph / 2, pw, ph, CAPTION_LABEL_RADIUS);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.globalAlpha = 1;
  } else {
    // Teks saja: garis tepi tipis agar tetap terbaca di atas motif
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = ink === '#ffffff' ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.5)';
  }

  const top = cy - blockH / 2;
  ctx.fillStyle = ink;
  lines.forEach((line, i) => {
    const y = top + lineH * (i + 0.5);
    if (mode === 'text') ctx.strokeText(line, w / 2, y);
    ctx.fillText(line, w / 2, y);
  });
  ctx.restore();
}

function setPillActive(btn, on) {
  btn.classList.toggle('on', on);
}

function syncCaptionUI() {
  const bar = document.getElementById('captionStyleBar');
  if (!bar) return;
  bar.querySelectorAll('button[data-cap-style]').forEach((b) => {
    setPillActive(b, b.dataset.capStyle === captionStyle);
  });
  bar.querySelectorAll('button[data-cap-ink]').forEach((b) => {
    setPillActive(b, b.dataset.capInk === captionInk);
  });
  bar.querySelectorAll('button[data-cap-font]').forEach((b) => {
    setPillActive(b, b.dataset.capFont === captionFontId);
  });
}

function updateCaptionCounter() {
  const input = document.querySelector('.typewriter-input');
  const counter = document.getElementById('captionCounter');
  if (input && counter) counter.textContent = `${input.value.length} / ${input.maxLength > 0 ? input.maxLength : 140}`;
}

function setupCaptionControls() {
  const input = document.querySelector('.typewriter-input');
  if (!input || document.getElementById('captionStyleBar')) return;
  input.maxLength = 140; // a very long caption will not fit on the strip
  loadExtraCaptionFonts();

  const counter = document.createElement('div');
  counter.id = 'captionCounter';
  counter.className = 'pc-counter';
  input.insertAdjacentElement('afterend', counter);
  input.addEventListener('input', updateCaptionCounter);
  updateCaptionCounter();

  const bar = document.createElement('div');
  bar.id = 'captionStyleBar';
  bar.style.cssText = 'margin-top:14px;display:flex;flex-direction:column;gap:14px;';

  // items: [value, text, extra style (optional)]
  const makeRow = (labelText, items, dataAttr, onPick) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
    const label = document.createElement('div');
    label.className = 'pc-sub';
    label.textContent = labelText;
    label.style.cssText = 'flex:0 0 100%;margin:0 0 2px;';
    row.appendChild(label);
    items.forEach(([value, text, extra]) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pc-pill';
      pill.dataset[dataAttr] = value;
      pill.textContent = text;
      if (extra) pill.style.cssText = extra;
      pill.addEventListener('click', () => {
        onPick(value);
        syncCaptionUI();
        redrawEditCanvas();
      });
      row.appendChild(pill);
    });
    return row;
  };

  bar.appendChild(makeRow('Caption style', [
    ['auto', 'Auto'], ['text', 'Text'], ['label', 'Label'], ['panel', 'Panel'],
  ], 'capStyle', (v) => { captionStyle = v; }));
  bar.appendChild(makeRow('Text color', [
    ['auto', 'Auto'], ['white', 'White'], ['black', 'Black'],
  ], 'capInk', (v) => { captionInk = v; }));
  bar.appendChild(makeRow(
    'Font',
    CAPTION_FONTS.map((f) => [f.id, f.label, `font-family:${f.family};font-weight:${f.weight};font-size:${f.ui}px;`]),
    'capFont',
    (v) => {
      captionFontId = v;
      // Gambar ulang setelah font selesai dimuat agar tidak memakai font cadangan
      ensureCaptionFont(captionFontDef()).then(() => redrawEditCanvas());
    },
  ));

  counter.insertAdjacentElement('afterend', bar);
  syncCaptionUI();
}
safeSetup(setupCaptionControls);

// ================= STIKER LUCU =================
// Tiga paket: "Imut" (digambar lewat kode, warna utamanya bisa diganti), "Emoji", dan "Ikon" (bawaan).
// Setiap stiker bisa diatur ukuran dan putarannya.
const STICKER_INK = '#4a3b3b';

function uCircle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

function uArcPath(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

// Isi bentuk dengan warna, dengan garis tepi putih tebal ala stiker
function uOutlined(ctx, parts, fill, lw = 0.16) {
  const list = Array.isArray(parts) ? parts : [parts];
  ctx.lineJoin = 'round';
  ctx.lineWidth = lw;
  ctx.strokeStyle = '#ffffff';
  list.forEach((p) => {
    p();
    ctx.stroke();
  });
  ctx.fillStyle = fill;
  list.forEach((p) => {
    p();
    ctx.fill();
  });
}

function uEyes(ctx, y, spread, size = 0.07) {
  ctx.fillStyle = STICKER_INK;
  uCircle(ctx, -spread, y, size);
  ctx.fill();
  uCircle(ctx, spread, y, size);
  ctx.fill();
}

function uSmile(ctx, y, width) {
  ctx.strokeStyle = STICKER_INK;
  ctx.lineWidth = 0.05;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, y, width, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
}

function uFace(ctx, y, spread, size = 0.07) {
  uEyes(ctx, y, spread, size);
  uSmile(ctx, y + 0.02, spread * 0.55);
}

function uCheeks(ctx, y, spread) {
  ctx.fillStyle = 'rgba(255,128,150,0.5)';
  uCircle(ctx, -spread, y, 0.09);
  ctx.fill();
  uCircle(ctx, spread, y, 0.09);
  ctx.fill();
}

// Semua bentuk digambar dalam kotak satuan [-1, 1]; draw(ctx, warnaUtama)
const STICKER_SHAPES = {
  heart: {
    label: 'Hati', color: '#f4a6b8',
    draw(ctx, c) {
      uOutlined(ctx, () => pathHeart(ctx, 0, 0.05, 1.8), c);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(-0.38, -0.28, 0.14, 0.08, -0.6, 0, Math.PI * 2);
      ctx.fill();
      uFace(ctx, 0.08, 0.2);
      uCheeks(ctx, 0.2, 0.36);
    },
  },
  star: {
    label: 'Bintang', color: '#f7d774',
    draw(ctx, c) {
      uOutlined(ctx, () => pathStar(ctx, 0, 0.05, 0.95, 5, 0.5), c);
      uFace(ctx, 0.08, 0.18);
      uCheeks(ctx, 0.2, 0.32);
    },
  },
  flower: {
    label: 'Bunga', color: '#f4a6b8',
    draw(ctx, c) {
      const petals = () => {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
          uArcPath(ctx, Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.4);
        }
      };
      uOutlined(ctx, petals, c);
      ctx.fillStyle = '#f7d774';
      uCircle(ctx, 0, 0, 0.3);
      ctx.fill();
      uFace(ctx, -0.01, 0.1, 0.045);
    },
  },
  cloud: {
    label: 'Awan', color: '#cfe3f5',
    draw(ctx, c) {
      const body = () => {
        ctx.beginPath();
        uArcPath(ctx, -0.5, 0.2, 0.38);
        uArcPath(ctx, 0.5, 0.2, 0.38);
        uArcPath(ctx, -0.05, -0.1, 0.5);
        ctx.rect(-0.5, 0.2, 1, 0.38);
      };
      uOutlined(ctx, body, c);
      uFace(ctx, 0.15, 0.2);
      uCheeks(ctx, 0.28, 0.38);
    },
  },
  cat: {
    label: 'Kucing', color: '#f6d6b8',
    draw(ctx, c) {
      const head = () => uCircle(ctx, 0, 0.12, 0.72);
      const earL = () => {
        ctx.beginPath();
        ctx.moveTo(-0.72, -0.05);
        ctx.lineTo(-0.62, -0.9);
        ctx.lineTo(-0.1, -0.5);
        ctx.closePath();
      };
      const earR = () => {
        ctx.beginPath();
        ctx.moveTo(0.72, -0.05);
        ctx.lineTo(0.62, -0.9);
        ctx.lineTo(0.1, -0.5);
        ctx.closePath();
      };
      uOutlined(ctx, [earL, earR, head], c);
      ctx.fillStyle = '#f4a6b8';
      ctx.beginPath();
      ctx.moveTo(-0.58, -0.2);
      ctx.lineTo(-0.55, -0.7);
      ctx.lineTo(-0.28, -0.45);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0.58, -0.2);
      ctx.lineTo(0.55, -0.7);
      ctx.lineTo(0.28, -0.45);
      ctx.closePath();
      ctx.fill();
      uEyes(ctx, 0.1, 0.28);
      ctx.fillStyle = '#f08aa0';
      ctx.beginPath();
      ctx.moveTo(-0.07, 0.24);
      ctx.lineTo(0.07, 0.24);
      ctx.lineTo(0, 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = STICKER_INK;
      ctx.lineWidth = 0.04;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-0.06, 0.34, 0.06, 0, Math.PI);
      ctx.arc(0.06, 0.34, 0.06, 0, Math.PI);
      ctx.stroke();
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-0.45, 0.26);
      ctx.lineTo(-0.88, 0.2);
      ctx.moveTo(-0.45, 0.34);
      ctx.lineTo(-0.86, 0.4);
      ctx.moveTo(0.45, 0.26);
      ctx.lineTo(0.88, 0.2);
      ctx.moveTo(0.45, 0.34);
      ctx.lineTo(0.86, 0.4);
      ctx.stroke();
      uCheeks(ctx, 0.34, 0.5);
    },
  },
  bear: {
    label: 'Beruang', color: '#e8c3a0',
    draw(ctx, c) {
      const head = () => uCircle(ctx, 0, 0.1, 0.72);
      const earL = () => uCircle(ctx, -0.55, -0.5, 0.28);
      const earR = () => uCircle(ctx, 0.55, -0.5, 0.28);
      uOutlined(ctx, [earL, earR, head], c);
      const light = mixHex(c, '#ffffff', 0.55);
      ctx.fillStyle = light;
      uCircle(ctx, -0.55, -0.5, 0.14);
      ctx.fill();
      uCircle(ctx, 0.55, -0.5, 0.14);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 0.3, 0.3, 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      uEyes(ctx, 0.02, 0.28);
      ctx.fillStyle = STICKER_INK;
      ctx.beginPath();
      ctx.ellipse(0, 0.22, 0.08, 0.055, 0, 0, Math.PI * 2);
      ctx.fill();
      uSmile(ctx, 0.28, 0.1);
      uCheeks(ctx, 0.22, 0.5);
    },
  },
  bunny: {
    label: 'Kelinci', color: '#f3dfe8',
    draw(ctx, c) {
      const earL = () => {
        ctx.beginPath();
        ctx.ellipse(-0.3, -0.55, 0.2, 0.5, -0.12, 0, Math.PI * 2);
      };
      const earR = () => {
        ctx.beginPath();
        ctx.ellipse(0.3, -0.55, 0.2, 0.5, 0.12, 0, Math.PI * 2);
      };
      const head = () => uCircle(ctx, 0, 0.35, 0.6);
      uOutlined(ctx, [earL, earR, head], c);
      ctx.fillStyle = '#f4b8c8';
      ctx.beginPath();
      ctx.ellipse(-0.3, -0.55, 0.09, 0.35, -0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0.3, -0.55, 0.09, 0.35, 0.12, 0, Math.PI * 2);
      ctx.fill();
      uFace(ctx, 0.32, 0.22);
      uCheeks(ctx, 0.46, 0.36);
    },
  },
  strawberry: {
    label: 'Stroberi', color: '#f0707e',
    draw(ctx, c) {
      const body = () => {
        ctx.beginPath();
        ctx.moveTo(0, 0.95);
        ctx.bezierCurveTo(-0.95, 0.4, -0.85, -0.55, 0, -0.5);
        ctx.bezierCurveTo(0.85, -0.55, 0.95, 0.4, 0, 0.95);
        ctx.closePath();
      };
      uOutlined(ctx, body, c);
      ctx.fillStyle = '#7bc67b';
      pathStar(ctx, 0, -0.52, 0.42, 5, 0.45);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,230,200,0.85)';
      [[-0.35, -0.05], [0.3, -0.1], [0, 0.1], [-0.2, 0.4], [0.25, 0.38], [0, 0.7]].forEach(([x, y]) => {
        ctx.beginPath();
        ctx.ellipse(x, y, 0.05, 0.075, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    },
  },
  cherry: {
    label: 'Ceri', color: '#e94b64',
    draw(ctx, c) {
      ctx.strokeStyle = '#5aa469';
      ctx.lineWidth = 0.07;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.38, 0.1);
      ctx.quadraticCurveTo(-0.2, -0.5, 0.1, -0.8);
      ctx.moveTo(0.42, 0.15);
      ctx.quadraticCurveTo(0.3, -0.5, 0.1, -0.8);
      ctx.stroke();
      uOutlined(ctx, [() => uCircle(ctx, -0.38, 0.45, 0.4), () => uCircle(ctx, 0.42, 0.5, 0.4)], c);
      ctx.fillStyle = '#7bc67b';
      ctx.beginPath();
      ctx.ellipse(0.35, -0.78, 0.28, 0.12, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(-0.5, 0.35, 0.09, 0.06, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0.3, 0.4, 0.09, 0.06, -0.6, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  bow: {
    label: 'Pita', color: '#f4a6b8',
    draw(ctx, c) {
      const dark = mixHex(c, '#000000', 0.15);
      const tailL = () => {
        ctx.beginPath();
        ctx.moveTo(-0.1, 0.1);
        ctx.lineTo(-0.45, 0.85);
        ctx.lineTo(-0.2, 0.75);
        ctx.lineTo(0, 0.25);
        ctx.closePath();
      };
      const tailR = () => {
        ctx.beginPath();
        ctx.moveTo(0.1, 0.1);
        ctx.lineTo(0.45, 0.85);
        ctx.lineTo(0.2, 0.75);
        ctx.lineTo(0, 0.25);
        ctx.closePath();
      };
      const loopL = () => {
        ctx.beginPath();
        ctx.ellipse(-0.5, 0, 0.5, 0.34, -0.3, 0, Math.PI * 2);
      };
      const loopR = () => {
        ctx.beginPath();
        ctx.ellipse(0.5, 0, 0.5, 0.34, 0.3, 0, Math.PI * 2);
      };
      uOutlined(ctx, [tailL, tailR, loopL, loopR], c);
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(-0.48, 0.02, 0.26, 0.14, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0.48, 0.02, 0.26, 0.14, 0.3, 0, Math.PI * 2);
      ctx.fill();
      uCircle(ctx, 0, 0.02, 0.2);
      ctx.fill();
    },
  },
  sparkle: {
    label: 'Kilau', color: '#f7d774',
    draw(ctx, c) {
      uOutlined(ctx, () => pathStar(ctx, 0, 0, 0.95, 4, 0.28), c);
      uOutlined(ctx, () => pathStar(ctx, 0.68, -0.62, 0.28, 4, 0.3), c);
      uOutlined(ctx, () => pathStar(ctx, -0.7, 0.65, 0.22, 4, 0.3), c);
    },
  },
  smiley: {
    label: 'Senyum', color: '#f7d774',
    draw(ctx, c) {
      uOutlined(ctx, () => uCircle(ctx, 0, 0, 0.85), c);
      uFace(ctx, -0.05, 0.28, 0.08);
      uCheeks(ctx, 0.2, 0.5);
    },
  },
};
const STICKER_SHAPE_ORDER = [
  'heart', 'star', 'flower', 'cloud', 'cat', 'bear',
  'bunny', 'strawberry', 'cherry', 'bow', 'sparkle', 'smiley',
];
const STICKER_EMOJIS = [
  '🐱', '🐶', '🐻', '🐰', '🦊', '🐼',
  '🍓', '🍒', '🍰', '🍩', '🧸', '🎀',
  '🌸', '🌷', '✨', '💖', '⭐', '🌈',
  '☁️', '🦋', '🌻', '🍀', '🎵', '📷',
];

// ---- Stiker bertema scrapbook ----
const SCRAPBOOK_SHAPES = {
  polaroid: {
    label: 'Polaroid', color: '#bcd9ee',
    draw(ctx, c) {
      const card = () => {
        ctx.beginPath();
        ctx.rect(-0.78, -0.92, 1.56, 1.84);
      };
      uOutlined(ctx, card, '#fffdf8');
      ctx.strokeStyle = 'rgba(0,0,0,0.14)';
      ctx.lineWidth = 0.03;
      card();
      ctx.stroke();
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.rect(-0.62, -0.76, 1.24, 1.22);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      uCircle(ctx, 0.3, -0.35, 0.16);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.62, 0.46);
      ctx.lineTo(-0.2, -0.05);
      ctx.lineTo(0.12, 0.3);
      ctx.lineTo(0.3, 0.12);
      ctx.lineTo(0.62, 0.46);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = STICKER_INK;
      ctx.lineWidth = 0.04;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.42, 0.7);
      ctx.quadraticCurveTo(-0.2, 0.6, 0, 0.7);
      ctx.quadraticCurveTo(0.2, 0.8, 0.42, 0.68);
      ctx.stroke();
    },
  },
  stamp: {
    label: 'Stamp', color: '#f4a6b8',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.rect(-0.75, -0.9, 1.5, 1.8);
      }, '#fffdf8');
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = -3; i <= 3; i++) {
        uCircle(ctx, i * 0.22, -0.9, 0.06);
        ctx.fill();
        uCircle(ctx, i * 0.22, 0.9, 0.06);
        ctx.fill();
      }
      for (let j = -4; j <= 4; j++) {
        uCircle(ctx, -0.75, j * 0.2, 0.06);
        ctx.fill();
        uCircle(ctx, 0.75, j * 0.2, 0.06);
        ctx.fill();
      }
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.rect(-0.55, -0.7, 1.1, 1.4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      pathHeart(ctx, 0, -0.05, 0.9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.35, 0.5);
      ctx.lineTo(0.35, 0.5);
      ctx.stroke();
    },
  },
  ticket: {
    label: 'Ticket', color: '#f7d774',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.rect(-0.9, -0.5, 1.8, 1.0);
      }, c);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-0.9, 0, 0.14, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0.9, 0, 0.14, Math.PI / 2, Math.PI * 1.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.035;
      ctx.setLineDash([0.07, 0.07]);
      ctx.beginPath();
      ctx.moveTo(0.4, -0.42);
      ctx.lineTo(0.4, 0.42);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      pathStar(ctx, -0.45, 0, 0.26, 5, 0.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-0.1, -0.18, 0.4, 0.07);
      ctx.fillRect(-0.1, 0, 0.34, 0.07);
      ctx.fillRect(-0.1, 0.18, 0.22, 0.07);
    },
  },
  camera: {
    label: 'Camera', color: '#8fb8d8',
    draw(ctx, c) {
      const body = () => {
        ctx.beginPath();
        ctx.rect(-0.9, -0.4, 1.8, 1.1);
      };
      const hump = () => {
        ctx.beginPath();
        ctx.rect(-0.35, -0.68, 0.7, 0.3);
      };
      uOutlined(ctx, [hump, body], c);
      ctx.fillStyle = mixHex(c, '#ffffff', 0.5);
      ctx.fillRect(-0.9, -0.4, 1.8, 0.22);
      ctx.fillStyle = '#fffdf8';
      uCircle(ctx, 0, 0.15, 0.42);
      ctx.fill();
      ctx.fillStyle = '#3d4a55';
      uCircle(ctx, 0, 0.15, 0.3);
      ctx.fill();
      ctx.fillStyle = '#6f8ea8';
      uCircle(ctx, 0, 0.15, 0.18);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      uCircle(ctx, -0.08, 0.07, 0.06);
      ctx.fill();
      ctx.fillStyle = '#f4a6b8';
      ctx.fillRect(0.55, -0.3, 0.22, 0.12);
    },
  },
  envelope: {
    label: 'Letter', color: '#f7e6d0',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.rect(-0.92, -0.6, 1.84, 1.2);
      }, c);
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 0.04;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.92, -0.6);
      ctx.lineTo(0, 0.1);
      ctx.lineTo(0.92, -0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.92, 0.6);
      ctx.lineTo(-0.2, 0);
      ctx.moveTo(0.92, 0.6);
      ctx.lineTo(0.2, 0);
      ctx.stroke();
      ctx.fillStyle = '#e94b64';
      pathHeart(ctx, 0, 0.1, 0.42);
      ctx.fill();
    },
  },
  pencil: {
    label: 'Pencil', color: '#f7d774',
    draw(ctx, c) {
      ctx.rotate(-Math.PI / 4);
      const body = () => {
        ctx.beginPath();
        ctx.rect(-0.75, -0.17, 1.35, 0.34);
      };
      const tip = () => {
        ctx.beginPath();
        ctx.moveTo(0.6, -0.17);
        ctx.lineTo(0.98, 0);
        ctx.lineTo(0.6, 0.17);
        ctx.closePath();
      };
      const eraser = () => {
        ctx.beginPath();
        ctx.rect(-0.98, -0.17, 0.23, 0.34);
      };
      uOutlined(ctx, [body, tip, eraser], c, 0.12);
      ctx.fillStyle = '#f4a6b8';
      eraser();
      ctx.fill();
      ctx.fillStyle = '#c7ccd1';
      ctx.fillRect(-0.78, -0.17, 0.06, 0.34);
      ctx.fillStyle = '#f3d7b3';
      tip();
      ctx.fill();
      ctx.fillStyle = STICKER_INK;
      ctx.beginPath();
      ctx.moveTo(0.86, -0.05);
      ctx.lineTo(0.98, 0);
      ctx.lineTo(0.86, 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-0.7, -0.12, 1.3, 0.06);
    },
  },
  tag: {
    label: 'Tag', color: '#c9a77c',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-0.5, -0.62);
        ctx.lineTo(0.5, -0.62);
        ctx.lineTo(0.72, -0.35);
        ctx.lineTo(0.72, 0.9);
        ctx.lineTo(-0.72, 0.9);
        ctx.lineTo(-0.72, -0.35);
        ctx.closePath();
      }, c);
      ctx.fillStyle = '#fffdf8';
      uCircle(ctx, 0, -0.38, 0.11);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 0.03;
      uCircle(ctx, 0, -0.38, 0.11);
      ctx.stroke();
      ctx.strokeStyle = '#e0533d';
      ctx.lineWidth = 0.06;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -0.38);
      ctx.bezierCurveTo(-0.1, -1.1, 0.8, -1.1, 0.55, -0.62);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(-0.45, 0, 0.9, 0.07);
      ctx.fillRect(-0.45, 0.2, 0.65, 0.07);
      ctx.fillStyle = '#e94b64';
      pathHeart(ctx, 0, 0.58, 0.3);
      ctx.fill();
    },
  },
  washi: {
    label: 'Washi', color: '#f4a6b8',
    draw(ctx, c) {
      ctx.rotate(-0.35);
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-0.95, -0.3);
        ctx.lineTo(0.95, -0.3);
        for (let i = 0; i < 4; i++) ctx.lineTo(0.95 + (i % 2 ? 0 : 0.08), -0.3 + (i + 1) * 0.15);
        ctx.lineTo(-0.95, 0.3);
        for (let i = 0; i < 4; i++) ctx.lineTo(-0.95 - (i % 2 ? 0 : 0.08), 0.3 - (i + 1) * 0.15);
        ctx.closePath();
      }, c, 0.12);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      for (let x = -0.85; x < 0.9; x += 0.28) ctx.fillRect(x, -0.3, 0.1, 0.6);
    },
  },
  note: {
    label: 'Note', color: '#f7e27a',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(-0.8, -0.8);
        ctx.lineTo(0.8, -0.8);
        ctx.lineTo(0.8, 0.4);
        ctx.lineTo(0.4, 0.8);
        ctx.lineTo(-0.8, 0.8);
        ctx.closePath();
      }, c);
      ctx.fillStyle = mixHex(c, '#000000', 0.12);
      ctx.beginPath();
      ctx.moveTo(0.8, 0.4);
      ctx.lineTo(0.4, 0.4);
      ctx.lineTo(0.4, 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-0.8, -0.8, 1.6, 0.2);
      ctx.strokeStyle = 'rgba(74,59,59,0.55)';
      ctx.lineWidth = 0.045;
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const y = -0.3 + k * 0.3;
        ctx.beginPath();
        ctx.moveTo(-0.5, y);
        ctx.quadraticCurveTo(-0.3, y - 0.1, -0.1, y);
        ctx.quadraticCurveTo(0.1, y + 0.1, k === 2 ? 0.1 : 0.4, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#e94b64';
      pathHeart(ctx, 0.45, -0.05, 0.28);
      ctx.fill();
    },
  },
  film: {
    label: 'Film', color: '#f4a6b8',
    draw(ctx, c) {
      uOutlined(ctx, () => {
        ctx.beginPath();
        ctx.rect(-0.55, -0.95, 1.1, 1.9);
      }, '#3b3b3b');
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 6; i++) {
        ctx.fillRect(-0.5, -0.85 + i * 0.31, 0.1, 0.16);
        ctx.fillRect(0.4, -0.85 + i * 0.31, 0.1, 0.16);
      }
      [c, mixHex(c, '#ffffff', 0.35), mixHex(c, '#000000', 0.1)].forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.fillRect(-0.3, -0.85 + i * 0.58, 0.6, 0.5);
      });
    },
  },
  leaf: {
    label: 'Leaves', color: '#7bc67b',
    draw(ctx, c) {
      ctx.rotate(-0.6);
      ctx.strokeStyle = mixHex(c, '#000000', 0.35);
      ctx.lineWidth = 0.06;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.9, 0.1);
      ctx.quadraticCurveTo(0, -0.12, 0.9, 0);
      ctx.stroke();
      const light = mixHex(c, '#ffffff', 0.25);
      const leaf = (px, py, a, L, W, col) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a);
        uOutlined(ctx, () => {
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(L / 2, -W, L, 0);
          ctx.quadraticCurveTo(L / 2, W, 0, 0);
          ctx.closePath();
        }, col, 0.08);
        ctx.restore();
      };
      leaf(-0.5, 0.04, -0.9, 0.55, 0.28, c);
      leaf(-0.5, 0.04, 0.9, 0.55, 0.28, light);
      leaf(0, -0.04, -0.9, 0.6, 0.3, light);
      leaf(0, -0.04, 0.9, 0.6, 0.3, c);
      leaf(0.5, -0.02, -0.8, 0.5, 0.26, c);
      leaf(0.5, -0.02, 0.8, 0.5, 0.26, light);
      leaf(0.85, -0.02, 0, 0.4, 0.22, c);
    },
  },
  button: {
    label: 'Button', color: '#f4a6b8',
    draw(ctx, c) {
      uOutlined(ctx, () => uCircle(ctx, 0, 0, 0.85), c);
      ctx.strokeStyle = mixHex(c, '#000000', 0.18);
      ctx.lineWidth = 0.06;
      uCircle(ctx, 0, 0, 0.62);
      ctx.stroke();
      ctx.fillStyle = mixHex(c, '#000000', 0.45);
      [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([x, y]) => {
        uCircle(ctx, x, y, 0.07);
        ctx.fill();
      });
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.2, -0.2);
      ctx.lineTo(0.2, 0.2);
      ctx.moveTo(0.2, -0.2);
      ctx.lineTo(-0.2, 0.2);
      ctx.stroke();
    },
  },
};
Object.assign(STICKER_SHAPES, SCRAPBOOK_SHAPES);
const STICKER_SCRAP_ORDER = [
  'polaroid', 'stamp', 'ticket', 'camera', 'envelope', 'pencil',
  'tag', 'washi', 'note', 'film', 'leaf', 'button',
];

// ---- Paket "Craft": perlengkapan scrapbook (dulu hiasan bingkai tetap, kini bisa digeser sesuka hati) ----
const CRAFT_SHAPES = {
  clip: {
    label: 'Paper Clip', color: '#8f949c',
    draw(ctx, c) {
      ctx.rotate(-0.5);
      ctx.scale(0.034, 0.034);
      ctx.translate(0, -4);
      const clipPath = () => {
        ctx.beginPath();
        ctx.moveTo(4, -8);
        ctx.lineTo(4, 14);
        ctx.arc(0, 14, 4, 0, Math.PI);
        ctx.lineTo(-4, -14);
        ctx.arc(2, -14, 6, Math.PI, 0);
        ctx.lineTo(8, 20);
        ctx.arc(0, 20, 8, 0, Math.PI);
        ctx.lineTo(-8, -10);
      };
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      clipPath();
      ctx.stroke();
      ctx.strokeStyle = c;
      ctx.lineWidth = 3.4;
      clipPath();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      clipPath();
      ctx.stroke();
    },
  },
  pin: {
    label: 'Pushpin', color: '#e0533d',
    draw(ctx, c) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(0.12, 0.62, 0.5, 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      uOutlined(ctx, () => uCircle(ctx, 0, -0.1, 0.62), c, 0.12);
      ctx.fillStyle = mixHex(c, '#000000', 0.18);
      uCircle(ctx, 0, -0.1, 0.36);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.ellipse(-0.25, -0.34, 0.14, 0.08, -0.6, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  peg: {
    label: 'Clothespin', color: '#d9a86c',
    draw(ctx, c) {
      ctx.rotate(0.55);
      // Badan dengan dua rahang di bawah dan celah di tengah
      const body = () => {
        ctx.beginPath();
        ctx.moveTo(-0.34, -0.95);
        ctx.lineTo(0.34, -0.95);
        ctx.lineTo(0.34, -0.1);
        ctx.lineTo(0.3, 0.95);
        ctx.lineTo(0.06, 0.95);
        ctx.lineTo(0.04, 0.12);
        ctx.lineTo(-0.04, 0.12);
        ctx.lineTo(-0.06, 0.95);
        ctx.lineTo(-0.3, 0.95);
        ctx.lineTo(-0.34, -0.1);
        ctx.closePath();
      };
      uOutlined(ctx, body, c, 0.12);
      ctx.strokeStyle = 'rgba(80,50,20,0.28)';
      ctx.lineWidth = 0.035;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.2, -0.8);
      ctx.lineTo(-0.2, -0.3);
      ctx.moveTo(0.2, -0.8);
      ctx.lineTo(0.2, -0.3);
      ctx.moveTo(-0.2, 0.3);
      ctx.lineTo(-0.2, 0.8);
      ctx.moveTo(0.2, 0.3);
      ctx.lineTo(0.2, 0.8);
      ctx.stroke();
      // Pegas logam
      ctx.fillStyle = '#c7ccd1';
      uCircle(ctx, 0, -0.12, 0.2);
      ctx.fill();
      ctx.strokeStyle = '#8f949c';
      ctx.lineWidth = 0.05;
      uCircle(ctx, 0, -0.12, 0.2);
      ctx.stroke();
      uCircle(ctx, 0, -0.12, 0.08);
      ctx.stroke();
    },
  },
  postmark: {
    label: 'Postmark', color: '#5a4a4a',
    draw(ctx, c) {
      ctx.rotate(-0.2);
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = c;
      ctx.fillStyle = c;
      ctx.lineWidth = 0.06;
      uCircle(ctx, -0.3, 0, 0.62);
      ctx.stroke();
      uCircle(ctx, -0.3, 0, 0.5);
      ctx.stroke();
      ctx.save();
      ctx.translate(-0.3, 0);
      ctx.scale(0.02, 0.02);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = "700 17px 'Courier Prime', monospace";
      ctx.fillText(String(new Date().getFullYear()), 0, 0);
      ctx.restore();
      ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const y = -0.22 + k * 0.22;
        ctx.beginPath();
        ctx.moveTo(0.42, y);
        for (let j = 0; j < 3; j++) ctx.quadraticCurveTo(0.42 + j * 0.2 + 0.1, y + (j % 2 ? 0.06 : -0.06), 0.42 + (j + 1) * 0.2, y);
        ctx.stroke();
      }
    },
  },
  tape: {
    label: 'Clear Tape', color: '#fff3c4',
    draw(ctx, c) {
      ctx.rotate(-0.3);
      const strip = () => {
        ctx.beginPath();
        ctx.moveTo(-0.95, -0.3);
        ctx.lineTo(0.95, -0.3);
        for (let i = 0; i < 4; i++) ctx.lineTo(0.95 + (i % 2 ? 0 : 0.06), -0.3 + (i + 1) * 0.15);
        ctx.lineTo(-0.95, 0.3);
        for (let i = 0; i < 4; i++) ctx.lineTo(-0.95 - (i % 2 ? 0 : 0.06), 0.3 - (i + 1) * 0.15);
        ctx.closePath();
      };
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = c;
      strip();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 0.03;
      strip();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(-0.85, -0.2, 1.7, 0.07);
    },
  },
  brad: {
    label: 'Brad', color: '#d9b45a',
    draw(ctx, c) {
      uOutlined(ctx, () => uCircle(ctx, 0, 0, 0.62), c, 0.12);
      ctx.strokeStyle = mixHex(c, '#000000', 0.25);
      ctx.lineWidth = 0.05;
      uCircle(ctx, 0, 0, 0.46);
      ctx.stroke();
      ctx.fillStyle = mixHex(c, '#ffffff', 0.45);
      uCircle(ctx, 0, 0, 0.3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.ellipse(-0.14, -0.16, 0.1, 0.06, -0.6, 0, Math.PI * 2);
      ctx.fill();
    },
  },
  staples: {
    label: 'Staples', color: '#aab1ba',
    draw(ctx, c) {
      const staple = (x, y, ang) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(-0.52, 0.02, 1.04, 0.14);
        ctx.fillStyle = c;
        ctx.fillRect(-0.55, -0.1, 1.1, 0.14);
        ctx.fillStyle = mixHex(c, '#000000', 0.2);
        ctx.fillRect(-0.55, -0.1, 0.12, 0.14);
        ctx.fillRect(0.43, -0.1, 0.12, 0.14);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillRect(-0.4, -0.08, 0.8, 0.04);
        ctx.restore();
      };
      staple(0, -0.35, -0.15);
      staple(0.05, 0.3, 0.1);
    },
  },
  felt: {
    label: 'Felt Heart', color: '#e94b64',
    draw(ctx, c) {
      uOutlined(ctx, () => pathHeart(ctx, 0, 0.05, 1.8), c);
      ctx.strokeStyle = '#fff8e7';
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      ctx.setLineDash([0.12, 0.1]);
      pathHeart(ctx, 0, 0.07, 1.4);
      ctx.stroke();
      ctx.setLineDash([]);
    },
  },
};
Object.assign(STICKER_SHAPES, CRAFT_SHAPES);
const STICKER_CRAFT_ORDER = ['clip', 'pin', 'peg', 'postmark', 'tape', 'brad', 'staples', 'felt'];

// Menggambar satu stiker (semua jenis). Stiker digambar dulu ke kanvas sementara lalu ditempel dengan
// satu bayangan lembut, supaya semua stiker punya arah cahaya yang sama dengan hiasan bingkai.
let stickerBuffer = null;

function paintStickerBody(ctx, s) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (s.kind === 'shape') {
    const def = STICKER_SHAPES[s.id];
    if (def) {
      ctx.scale(s.size / 2, s.size / 2);
      def.draw(ctx, s.color || s.baseColor || def.color);
    }
  } else if (s.kind === 'emoji') {
    ctx.font = `${Math.round(s.size * 0.9)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.fillStyle = '#000000';
    ctx.fillText(s.emoji, 0, 0);
  } else {
    // Ikon Material (stiker bawaan)
    ctx.font = `${s.size}px "Material Symbols Outlined"`;
    ctx.fillStyle = s.color || s.baseColor || '#7b5455';
    ctx.fillText(s.emoji, 0, 0);
  }
}

function drawSticker(ctx, s) {
  const box = Math.ceil(s.size * 2.3) + 24;
  if (!stickerBuffer) stickerBuffer = document.createElement('canvas');
  stickerBuffer.width = box; // mengubah ukuran sekaligus mengosongkan kanvas sementara
  stickerBuffer.height = box;
  const o = stickerBuffer.getContext('2d');
  o.save();
  o.translate(box / 2, box / 2);
  paintStickerBody(o, s);
  o.restore();

  ctx.save();
  ctx.translate(s.x, s.y);
  if (s.rot) ctx.rotate((s.rot * Math.PI) / 180);
  ctx.shadowColor = 'rgba(40,30,20,0.3)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.drawImage(stickerBuffer, -box / 2, -box / 2);
  ctx.restore();
}

function stickerSpawnPoint() {
  const c = document.getElementById('editCanvas');
  const w = (c && c.width) || (currentEditCanvas && currentEditCanvas.width) || 600;
  const h = (c && c.height) || (currentEditCanvas && currentEditCanvas.height) || 800;
  return { x: w / 2 + (Math.random() - 0.5) * 200, y: h / 2 + (Math.random() - 0.5) * 200 };
}

function addSticker(proto) {
  if (!currentEditCanvas) return;
  const { x, y } = stickerSpawnPoint();
  placedStickers.push({ x, y, size: 80, rot: 0, ...proto });
  setSelectedSticker(placedStickers.length - 1);
}

function syncStickerControls() {
  const box = document.getElementById('stickerControls');
  if (!box) return;
  const s = placedStickers[selectedStickerIndex];
  box.style.opacity = s ? '1' : '0.5';
  box.querySelectorAll('input, button').forEach((el) => {
    el.disabled = !s;
  });
  if (s) {
    const size = box.querySelector('[data-ctl="size"]');
    const rot = box.querySelector('[data-ctl="rot"]');
    if (size) size.value = s.size;
    if (rot) rot.value = s.rot || 0;
  }
}

function deleteSelectedSticker() {
  if (!placedStickers[selectedStickerIndex]) return;
  placedStickers.splice(selectedStickerIndex, 1);
  selectedStickerIndex = -1;
  syncStickerColorUI();
  syncStickerControls();
  redrawEditCanvas();
}

// Di komputer: tombol Delete / Backspace menghapus stiker terpilih (kecuali sedang mengetik)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return;
  if (appState !== 'edit_photo' || !placedStickers[selectedStickerIndex]) return;
  const el = document.activeElement;
  const typing = !!el && (
    (el.tagName === 'INPUT' && el.type !== 'range' && el.type !== 'color') ||
    el.tagName === 'TEXTAREA' || el.isContentEditable
  );
  if (typing) return;
  e.preventDefault();
  deleteSelectedSticker();
});

function setupStickerPacks() {
  const iconBtn = document.querySelector('.sticker-btn');
  const iconGrid = iconBtn && iconBtn.parentElement;
  if (!iconGrid || document.getElementById('stickerPackTabs')) return;

  const gridCss = (cols, gap) => `display:grid;grid-template-columns:repeat(${cols},1fr);gap:${gap}px;`;

  // Grid stiker gambar (Scrapbook dan Cute)
  const buildShapeGrid = (order) => {
    const grid = document.createElement('div');
    grid.style.cssText = gridCss(4, 10);
    order.forEach((id) => {
      const def = STICKER_SHAPES[id];
      const b = document.createElement('button');
      b.type = 'button';
      b.title = def.label;
      b.className = 'pc-cell';
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 64;
      cv.style.cssText = 'width:100%;height:100%;';
      const c = cv.getContext('2d');
      c.translate(32, 32);
      c.scale(26, 26);
      def.draw(c, def.color);
      b.appendChild(cv);
      b.addEventListener('click', () =>
        addSticker({ kind: 'shape', id, baseColor: def.color, color: currentStickerColor || def.color }));
      grid.appendChild(b);
    });
    return grid;
  };
  const scrapGrid = buildShapeGrid(STICKER_SCRAP_ORDER);
  const cuteGrid = buildShapeGrid(STICKER_SHAPE_ORDER);
  const craftGrid = buildShapeGrid(STICKER_CRAFT_ORDER);
  scrapGrid.dataset.display = 'grid';
  craftGrid.dataset.display = 'grid';
  cuteGrid.dataset.display = 'grid';

  // Emoji: 6 kolom agar ringkas
  const emojiGrid = document.createElement('div');
  emojiGrid.style.cssText = gridCss(6, 6);
  emojiGrid.dataset.display = 'grid';
  STICKER_EMOJIS.forEach((emoji) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-cell pc-emoji';
    b.textContent = emoji;
    b.addEventListener('click', () => addSticker({ kind: 'emoji', emoji, baseColor: null, color: null }));
    emojiGrid.appendChild(b);
  });

  // Semua paket berada dalam satu kotak yang bisa di-scroll agar panel tidak memanjang
  const packBox = document.createElement('div');
  packBox.id = 'stickerPackBox';
  packBox.style.cssText = 'max-height:236px;overflow-y:auto;padding:4px 3px;overscroll-behavior:contain;';

  const tabsRow = document.createElement('div');
  tabsRow.id = 'stickerPackTabs';
  tabsRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;';

  iconGrid.insertAdjacentElement('beforebegin', tabsRow);
  iconGrid.insertAdjacentElement('beforebegin', packBox);
  packBox.appendChild(scrapGrid);
  packBox.appendChild(craftGrid);
  packBox.appendChild(cuteGrid);
  packBox.appendChild(emojiGrid);
  packBox.appendChild(iconGrid); // paket Icons bawaan dipindah ke dalam kotak

  const packs = { scrapbook: scrapGrid, craft: craftGrid, cute: cuteGrid, emoji: emojiGrid, icons: iconGrid };
  const packBtns = {};
  const showPack = (name) => {
    Object.entries(packs).forEach(([k, el]) => {
      // Grid buatan sendiri memakai display:grid inline, jadi jangan dikosongkan (itu yang membuat jadi 1 kolom)
      el.style.display = k === name ? (el.dataset.display || '') : 'none';
    });
    Object.entries(packBtns).forEach(([k, b]) => setPillActive(b, k === name));
    packBox.scrollTop = 0;
  };
  [['scrapbook', 'Scrapbook'], ['craft', 'Craft'], ['cute', 'Cute'], ['emoji', 'Emoji'], ['icons', 'Icons']].forEach(([key, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = 'pc-pill';
    b.addEventListener('click', () => showPack(key));
    tabsRow.appendChild(b);
    packBtns[key] = b;
  });
  showPack('scrapbook');

  // Ukuran, putaran, dan hapus untuk stiker yang sedang dipilih
  const ctl = document.createElement('div');
  ctl.id = 'stickerControls';
  ctl.className = 'pc-block';
  ctl.style.cssText = 'display:flex;flex-direction:column;gap:10px;';
  const hint = document.createElement('div');
  hint.className = 'pc-title';
  hint.innerHTML =
    '<span class="material-symbols-outlined">tune</span>Selected sticker <span class="pc-hint">(tap one on the photo)</span>';
  ctl.appendChild(hint);

  const makeSlider = (labelText, key, min, max, step) => {
    const row = document.createElement('label');
    row.className = 'pc-slider-row';
    const span = document.createElement('span');
    span.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = key === 'size' ? '80' : '0';
    input.dataset.ctl = key;
    input.className = 'pc-range';
    input.addEventListener('input', () => {
      const s = placedStickers[selectedStickerIndex];
      if (!s) return;
      if (key === 'size') s.size = Number(input.value);
      else s.rot = Number(input.value);
      redrawEditCanvas();
    });
    row.appendChild(span);
    row.appendChild(input);
    return row;
  };
  ctl.appendChild(makeSlider('Size', 'size', 30, 240, 2));
  ctl.appendChild(makeSlider('Rotate', 'rot', -180, 180, 5));

  const del = document.createElement('button');
  del.type = 'button';
  del.textContent = 'Delete sticker';
  del.className = 'pc-danger';
  del.addEventListener('click', () => {
    if (!placedStickers[selectedStickerIndex]) return;
    placedStickers.splice(selectedStickerIndex, 1);
    selectedStickerIndex = -1;
    syncStickerColorUI();
    syncStickerControls();
    redrawEditCanvas();
  });
  ctl.appendChild(del);

  const colorBar = document.getElementById('stickerColorBar');
  if (colorBar) colorBar.insertAdjacentElement('afterend', ctl);
  else packBox.insertAdjacentElement('afterend', ctl);
  syncStickerControls();
}
safeSetup(setupStickerPacks);

// ================= SIMPAN SESI (refresh tetap di halaman yang sama) =================
// Layar terakhir, pilihan di layar awal, foto galeri, dan hasil editan disimpan di sessionStorage
// (bertahan saat refresh, hilang saat tab ditutup). Foto disimpan sebagai JPEG agar hemat tempat.
const SESSION_STATE_KEY = 'puzzlecam.state.v1';
const SESSION_GALLERY_KEY = 'puzzlecam.gallery.v1';
let sessionScreen = null;
let sessionRestoring = false;
let sessionSaveTimer = null;

function sessionRead(key) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function sessionWrite(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    return false; // penyimpanan penuh atau diblokir: abaikan
  }
}

function sessionRemove(key) {
  try {
    sessionStorage.removeItem(key);
  } catch (_) {
    /* abaikan */
  }
}

function collectEditorState() {
  const input = document.querySelector('.typewriter-input');
  return {
    border: currentBorderColor,
    style: currentFrameStyle,
    photo: currentPhotoStyle,
    deco: { ...frameDeco },
    stickers: placedStickers.map((s) => ({ ...s })),
    caption: input ? input.value : '',
    capStyle: captionStyle,
    capInk: captionInk,
    capFont: captionFontId,
  };
}

function saveSessionState() {
  if (sessionRestoring) return;
  const state = {
    v: 1,
    screen: sessionScreen,
    grid: GRID,
    layout: currentLayout,
    filter: selectedFilter,
    countdownSeconds: COUNTDOWN_SECONDS,
    tapCaptureRatio,
  };
  if (currentEditCanvas && appState === 'edit_photo') state.editor = collectEditorState();
  sessionWrite(SESSION_STATE_KEY, state);
}

function scheduleSessionSave() {
  if (sessionRestoring) return;
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(saveSessionState, 350);
}

function saveSessionGallery() {
  if (sessionRestoring) return;
  const urls = galleryEntries.map((e) => e.canvas.toDataURL('image/jpeg', 0.85));
  if (!sessionWrite(SESSION_GALLERY_KEY, urls)) sessionRemove(SESSION_GALLERY_KEY);
  scheduleSessionSave();
}

function clearSessionGallery() {
  sessionRemove(SESSION_GALLERY_KEY);
  scheduleSessionSave();
}

// Simpan segera saat halaman akan ditutup / di-refresh (jangan menunggu jeda)
window.addEventListener('pagehide', () => {
  clearTimeout(sessionSaveTimer);
  saveSessionState();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    clearTimeout(sessionSaveTimer);
    saveSessionState();
  }
});

function loadCanvasFromDataUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => reject(new Error('gagal memuat foto tersimpan'));
    img.src = url;
  });
}

async function restoreEditor(ed) {
  currentEditCanvas = createPhotoStripCanvas();
  if (!currentEditCanvas) return;
  appState = 'edit_photo';
  const progressOverlay = document.getElementById('progressOverlay');
  if (progressOverlay) progressOverlay.style.display = 'none';
  const editCanvas = document.getElementById('editCanvas');
  editCanvas.width = currentEditCanvas.width;
  editCanvas.height = currentEditCanvas.height;

  if (ed.border) {
    currentBorderColor = ed.border;
    document.querySelectorAll('.border-btn').forEach((b) => {
      const on = b.getAttribute('data-border') === ed.border;
      b.classList.toggle('border-primary', on);
      b.classList.toggle('border-transparent', !on);
    });
  }
  if (ed.style) currentFrameStyle = ed.style;
  if (ed.photo) currentPhotoStyle = ed.photo;
  if (ed.deco) Object.keys(frameDeco).forEach((k) => { frameDeco[k] = !!ed.deco[k]; });
  if (Array.isArray(ed.stickers)) placedStickers = ed.stickers;
  selectedStickerIndex = -1;
  if (ed.capStyle) captionStyle = ed.capStyle;
  if (ed.capInk) captionInk = ed.capInk;
  if (ed.capFont) captionFontId = ed.capFont;
  const input = document.querySelector('.typewriter-input');
  if (input && typeof ed.caption === 'string') input.value = ed.caption;
  updateCaptionCounter();

  renderFrameStylePreviews();
  syncFrameStyleUI();
  syncCaptionUI();
  syncStickerColorUI();
  syncStickerControls();
  redrawEditCanvas();

  // Gambar ulang setelah font (ikon stiker dan catatan) selesai dimuat
  if (document.fonts && document.fonts.load) {
    await Promise.all([
      document.fonts.load('24px "Material Symbols Outlined"').catch(() => {}),
      ensureCaptionFont(captionFontDef()),
    ]);
    redrawEditCanvas();
  }
}

async function restoreSession() {
  const state = sessionRead(SESSION_STATE_KEY);
  if (!state || !state.screen || state.screen === 'landingPage') return;
  sessionRestoring = true;
  const nav = (id) => {
    if (window.navigateToScreen) window.navigateToScreen(id, false);
  };
  try {
    const urls = sessionRead(SESSION_GALLERY_KEY) || [];
    let target = state.screen;
    if ((target === 'printingScreen' || target === 'editPhotoScreen') && !urls.length) target = 'welcomeScreen';
    if (target === 'printingScreen') target = 'editPhotoScreen';

    // Pilihan di layar awal (memakai ulang handler tombolnya)
    const clickIf = (sel) => {
      const el = document.querySelector(sel);
      if (el) el.click();
    };
    if (state.grid) clickIf(`.grid-btn[data-grid="${state.grid}"]`);
    if (state.layout) clickIf(`.layout-btn[data-layout="${state.layout}"]`);
    if (state.filter) clickIf(`.filter-btn[data-filter="${state.filter === 'warm' ? 'golden' : state.filter}"]`);
    if (state.countdownSeconds) {
      clickIf(`.countdown-btn[data-countdown="${state.countdownSeconds}"]`);
    }
    if (state.tapCaptureRatio) {
      clickIf(`.capture-ratio-btn[data-capture-ratio="${state.tapCaptureRatio}"]`);
    }

    // Pindah layar lebih dulu agar layar awal tidak sempat terlihat lama
    nav(target);

    // Foto galeri
    for (const url of urls) {
      const c = await loadCanvasFromDataUrl(url);
      galleryEntries.push({ canvas: c, time: Date.now() });
      renderGalleryThumb(c, galleryEntries.length);
    }
    if (galleryEntries.length) {
      galleryCount.textContent = `${galleryEntries.length} / ${STRIP_MAX_PHOTOS}`;
      if (galleryEmpty) galleryEmpty.style.display = 'none';
      updateStripDownloadAvailability();
      if (galleryEntries.length >= STRIP_MAX_PHOTOS) showStripComplete();
    }
    updateLastPhotoPreview();

    if (target === 'app') {
      appState = 'tracking';
      if (typeof window.preloadHandLandmarker === 'function') window.preloadHandLandmarker();
      boot(); // kamera dinyalakan lagi; izin kamera yang sudah diberikan dipakai ulang
    } else if (target === 'editPhotoScreen') {
      await restoreEditor(state.editor || {});
    } else {
      appState = 'welcome';
      if (typeof window.preloadHandLandmarker === 'function') window.preloadHandLandmarker();
    }
    sessionScreen = target;
  } catch (err) {
    console.error('[PuzzleCam] gagal memulihkan sesi', err);
    sessionRemove(SESSION_STATE_KEY);
    sessionRemove(SESSION_GALLERY_KEY);
    nav('landingPage');
    sessionScreen = 'landingPage';
  } finally {
    sessionRestoring = false;
    // Jika index.html menyembunyikan halaman awal lebih dulu (opsional), tampilkan kembali kendalinya ke navigasi
    document.documentElement.removeAttribute('data-restoring');
    saveSessionState();
  }
}

// ================= TAB PANEL EDITOR =================
// Panel editor dibagi menjadi tiga tab (Frame, Stickers, Caption) agar tidak terlalu panjang.
// Di HP panel menjadi lembar di bawah layar (bisa diciutkan) supaya foto tetap terlihat saat mengedit.
let editorTabsApi = null;

function showEditorTab(name, expand = true) {
  if (editorTabsApi) editorTabsApi.show(name, expand);
}

function setupEditorTabs() {
  const aside = document.querySelector('#editPhotoScreen aside');
  if (!aside || document.getElementById('editorHead')) return;
  const sections = Array.from(aside.children).filter((el) => el.tagName === 'SECTION');
  if (sections.length < 3) return;
  const panes = { frame: sections[0], stickers: sections[1], caption: sections[2] };
  aside.classList.add('editor-sheet');

  const head = document.createElement('div');
  head.id = 'editorHead';

  const handle = document.createElement('div');
  handle.className = 'sheet-handle';
  handle.title = 'Collapse / expand panel';
  head.appendChild(handle);

  const bar = document.createElement('div');
  bar.id = 'editorTabs';
  head.appendChild(bar);

  // Kepala (tab) tetap di atas, isi panel di-scroll sendiri, tombol simpan tetap di bawah
  const body = document.createElement('div');
  body.id = 'editorBody';
  const foot = document.createElement('div');
  foot.id = 'editorFoot';

  const btns = {};
  const show = (key, expand) => {
    Object.entries(panes).forEach(([k, el]) => {
      el.style.display = k === key ? '' : 'none';
    });
    Object.entries(btns).forEach(([k, b]) => b.classList.toggle('active', k === key));
    aside.dataset.tab = key; // warna aksen panel mengikuti tab
    body.scrollTop = 0;
    if (expand) aside.classList.remove('collapsed');
  };

  [['frame', 'palette', 'Frame'], ['stickers', 'emoji_emotions', 'Stickers'], ['caption', 'edit_note', 'Caption']]
    .forEach(([key, icon, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'editor-tab';
      b.innerHTML = `<span class="material-symbols-outlined">${icon}</span><span>${label}</span>`;
      b.addEventListener('click', () => show(key, true));
      bar.appendChild(b);
      btns[key] = b;
    });

  // Tombol simpan cepat (hanya tampil di HP, lewat CSS)
  const quickSave = document.createElement('button');
  quickSave.type = 'button';
  quickSave.className = 'editor-quick-save';
  quickSave.title = 'Save Photo';
  quickSave.innerHTML = '<span class="material-symbols-outlined" style="font-size:20px;">download</span>';
  quickSave.addEventListener('click', () => {
    const saveBtn = document.getElementById('savePhotoBtn');
    if (saveBtn) saveBtn.click();
  });
  bar.appendChild(quickSave);

  handle.addEventListener('click', () => aside.classList.toggle('collapsed'));

  aside.insertBefore(head, aside.firstChild);
  Array.from(aside.children).forEach((el) => {
    if (el === head) return;
    if (el.tagName === 'DIV' && !el.children.length && !el.textContent.trim()) {
      el.remove(); // pengisi kosong bawaan HTML
      return;
    }
    if (el.id === 'savePhotoBtn' || el.id === 'skipEditBtnTop') foot.appendChild(el);
    else body.appendChild(el);
  });
  aside.appendChild(body);
  aside.appendChild(foot);

  editorTabsApi = { show };
  show('frame', false);
}
safeSetup(setupEditorTabs);

// ================= GAYA FOTO (PHOTO STYLE) =================
// Foto disusun ulang di editor sesuai gaya: Flat (strip lurus), Polaroid, Tilted (cetakan miring), Rounded.
function hexToRgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

// sizes: [{w, h}] ukuran tiap foto (lebar sama). Hasil: kartu, foto, dan putaran tiap cetakan
function computeStripLayout(styleId, sizes) {
  const targetW = sizes[0].w;
  let M = STRIP_FILE_BORDER;
  let gap = STRIP_FILE_GAP;
  let pad = 0;
  let padBottom = 0;
  let card = false;
  let radius = 0;
  let rots = [];
  switch (styleId) {
    case 'polaroid':
      M = 30; pad = 14; padBottom = 52; gap = 28; card = true;
      break;
    case 'tilted':
      M = 36; pad = 12; padBottom = 12; gap = 36; card = true;
      rots = [-0.038, 0.03, -0.024, 0.04];
      break;
    case 'rounded':
      M = 36; pad = 6; padBottom = 6; gap = 24; card = true; radius = 16;
      break;
    default:
      break;
  }
  const w = targetW + 2 * (M + pad);
  let y = M;
  const items = sizes.map((sz, i) => {
    const cardW = sz.w + 2 * pad;
    const cardH = pad + sz.h + padBottom;
    const it = {
      card: { x: M, y, w: cardW, h: cardH },
      photo: { x: M + pad, y: y + pad, w: sz.w, h: sz.h },
      rot: rots.length ? rots[i % rots.length] : 0,
      cardColor: card ? '#fffdf8' : null,
      radius,
    };
    y += cardH + gap;
    return it;
  });
  const contentBottom = y - gap;
  return { style: styleId, w, contentBottom, h: contentBottom + STRIP_BOTTOM_PADDING, items };
}

// Posisi foto dan kartu untuk hiasan per foto
function layoutRects(layout) {
  return layout.items.map((it) => ({
    x: it.photo.x, y: it.photo.y, w: it.photo.w, h: it.photo.h,
    cardX: it.card.x, cardY: it.card.y, cardW: it.card.w, cardH: it.card.h,
    cx: it.card.x + it.card.w / 2, cy: it.card.y + it.card.h / 2, rot: it.rot,
  }));
}

let stripLayoutCache = { key: '', layout: null };
function getStripLayout(styleId) {
  if (!galleryEntries.length) return null;
  const targetW = galleryEntries[0].canvas.width;
  const sizes = galleryEntries.map((e) => ({ w: targetW, h: Math.round(e.canvas.height * (targetW / e.canvas.width)) }));
  const key = `${styleId}|${sizes.map((z) => `${z.w}x${z.h}`).join(',')}`;
  if (stripLayoutCache.key !== key) stripLayoutCache = { key, layout: computeStripLayout(styleId, sizes) };
  return stripLayoutCache.layout;
}

// Menggambar kartu (dengan bayangan) dan foto; paint(i, x, y, w, h) mengisi foto ke-i
function drawStripPhotos(ctx, layout, paint) {
  layout.items.forEach((it, i) => {
    const cx = it.card.x + it.card.w / 2;
    const cy = it.card.y + it.card.h / 2;
    ctx.save();
    if (it.rot) {
      ctx.translate(cx, cy);
      ctx.rotate(it.rot);
      ctx.translate(-cx, -cy);
    }
    if (it.cardColor) {
      ctx.save();
      ctx.shadowColor = 'rgba(60,40,30,0.32)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 7;
      ctx.fillStyle = it.cardColor;
      rectPath(ctx, it.card.x, it.card.y, it.card.w, it.card.h, it.radius ? it.radius + 5 : 0);
      ctx.fill();
      ctx.restore();
    }
    const p = it.photo;
    ctx.save();
    if (it.radius) {
      rectPath(ctx, p.x, p.y, p.w, p.h, it.radius);
      ctx.clip();
    }
    paint(i, p.x, p.y, p.w, p.h);
    ctx.restore();
    if (it.cardColor) {
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 1;
      rectPath(ctx, p.x, p.y, p.w, p.h, it.radius);
      ctx.stroke();
    }
    ctx.restore();
  });
}

// Pratinjau kecil tiap gaya foto (dua foto tiruan di atas warna bingkai)
function renderPhotoStylePreviews() {
  const bar = document.getElementById('frameStyleBar');
  if (!bar) return;
  const base = currentBorderColor || '#ffffff';
  bar.querySelectorAll('canvas[data-photo]').forEach((c) => {
    const pctx = c.getContext('2d');
    pctx.clearRect(0, 0, c.width, c.height);
    pctx.fillStyle = base;
    pctx.fillRect(0, 0, c.width, c.height);
    const layout = computeStripLayout(c.dataset.photo, [{ w: 120, h: 90 }, { w: 120, h: 90 }]);
    const sc = Math.min(58 / layout.w, 58 / layout.contentBottom);
    pctx.save();
    pctx.translate((c.width - layout.w * sc) / 2, (c.height - layout.contentBottom * sc) / 2);
    pctx.scale(sc, sc);
    drawStripPhotos(pctx, layout, (i, x, y, w, h) => {
      pctx.fillStyle = i % 2 ? '#bcd0e0' : '#e4c9c4';
      pctx.fillRect(x, y, w, h);
    });
    pctx.restore();
  });
}

function redrawEditCanvas() {
  if (!currentEditCanvas) return;
  scheduleSessionSave();
  const editCanvas = document.getElementById("editCanvas");
  const eCtx = editCanvas.getContext("2d");
  const base = currentBorderColor || "#ffffff";

  // Susunan foto menurut gaya foto (Flat, Polaroid, Tilted, Rounded)
  const layout = getStripLayout(currentPhotoStyle);
  const baseW = layout ? layout.w : currentEditCanvas.width;
  const baseH = layout ? layout.h : currentEditCanvas.height;

  // Catatan panjang ditulis ke bawah (beberapa baris): tambah tinggi kanvas bila perlu
  const captionInput = document.querySelector('.typewriter-input');
  const captionText = captionInput ? captionInput.value.trim() : '';
  const captionLayout = captionText ? layoutCaption(eCtx, baseW, captionText) : null;
  const targetH = baseH + (captionLayout ? captionLayout.extra : 0);
  // Mengubah ukuran mengosongkan kanvas; semuanya digambar ulang di bawah
  if (editCanvas.width !== baseW) editCanvas.width = baseW;
  if (editCanvas.height !== targetH) editCanvas.height = targetH;
  const W = editCanvas.width;
  const H = editCanvas.height;

  eCtx.clearRect(0, 0, W, H);

  // Kertas: warna dasar, motif, lalu butiran dan renda di balik foto
  eCtx.fillStyle = base;
  eCtx.fillRect(0, 0, W, H);
  drawFramePattern(eCtx, W, H, base, currentFrameStyle, 1);
  drawFrameBehind(eCtx, W, H, base, frameDeco, currentFrameStyle, 1);

  // Foto (kartu, bayangan, dan putaran sesuai gaya)
  if (layout) {
    drawStripPhotos(eCtx, layout, (i, x, y, w, h) => {
      eCtx.drawImage(galleryEntries[i].canvas, x, y, w, h);
      if (frameDeco.dateStamp) drawDateStamp(eCtx, x, y, w, h, galleryEntries[i].time);
    });
  } else {
    eCtx.drawImage(currentEditCanvas, 0, 0);
  }

  // Catatan digambar sebelum hiasan agar pita tidak tertutup panel, dan sebelum stiker
  if (captionLayout) {
    drawCaption(eCtx, W, H, base, captionLayout, layout ? layout.items[0].card.x : STRIP_FILE_BORDER);
  }

  // Hiasan di atas foto dan catatan
  drawFrameFront(eCtx, W, H, base, frameDeco, layout ? layoutRects(layout) : [], currentFrameStyle, 1);

  eCtx.textAlign = "center";
  eCtx.textBaseline = "middle";
  placedStickers.forEach((sticker, i) => {
    drawSticker(eCtx, sticker);

    // Garis putus-putus penanda stiker terpilih (disembunyikan saat menyimpan)
    if (i === selectedStickerIndex) {
      const half = sticker.size * 0.6;
      eCtx.save();
      eCtx.strokeStyle = '#446279';
      eCtx.lineWidth = 3;
      eCtx.setLineDash([10, 8]);
      eCtx.strokeRect(sticker.x - half, sticker.y - half, half * 2, half * 2);
      eCtx.restore();
    }
  });

  updatePreviewTapes(base);
}

// Tampilan pratinjau: kertas terletak di meja (bukan keluar dari printer), dengan pita yang serasi dengan kertas
function setupPreviewLook() {
  const strip = document.getElementById('photoStrip');
  if (!strip || !strip.parentElement) return;
  const column = strip.parentElement;
  const first = column.firstElementChild;
  if (first && first !== strip) first.style.display = 'none'; // celah printer logam
  const after = strip.nextElementSibling;
  if (after && /attach_file/.test(after.textContent || '')) after.style.display = 'none'; // ikon klip datar
}

function updatePreviewTapes(base) {
  const tapes = document.querySelectorAll('#photoStrip .washi-tape');
  if (!tapes.length) return;
  const colors = frameTapes(currentFrameStyle, base);
  tapes.forEach((el, i) => {
    el.style.background = `repeating-linear-gradient(45deg, ${hexToRgba(colors[i % 2], 0.85)} 0 7px, rgba(255,255,255,0.5) 7px 14px)`;
    el.style.opacity = '1';
  });
}
safeSetup(setupPreviewLook);

// Live redraw on memory log typing
const memoryLogInput = document.querySelector('.typewriter-input');
if (memoryLogInput) {
  memoryLogInput.addEventListener('input', () => {
    redrawEditCanvas();
  });
}

let draggingStickerIndex = -1;
let dragOffsetX = 0;
let dragOffsetY = 0;

const editCanvasElement = document.getElementById("editCanvas");
const trashBin = document.getElementById("trashBin");

function getCanvasPointer(e) {
  const rect = editCanvasElement.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;

  // We use a fallback of 1 for object scale to avoid divide by zero if not rendered
  const scaleX = rect.width ? editCanvasElement.width / rect.width : 1;
  const scaleY = rect.height ? editCanvasElement.height / rect.height : 1;

  // When using object-contain, the canvas drawing buffer might be letterboxed inside the DOM element.
  // To be perfectly accurate we'd calculate the letterbox, but a simple scaling is usually sufficient
  // if the flex layout constrains the canvas tightly.
  // Let's calculate the real displayed size to account for object-contain:
  const canvasRatio = editCanvasElement.width / editCanvasElement.height;
  const rectRatio = rect.width / rect.height;

  let drawWidth = rect.width;
  let drawHeight = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (canvasRatio > rectRatio) {
    // Limited by width
    drawHeight = rect.width / canvasRatio;
    offsetY = (rect.height - drawHeight) / 2;
  } else {
    // Limited by height
    drawWidth = rect.height * canvasRatio;
    offsetX = (rect.width - drawWidth) / 2;
  }

  const trueScaleX = editCanvasElement.width / drawWidth;
  const trueScaleY = editCanvasElement.height / drawHeight;

  return {
    x: (clientX - rect.left - offsetX) * trueScaleX,
    y: (clientY - rect.top - offsetY) * trueScaleY,
    clientX,
    clientY
  };
}

editCanvasElement.addEventListener("mousedown", handleDragStart);
editCanvasElement.addEventListener("touchstart", handleDragStart, { passive: false });
window.addEventListener("mousemove", handleDragMove);
window.addEventListener("touchmove", handleDragMove, { passive: false });
window.addEventListener("mouseup", handleDragEnd);
window.addEventListener("touchend", handleDragEnd);

function handleDragStart(e) {
  if (appState !== "edit_photo") return;
  const ptr = getCanvasPointer(e);

  for (let i = placedStickers.length - 1; i >= 0; i--) {
    const s = placedStickers[i];
    const hitZone = s.size * 0.6;
    if (Math.abs(ptr.x - s.x) < hitZone && Math.abs(ptr.y - s.y) < hitZone) {
      draggingStickerIndex = i;
      setSelectedSticker(i);
      dragOffsetX = s.x - ptr.x;
      dragOffsetY = s.y - ptr.y;
      trashBin.classList.remove('opacity-70');
      trashBin.classList.add('opacity-100', 'scale-105');
      e.preventDefault();
      return;
    }
  }

  // Mengetuk area kosong membatalkan pilihan stiker
  if (selectedStickerIndex !== -1) setSelectedSticker(-1);
}

function handleDragMove(e) {
  if (draggingStickerIndex === -1) return;
  e.preventDefault();
  const ptr = getCanvasPointer(e);

  const s = placedStickers[draggingStickerIndex];
  s.x = ptr.x + dragOffsetX;
  s.y = ptr.y + dragOffsetY;

  const trashRect = trashBin.getBoundingClientRect();
  if (ptr.clientX >= trashRect.left && ptr.clientX <= trashRect.right &&
    ptr.clientY >= trashRect.top && ptr.clientY <= trashRect.bottom) {
    trashBin.classList.add('bg-error', 'text-white', 'border-error');
    trashBin.classList.remove('bg-error-container', 'text-on-error-container', 'border-error/50');
  } else {
    trashBin.classList.add('bg-error-container', 'text-on-error-container', 'border-error/50');
    trashBin.classList.remove('bg-error', 'text-white', 'border-error');
  }

  redrawEditCanvas();
}

function handleDragEnd(e) {
  if (draggingStickerIndex === -1) return;

  let clientX, clientY;
  if (e.changedTouches) {
    clientX = e.changedTouches[0].clientX;
    clientY = e.changedTouches[0].clientY;
  } else {
    clientX = e.clientX;
    clientY = e.clientY;
  }

  const trashRect = trashBin.getBoundingClientRect();
  if (clientX >= trashRect.left && clientX <= trashRect.right &&
    clientY >= trashRect.top && clientY <= trashRect.bottom) {
    placedStickers.splice(draggingStickerIndex, 1);
    selectedStickerIndex = -1;
    syncStickerColorUI();
    syncStickerControls();
    redrawEditCanvas();
  }

  draggingStickerIndex = -1;
  trashBin.classList.add('opacity-70', 'bg-error-container', 'text-on-error-container', 'border-error/50');
  trashBin.classList.remove('opacity-100', 'scale-105', 'bg-error', 'text-white', 'border-error');
}

window.onScreenChange = (screenId) => {
  sessionScreen = screenId; // untuk memulihkan layar ini saat refresh
  scheduleSessionSave();
  if (screenId !== 'app' && galleryPuzzleMode) {
    galleryPuzzleMode = false;
    galleryPuzzleQueue = [];
    document.getElementById('app').classList.remove('gallery-puzzle-mode');
    if (galleryPuzzleActionBtn) galleryPuzzleActionBtn.classList.remove('is-visible');
  }
  if (screenId === 'landingPage' || screenId === 'welcomeScreen') {
    appState = 'welcome';
    loopRunning = false;

    // Matikan kamera untuk menghemat resource dan mencegah freeze
    stopCameraStream();
  }
};

function finishEditAndReturn(save) {
  // Sembunyikan garis seleksi stiker agar tidak ikut tersimpan di gambar
  selectedStickerIndex = -1;
  if (save && currentEditCanvas) redrawEditCanvas();

  if (save && currentEditCanvas) {
    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = editCanvas.width;
    finalCanvas.height = editCanvas.height;

    const fCtx = finalCanvas.getContext("2d");
    fCtx.drawImage(editCanvas, 0, 0);

    const link = document.createElement("a");
    link.download = `scrapbook-photo-${Date.now()}.png`;
    link.href = finalCanvas.toDataURL("image/png");
    link.click();
  }

  placedStickers = [];
  currentEditCanvas = null;
  document.getElementById("editPhotoScreen").classList.add("hidden");

  // Kembali ke beranda
  document.getElementById("app").style.display = "none";
  document.getElementById("welcomeScreen").style.display = "flex";
  document.getElementById("welcomeScreen").classList.remove("hidden");

  resetEverything();
  appState = "welcome";
  sessionScreen = 'welcomeScreen';
  saveSessionState();
}

document.getElementById('savePhotoBtn').addEventListener('click', () => finishEditAndReturn(true));
// Ikon simpan di bar bawah (HP) sebelumnya hanya melewati tanpa menyimpan
document.getElementById('skipEditBtn').addEventListener('click', () => finishEditAndReturn(true));

// Label tombol simpan di editor (HTML masih memakai teks lama "Next: Assemble Puzzle")
const savePhotoLabel = document.querySelector('#savePhotoBtn span:first-child');
if (savePhotoLabel) savePhotoLabel.textContent = 'Save Photo';
const savePhotoIcon = document.querySelector('#savePhotoBtn .material-symbols-outlined');
if (savePhotoIcon) savePhotoIcon.textContent = 'download';

const skipEditBtnTop = document.getElementById('skipEditBtnTop');
if (skipEditBtnTop) {
  skipEditBtnTop.addEventListener('click', () => finishEditAndReturn(false));
}

const fullscreenBtn = document.getElementById('fullscreenBtn');
const fullscreenIcon = document.getElementById('fullscreenIcon');
if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
      });
    } else {
      document.exitFullscreen();
    }
  });
}
window.addEventListener('fullscreenchange', () => {
  if (fullscreenIcon) {
    fullscreenIcon.textContent = document.fullscreenElement ? 'fullscreen_exit' : 'fullscreen';
  }
});

// Removed beforeunload listener to prevent refresh freezing.


// ============================================================
// [MOBILE] BLOK TAMBAHAN UNTUK KEMUDAHAN DI HP
// ============================================================

// Menjalankan setup UI tambahan; jika gagal, bagian lain aplikasi tetap berjalan
function safeSetup(fn) {
  try {
    fn();
  } catch (err) {
    console.error('[PuzzleCam] gagal menyiapkan', fn.name, err);
  }
}

// Perbaikan CSS untuk layar sentuh (disuntikkan lewat JS, index.html tidak perlu diubah)
(function injectMobileStyles() {
  const style = document.createElement("style");
  style.id = "mobile-fixes";
  style.textContent = `
    /* 0. css/styles.css: .animate-page memakai animation "forwards" yang meninggalkan
          transform pada elemennya. Transform membuat anak ber-position:fixed (header,
          bar bawah, tempat sampah) ikut ter-scroll bersama konten, bukan menempel di layar. */
    .animate-page {
      animation-fill-mode: none !important;
    }
    /* css/styles.css memberi #stage tinggi 100vh, lebih tinggi dari area terlihat
       di browser HP (bar alamat). #app sudah 100dvh, jadi samakan. */
    #stage {
      height: 100dvh !important;
    }

    /* 1. Pilihan filter: di layar sentuh efek :hover menempel setelah diketuk dan
          menimpa gaya "terpilih" (bg-surface-dim lebih spesifik dari bg-on-surface-variant),
          sehingga filter yang sudah terpilih tampak belum terpilih. */
    .filter-btn.bg-on-surface-variant,
    .filter-btn.bg-on-surface-variant:hover {
      background-color: #504444 !important;
      color: #ffffff !important;
    }
    .filter-btn, .grid-btn, .layout-btn, .sticker-btn, .border-btn {
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    @media (hover: none) {
      .filter-btn:hover { transform: none !important; }
    }

    @media (max-width: 767px) {
      /* 2. Bar bawah lama di editor disembunyikan: tombol simpan kini ada di bar tab panel editor. */
      #editPhotoScreen > nav {
        display: none !important;
      }
    }

    /* 3. Tempat sampah dihapus dari tampilan: stiker dihapus lewat tombol "Delete sticker" di tab Stickers.
          Elemennya dipindah jauh keluar layar (bukan dihapus) supaya kode seret stiker tidak error. */
    #trashBin {
      left: -9999px !important;
      top: -9999px !important;
      right: auto !important;
      bottom: auto !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }

    /* 4. Panel editor v3: halaman buku catatan dengan tab berwarna, kertas bertekstur, dan bayangan berlapis */
    #editPhotoScreen aside.editor-sheet {
      --accent: #b9566e; --accent-ink: #ffffff; --tint: #fbe3e8; --paper: #fffdf8;
      position: relative; display: flex; flex-direction: column; overflow: hidden;
      background-color: var(--paper); background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .45  0 0 0 0 .33  0 0 0 0 .25  0 0 0 .07 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>");
      border: 1px solid #ecdfd5; border-radius: 22px;
      box-shadow: 0 1px 0 rgba(255, 255, 255, 0.95) inset, 0 2px 3px rgba(80, 55, 40, 0.06), 0 24px 44px -16px rgba(123, 84, 85, 0.3);
      font-family: 'Nunito Sans', sans-serif;
    }
    #editPhotoScreen aside.editor-sheet[data-tab="stickers"] { --accent: #4a78a3; --tint: #e0ecf7; }
    #editPhotoScreen aside.editor-sheet[data-tab="caption"] { --accent: #a87814; --tint: #fbf0c8; }

    #editorHead {
      position: relative; z-index: 6; padding: 10px 12px 0;
      background-color: #f2e8dd; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .45  0 0 0 0 .33  0 0 0 0 .25  0 0 0 .07 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>"); border-bottom: 1px solid #e8dacd;
    }
    #editorTabs { display: flex; align-items: flex-end; gap: 4px; }
    .editor-tab {
      position: relative; flex: 1; height: 40px; display: flex; align-items: center; justify-content: center; gap: 6px;
      border: none; border-radius: 12px 12px 0 0; background: transparent; color: #8d7773;
      font: 800 12px 'Nunito Sans', sans-serif; letter-spacing: 0.02em; cursor: pointer; touch-action: manipulation;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .editor-tab:nth-child(1) { --tc: #d9778f; }
    .editor-tab:nth-child(2) { --tc: #5b8fbf; }
    .editor-tab:nth-child(3) { --tc: #d19a1f; }
    .editor-tab .material-symbols-outlined { color: var(--tc); font-size: 18px; font-variation-settings: 'FILL' 0, 'wght' 500; }
    .editor-tab:hover { background: rgba(255, 255, 255, 0.55); }
    .editor-tab.active {
      height: 44px; margin-bottom: -1px; background: var(--paper); color: #5b4545;
      box-shadow: 0 -3px 8px rgba(80, 55, 40, 0.07);
    }
    .editor-tab.active::before {
      content: ''; position: absolute; top: 0; left: 12px; right: 12px; height: 3px; border-radius: 0 0 4px 4px; background: var(--tc);
    }
    .editor-tab.active .material-symbols-outlined { font-variation-settings: 'FILL' 1, 'wght' 500; }
    .editor-quick-save {
      display: none; flex: 0 0 38px; width: 38px; height: 38px; margin-bottom: 4px; border-radius: 9999px; border: none;
      background: #446279; color: #ffffff; align-items: center; justify-content: center; cursor: pointer;
      box-shadow: 0 3px 0 #34506a;
    }
    .sheet-handle { display: none; }

    /* Isi panel di-scroll sendiri; tab dan tombol simpan tetap di tempat */
    #editorBody {
      flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 22px 18px 10px;
      scrollbar-width: thin; scrollbar-color: #dcc8bf transparent;
      -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 20px), transparent 100%);
      mask-image: linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 20px), transparent 100%);
    }
    #editorBody::-webkit-scrollbar { width: 8px; }
    #editorBody::-webkit-scrollbar-track { background: transparent; }
    #editorBody::-webkit-scrollbar-thumb { background: #dcc8bf; border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
    #stickerPackBox { scrollbar-width: thin; scrollbar-color: #dcc8bf transparent; }
    #stickerPackBox::-webkit-scrollbar { width: 6px; }
    #stickerPackBox::-webkit-scrollbar-thumb { background: #dcc8bf; border-radius: 6px; }

    #editorBody > section {
      background: none !important; border: none !important; padding: 0 0 6px !important; box-shadow: none !important;
      border-radius: 0 !important; position: static;
    }
    #editorBody > section::before { display: none; }
    #editorBody > section > .absolute { display: none; }
    #editorBody > section > h2,
    #editorBody > section > label {
      display: flex; align-items: center; gap: 8px; margin: 0 0 16px;
      font: 700 24px/1 'Gaegu', 'Nanum Pen Script', cursive; color: var(--accent); text-shadow: 0 1px 0 #ffffff;
    }
    #editorBody > section > h2 .material-symbols-outlined { font-size: 22px; color: var(--accent); }
    #editorBody > section > h2::after,
    #editorBody > section > label::after {
      content: ''; flex: 1; height: 10px; background: var(--accent); opacity: 0.4;
      -webkit-mask: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='8'><path d='M0 4 Q6 0 12 4 T24 4' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'/></svg>") repeat-x center / 24px 8px; mask: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='8'><path d='M0 4 Q6 0 12 4 T24 4' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'/></svg>") repeat-x center / 24px 8px;
    }
    #editorBody > section > p { margin: 10px 0 0; font: italic 11px 'Nunito Sans', sans-serif; color: #b59d96; }

    #borderOptions .border-btn {
      border: 3px solid #ffffff !important; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.12), 0 3px 6px rgba(80, 55, 40, 0.16);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    #borderOptions .border-btn.border-primary {
      box-shadow: 0 0 0 2.5px var(--accent), 0 6px 12px rgba(80, 55, 40, 0.24) !important; transform: scale(1.07);
    }

    .pc-block { position: relative; margin-top: 24px; padding-top: 22px; }
    .pc-block::before {
      content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px;
      background: repeating-linear-gradient(90deg, #e6d5c9 0 7px, transparent 7px 13px);
    }
    .pc-title {
      display: flex; align-items: center; gap: 8px; margin: 0 0 12px;
      font: 800 11px 'Nunito Sans', sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #8d6f6a;
    }
    .pc-title .material-symbols-outlined {
      width: 24px; height: 24px; border-radius: 50%; background: var(--tint); color: var(--accent); font-size: 15px;
      display: inline-flex; align-items: center; justify-content: center; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.05);
    }
    .pc-hint { font: 400 11px 'Nunito Sans', sans-serif; letter-spacing: 0; text-transform: none; color: #a8928c; }
    .pc-sub { margin: 14px 0 8px; font: 800 10px 'Nunito Sans', sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #b59d96; }

    .pc-pill {
      height: 30px; padding: 0 13px; border-radius: 9999px; border: 1px solid #eadcd2;
      background: linear-gradient(#ffffff, #faf4ee); color: #5b4b4b; font: 800 11px 'Nunito Sans', sans-serif;
      cursor: pointer; touch-action: manipulation;
      box-shadow: 0 1px 0 #ffffff inset, 0 2px 4px rgba(80, 55, 40, 0.08);
      transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .pc-pill:hover { transform: translateY(-1px); border-color: var(--accent); color: var(--accent); }
    .pc-pill.on {
      background: var(--accent); border-color: var(--accent); color: var(--accent-ink);
      box-shadow: 0 1px 0 rgba(255, 255, 255, 0.35) inset, 0 5px 10px -3px var(--accent);
    }
    .pc-pill.on::before { content: '✓ '; font-weight: 900; }

    .pc-chip {
      position: relative; padding: 5px 5px 4px; border: 1px solid #f0e4da; border-radius: 14px; background: #ffffff;
      cursor: pointer; text-align: center; touch-action: manipulation;
      box-shadow: 0 2px 0 rgba(80, 55, 40, 0.05), 0 8px 14px -6px rgba(80, 55, 40, 0.18);
      transition: transform 0.18s ease, box-shadow 0.18s ease;
    }
    .pc-chip:nth-child(odd) { transform: rotate(-1.2deg); }
    .pc-chip:nth-child(even) { transform: rotate(1deg); }
    .pc-chip:hover { transform: translateY(-3px) rotate(0deg); box-shadow: 0 2px 0 rgba(80, 55, 40, 0.05), 0 14px 20px -8px rgba(80, 55, 40, 0.3); }
    .pc-chip canvas { width: 100%; aspect-ratio: 1 / 1; display: block; border-radius: 9px; border: 1px solid rgba(0, 0, 0, 0.08); }
    .pc-chip span { display: block; margin-top: 5px; font: 700 10px 'Nunito Sans', sans-serif; color: #6b5a5a; }
    .pc-chip.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent), 0 12px 18px -8px rgba(80, 55, 40, 0.3); transform: rotate(0deg) translateY(-1px); }
    .pc-chip.on span { color: var(--accent); }
    .pc-chip.on::after {
      content: '✓'; position: absolute; top: -7px; right: -7px; width: 19px; height: 19px; border-radius: 50%;
      background: var(--accent); color: var(--accent-ink); font: 800 11px/19px 'Nunito Sans', sans-serif; text-align: center;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.25);
    }

    .pc-cell {
      background: #ffffff; border: 1px solid #f0e4da; border-radius: 14px; box-shadow: 0 2px 0 rgba(80, 55, 40, 0.05), 0 6px 10px -6px rgba(80, 55, 40, 0.2);
      padding: 6px; display: flex; align-items: center; justify-content: center; aspect-ratio: 1 / 1;
      cursor: pointer; touch-action: manipulation; transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .pc-cell:hover { transform: translateY(-3px) rotate(-2deg); box-shadow: 0 2px 0 rgba(80, 55, 40, 0.05), 0 14px 18px -8px rgba(80, 55, 40, 0.3); }
    .pc-cell:active { transform: scale(0.94); }
    .pc-emoji { font-size: 22px; line-height: 1; padding: 3px; }

    .pc-swatch {
      width: 26px; height: 26px; border-radius: 9999px; border: 2px solid #ffffff; cursor: pointer; touch-action: manipulation;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.16), 0 2px 4px rgba(80, 55, 40, 0.15); transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    .pc-swatch:hover { transform: scale(1.12); }
    .pc-swatch.on { box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.16), 0 0 0 3px var(--accent); }
    .pc-colorpick {
      -webkit-appearance: none; appearance: none; width: 26px; height: 26px; padding: 0; border-radius: 9999px;
      border: 2px solid #ffffff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.18); overflow: hidden; background: none; cursor: pointer;
    }
    .pc-colorpick::-webkit-color-swatch-wrapper { padding: 0; }
    .pc-colorpick::-webkit-color-swatch { border: none; border-radius: 9999px; }
    .pc-colorpick::-moz-color-swatch { border: none; border-radius: 9999px; }

    .pc-slider-row { display: flex; align-items: center; gap: 12px; font: 800 11px 'Nunito Sans', sans-serif; color: #5b4b4b; }
    .pc-slider-row > span { flex: 0 0 48px; }
    .pc-range { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; height: 6px; border-radius: 9999px; background: #eadfd8; outline: none; }
    .pc-range::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none; width: 20px; height: 20px; border-radius: 50%;
      background: var(--accent); border: 3px solid #ffffff; box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3); cursor: pointer;
    }
    .pc-range::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--accent); border: 3px solid #ffffff; cursor: pointer; }
    .pc-range:disabled { opacity: 0.45; }
    .pc-danger {
      height: 32px; border-radius: 9999px; border: 1.5px dashed rgba(186, 26, 26, 0.45); background: #fff1ef; color: #93000a;
      font: 800 12px 'Nunito Sans', sans-serif; cursor: pointer; touch-action: manipulation; transition: background 0.15s ease;
    }
    .pc-danger:hover:not(:disabled) { background: #ffdad6; }
    .pc-danger:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Memory Log: teks harus terlihat jelas. Tailwind membuat input mewarisi warna body (krem terang), jadi dipaksa gelap. */
    #editorBody .typewriter-input {
      display: block; width: 100%; box-sizing: border-box; border: none !important; border-radius: 12px; padding: 7px 14px;
      color: #3b2f2f !important; -webkit-text-fill-color: #3b2f2f; caret-color: var(--accent);
      font: 700 16px/28px 'Courier Prime', 'Courier New', monospace;
      background-color: #fffaf0 !important;
      background-image: repeating-linear-gradient(transparent 0 27px, #ecdcc8 27px 28px) !important;
      box-shadow: inset 0 2px 5px rgba(80, 55, 40, 0.14), 0 1px 0 #ffffff; outline: none !important;
    }
    #editorBody .typewriter-input::placeholder { color: #b8a79e; font-weight: 400; }
    #editorBody .typewriter-input:focus { box-shadow: inset 0 2px 5px rgba(80, 55, 40, 0.14), 0 0 0 3px var(--tint), 0 0 0 4px var(--accent); }
    .pc-counter { margin-top: 6px; text-align: right; font: 800 10px 'Nunito Sans', sans-serif; color: #b59d96; }

    /* Tombol simpan tetap di bawah panel, terasa seperti tombol yang bisa ditekan */
    #editorFoot {
      position: relative; padding: 12px 18px 16px; display: flex; flex-direction: column; gap: 6px; align-items: stretch;
      border-top: 1.5px dashed #eadbd0; background-color: var(--paper);
    }
    #editorFoot #savePhotoBtn {
      width: 100%; margin: 0; padding: 13px 16px; border-radius: 14px; background: #446279; color: #ffffff;
      display: flex; align-items: center; justify-content: center; gap: 10px; font: 700 14px 'Courier Prime', monospace;
      box-shadow: 0 4px 0 #34506a, 0 12px 18px -6px rgba(52, 80, 106, 0.5); transition: transform 0.12s ease, box-shadow 0.12s ease;
    }
    #editorFoot #savePhotoBtn:hover { transform: translateY(-1px); }
    #editorFoot #savePhotoBtn:active { transform: translateY(3px); box-shadow: 0 1px 0 #34506a, 0 4px 8px -4px rgba(52, 80, 106, 0.5); }
    #editorFoot #skipEditBtnTop {
      margin: 0; padding: 6px; background: none; border: none; color: #9a8480; font: 800 12px 'Nunito Sans', sans-serif; cursor: pointer;
    }
    #editorFoot #skipEditBtnTop:hover { color: var(--accent); text-decoration: underline; }

    @media (min-width: 768px) {
      #editPhotoScreen aside.editor-sheet { max-height: calc(100vh - 150px); align-self: flex-start; }
    }
    @media (max-width: 767px) {
      /* Di HP panel menjadi lembar di bawah layar agar foto tetap terlihat saat mengedit */
      #editPhotoScreen aside.editor-sheet {
        position: fixed; left: 0; right: 0; bottom: 0; z-index: 160; width: 100%; max-height: 52vh;
        border-radius: 22px 22px 0 0; border-bottom: none; box-shadow: 0 -12px 34px rgba(60, 40, 30, 0.22);
        padding-bottom: env(safe-area-inset-bottom, 0px);
      }
      #editPhotoScreen aside.editor-sheet.collapsed { max-height: none; }
      #editPhotoScreen aside.editor-sheet.collapsed #editorBody,
      #editPhotoScreen aside.editor-sheet.collapsed #editorFoot { display: none; }
      .sheet-handle {
        display: block; box-sizing: content-box; width: 56px; height: 5px; padding: 8px 0; margin: 0 auto;
        background-color: #d9c4bd; background-clip: content-box; cursor: pointer;
      }
      #editorHead { padding-top: 0; }
      .editor-quick-save { display: flex; }
      #editorFoot { flex-direction: row; align-items: center; padding: 10px 14px 12px; }
      #editorFoot #savePhotoBtn { flex: 1; padding: 11px 12px; font-size: 13px; }
      #editorFoot #skipEditBtnTop { flex: 0 0 auto; }
      #editPhotoScreen main { padding-bottom: 58vh !important; }
    }

    /* 5. Kanvas editor: sentuhan di area kosong tetap bisa men-scroll halaman */
    #editCanvas { touch-action: pan-y !important; }

    /* 8. Pratinjau foto: kertas di atas meja dengan bayangan berlapis, tanpa bingkai putih ganda */
    #editPhotoScreen #photoStrip { border: 0 !important; background: transparent !important; box-shadow: none !important; }
    #editPhotoScreen #photoStrip > .flex { padding: 0 !important; }
    #editPhotoScreen #editCanvas {
      border-radius: 2px;
      box-shadow: 0 1px 1px rgba(60, 40, 30, 0.18), 0 6px 10px rgba(60, 40, 30, 0.14), 0 22px 34px rgba(60, 40, 30, 0.18);
    }

    /* A consistent editorial finish for the dynamically-built guide and editor UI. */
    #rulesScreen {
      background: rgba(37, 31, 24, 0.74) !important;
      backdrop-filter: blur(5px) !important;
      -webkit-backdrop-filter: blur(5px) !important;
    }
    #rulesCard {
      border-color: rgba(108, 78, 50, 0.25) !important;
      border-radius: 4px 4px 4px 16px !important;
      background-color: #f7efdf !important;
      background-image:
        repeating-linear-gradient(0deg, transparent 0 31px, rgba(143, 111, 76, 0.08) 31px 32px),
        linear-gradient(120deg, #fffdf6, #eee1cb) !important;
      box-shadow: 0 24px 70px rgba(22, 16, 11, 0.38) !important;
    }
    #rulesTitle {
      color: #573d2d !important;
      font: italic 500 26px 'Cormorant Garamond', Georgia, serif !important;
    }
    #rulesCloseX {
      border-radius: 2px !important;
      background: #e7dcc8 !important;
    }
    #editPhotoScreen aside.editor-sheet {
      --paper: #fbf7ed;
      border-color: rgba(93, 70, 50, 0.24);
      border-radius: 4px 4px 4px 16px;
      box-shadow: 0 3px 0 rgba(84, 61, 43, 0.08), 0 18px 38px rgba(65, 45, 30, 0.18);
    }
    #editorHead {
      background-color: #f1e7d4;
      background-image: repeating-linear-gradient(0deg, rgba(91, 63, 42, 0.025) 0 1px, transparent 1px 5px);
    }
    .editor-tab {
      border-radius: 2px 2px 0 0;
      font-family: 'Courier Prime', monospace;
      letter-spacing: 0.04em;
    }
    .editor-tab.active {
      box-shadow: 0 -2px 0 var(--tc);
    }
    #editorFoot {
      border-top: 1px dashed rgba(93, 70, 50, 0.28);
      background-color: var(--paper);
    }
    #editorFoot #savePhotoBtn,
    .editor-quick-save {
      border-radius: 2px;
      background: #536f78;
    }
    #editPhotoScreen .pc-chip,
    #editPhotoScreen .pc-cell {
      border-radius: 3px;
    }
    @media (max-width: 767px) {
      #editPhotoScreen aside.editor-sheet {
        border-radius: 14px 14px 0 0;
      }
    }
  `;
  document.head.appendChild(style);
})();

// iPhone: video harus inline dan muted agar play() tidak ditolak
videoEl.setAttribute("playsinline", "");
videoEl.muted = true;

// Haluskan gerakan jari agar kepingan tidak bergetar
const smoothState = {};
function smoothPoint(key, p, active, alpha = 0.45) {
  const s = smoothState[key];
  if (!active || !s) {
    smoothState[key] = { x: p.x, y: p.y };
    return p;
  }
  s.x += (p.x - s.x) * alpha;
  s.y += (p.y - s.y) * alpha;
  return { x: s.x, y: s.y };
}

// Konversi koordinat layar <-> koordinat kanvas (cover / contain / fill)
function getCanvasFit() {
  const r = canvas.getBoundingClientRect();
  const sx = r.width / canvas.width;
  const sy = r.height / canvas.height;
  const fit = getComputedStyle(canvas).objectFit;
  if (fit !== "cover" && fit !== "contain") {
    return { r, scaleX: sx, scaleY: sy, offX: 0, offY: 0 };
  }
  const scale = fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
  return {
    r,
    scaleX: scale,
    scaleY: scale,
    offX: (r.width - canvas.width * scale) / 2,
    offY: (r.height - canvas.height * scale) / 2,
  };
}

function clientToCanvas(e) {
  const f = getCanvasFit();
  return {
    x: (e.clientX - f.r.left - f.offX) / f.scaleX,
    y: (e.clientY - f.r.top - f.offY) / f.scaleY,
  };
}

// Bagian kanvas yang benar-benar terlihat di layar (koordinat kanvas)
function getVisibleCanvasRect() {
  const f = getCanvasFit();
  const x0 = Math.max(0, -f.offX / f.scaleX);
  const y0 = Math.max(0, -f.offY / f.scaleY);
  const x1 = Math.min(canvas.width, (f.r.width - f.offX) / f.scaleX);
  const y1 = Math.min(canvas.height, (f.r.height - f.offY) / f.scaleY);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Geser kepingan dengan jari (atau mouse). Memakai ulang handleDragForHand(),
// jadi snap & tukar kepingan tetap sama seperti gestur tangan.
function pointerInCanvas(e) {
  const r = canvas.getBoundingClientRect();
  return (
    e.clientX >= r.left && e.clientX <= r.right &&
    e.clientY >= r.top && e.clientY <= r.bottom
  );
}

window.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || appState !== "puzzle" || shatter.active || isTutorialOpen()) return;
  if (e.target.closest?.("button, a, input, select, textarea")) return;
  if (!pointerInCanvas(e)) return;
  handleDragForHand("touch", true, clientToCanvas(e));
});

window.addEventListener("pointermove", (e) => {
  if (!e.isPrimary || drag.activeHand !== "touch") return;
  handleDragForHand("touch", true, clientToCanvas(e));
});

function endTouchDrag(e) {
  if (!e.isPrimary || drag.activeHand !== "touch") return;
  handleDragForHand("touch", false, clientToCanvas(e));
}
window.addEventListener("pointerup", endTouchDrag);
window.addEventListener("pointercancel", endTouchDrag);

// Ambil foto dengan tombol: bingkai tetap di tengah area yang terlihat
function startTapCapture() {
  if (appState !== "tracking" || isStripFull()) return;
  const v = getVisibleCanvasRect();
  const aspectRatio = TAP_CAPTURE_ASPECT_RATIOS[tapCaptureRatio];
  let w = v.w * 0.8;
  let h = w / aspectRatio;
  if (h > v.h * 0.8) {
    h = v.h * 0.8;
    w = h * aspectRatio;
  }
  startCountdown({
    x: v.x + (v.w - w) / 2,
    y: v.y + (v.h - h) / 2,
    width: w,
    height: h,
  });
}

// Layar tetap menyala selama bermain
let wakeLock = null;
async function keepScreenAwake() {
  try {
    if (!("wakeLock" in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch (_) {
    /* tidak didukung atau ditolak: abaikan */
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && loopRunning) keepScreenAwake();
});

// Tombol mengambang (dibuat lewat JS, hanya di HP)
const mobileBtns = {};

function makeMobileBtn(label, position, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.style.cssText =
    "position:fixed;z-index:9000;display:none;padding:14px 26px;" +
    "border-radius:9999px;border:2px dashed rgba(255,255,255,.55);" +
    "background:#446279;color:#fff;font:700 16px 'Nunito Sans',sans-serif;" +
    "box-shadow:0 6px 18px rgba(0,0,0,.35);touch-action:manipulation;" +
    "bottom:calc(env(safe-area-inset-bottom,0px) + 24px);" +
    position;
  b.addEventListener("click", onClick);
  document.body.appendChild(b);
  return b;
}

function showBtn(b, on) {
  if (!b) return;
  b.style.display = on ? (b.dataset.visibleDisplay || "block") : "none";
}

function updateMobileButtons() {
  const ready = loopRunning && !!handLandmarker && !isTutorialOpen();
  showBtn(mobileBtns.capture, ready && appState === "tracking" && !isStripFull());
  showBtn(mobileBtns.save, ready && !galleryPuzzleMode && appState === "puzzle" && puzzle.solved);
  showBtn(mobileBtns.redo, ready && !galleryPuzzleMode && appState === "puzzle");
  const cameraActive = ready && appState === "tracking" && !galleryPuzzleMode;
  if (cameraMobileControls) cameraMobileControls.hidden = !IS_MOBILE || !cameraActive;
  if (cameraFilterPanel) cameraFilterPanel.hidden = !IS_MOBILE || !cameraActive;
  if (cameraFilterRail) cameraFilterRail.hidden = !cameraFilterExpanded;
  if (cameraSettingsBtn && IS_MOBILE) {
    cameraSettingsBtn.style.display = cameraActive && !cameraSwitchInProgress ? "inline-flex" : "none";
  }
  if (!cameraActive) closeCameraSettings();
  if (cameraActive) updateCameraFilterPreviews();
  if (cameraCompositionGuide) {
    cameraCompositionGuide.hidden =
      !IS_MOBILE || !cameraActive || cameraGuideMode === "off";
  }
  document.getElementById("app")?.classList.toggle("camera-puzzle-active", !cameraActive);
  if (cameraFlipBtn && IS_MOBILE) {
    cameraFlipBtn.style.display =
      cameraActive && !cameraSwitchInProgress ? "grid" : "none";
  }
  if (cameraFlashBtn && IS_MOBILE && !cameraFlashBtn.hidden) {
    cameraFlashBtn.style.display = cameraActive && !cameraSwitchInProgress ? "inline-flex" : "none";
  }
}

function updateMobileGallery() {
  if (!galleryStrip) return;
  galleryStrip.style.display = IS_MOBILE ? "none" : "";
}

// Dipanggil dari boot(). Aman dipanggil berulang.
let mobileUIReady = false;
function setupMobileUI() {
  keepScreenAwake();
  if (mobileUIReady) return;
  mobileUIReady = true;

  canvas.style.touchAction = "none"; // cegah layar ikut ter-scroll saat menggeser
  document.documentElement.style.overscrollBehavior = "none"; // cegah pull-to-refresh
  document.body.style.overscrollBehavior = "none";

  if (!IS_MOBILE) return;

  // Tampilkan seluruh frame kamera agar semua kepingan terjangkau jari.
  // Kalau ingin layar penuh (tepi terpotong), ganti jadi "cover".
  canvas.style.objectFit = "contain";

  mobileBtns.capture = document.getElementById("cameraCaptureBtn");
  if (mobileBtns.capture) {
    mobileBtns.capture.dataset.visibleDisplay = "grid";
    mobileBtns.capture.addEventListener("click", startTapCapture);
  }
  const center = "left:50%;transform:translateX(-50%);";
  mobileBtns.save = makeMobileBtn("Simpan", center, () => handleFistReset());
  // Dinaikkan agar tidak menutupi #progressBadge ("x / 9 pieces placed") di kiri bawah
  mobileBtns.redo = makeMobileBtn(
    "Ulang",
    "left:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 72px);background:#7b5455;",
    () => resetPuzzleOnly()
  );

  updateMobileGallery();

  setInterval(() => {
    updateMobileButtons();
    updateMobileGallery();
  }, 150);
}

// Pulihkan layar terakhir (setelah refresh) saat semua bagian aplikasi sudah siap
restoreSession().catch((err) => console.error('[PuzzleCam] restoreSession', err));
// ============ CROP FOTO GALERI ============
;(() => {
  const RATIOS = [['Free', 0], ['Original', -1], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];
  const MIN = 0.08; // ukuran crop terkecil (bagian dari foto)
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  function loadImage(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function exportCrop(img, box, name) {
    const sw = box.w * img.naturalWidth;
    const sh = box.h * img.naturalHeight;
    const scale = Math.min(1, 1280 / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    canvas.getContext('2d').drawImage(img, box.x * img.naturalWidth, box.y * img.naturalHeight, sw, sh, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(
      (blob) => resolve(blob && new File([blob], name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })),
      'image/jpeg', 0.95));
  }

  // Menghasilkan File hasil crop, atau null jika dibatalkan
  function cropOne(file, { img, url }, label) {
    return new Promise((resolve) => {
      const root = document.createElement('div');
      root.className = 'crop-screen';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', 'Crop your photo');
      root.innerHTML = `
        <div class="crop-card">
          <p class="crop-eyebrow">PHOTO ${label}</p>
          <h2>Crop your photo</h2>
          <p class="crop-hint">Drag the box or its corners.</p>
          <div class="crop-stage">
            <div class="crop-frame">
              <img alt="Photo to crop" draggable="false">
              <div class="crop-box" tabindex="0" aria-label="Crop area, move with arrow keys">
                <i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i>
              </div>
            </div>
          </div>
          <div class="crop-ratios">${RATIOS.map(([t], i) => `<button type="button" data-r="${i}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
          <div class="crop-actions">
            <button type="button" data-a="cancel">Cancel</button>
            <button type="button" data-a="ok" class="is-primary">Use this crop</button>
          </div>
        </div>`;
      const frame = root.querySelector('.crop-frame');
      const boxEl = root.querySelector('.crop-box');
      root.querySelector('img').src = url;
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      let ratio = 0;
      let box = { x: 0, y: 0, w: 1, h: 1 };
      let drag = null;

      const draw = () => Object.assign(boxEl.style, {
        left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%',
      });
      const fit = () => { // crop terbesar di tengah sesuai rasio
        const r = ratio || W / H;
        const w = Math.min(1, (r * H) / W);
        const h = (w * W) / (r * H);
        box = { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
        draw();
      };
      const move = (x, y) => {
        box.x = clamp(x, 0, 1 - box.w);
        box.y = clamp(y, 0, 1 - box.h);
        draw();
      };

      boxEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        boxEl.setPointerCapture(e.pointerId);
        drag = { handle: e.target.dataset.h, px: e.clientX, py: e.clientY, start: { ...box } };
      });
      boxEl.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const rect = frame.getBoundingClientRect();
        const dx = (e.clientX - drag.px) / rect.width;
        const dy = (e.clientY - drag.py) / rect.height;
        const s = drag.start;
        if (!drag.handle) return move(s.x + dx, s.y + dy);
        const left = drag.handle.includes('w');
        const top = drag.handle.includes('n');
        const ax = left ? s.x + s.w : s.x; // sudut seberang tetap diam
        const ay = top ? s.y + s.h : s.y;
        const maxW = left ? ax : 1 - ax;
        const maxH = top ? ay : 1 - ay;
        let w = clamp(s.w + (left ? -dx : dx), MIN, maxW);
        let h = clamp(s.h + (top ? -dy : dy), MIN, maxH);
        if (ratio) {
          const k = W / (ratio * H); // h = w * k
          w = Math.min(w, maxH / k);
          h = w * k;
        }
        box = { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
        draw();
      });
      const stop = () => { drag = null; };
      boxEl.addEventListener('pointerup', stop);
      boxEl.addEventListener('pointercancel', stop);

      const close = (result) => { root.remove(); URL.revokeObjectURL(url); resolve(result); };
      root.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
        if (e.key === 'Escape') close(null);
        else if (step) { e.preventDefault(); move(box.x + step[0], box.y + step[1]); }
      });
      root.addEventListener('click', async (e) => {
        const button = e.target.closest('button');
        if (!button) return;
        if (button.dataset.r !== undefined) {
          const value = RATIOS[button.dataset.r][1];
          ratio = value === -1 ? W / H : value;
          root.querySelectorAll('[data-r]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
          fit();
        } else if (button.dataset.a === 'cancel') close(null);
        else close((await exportCrop(img, box, file.name)) || file);
      });

      document.body.appendChild(root);
      draw();
      boxEl.focus();
    });
  }

  window.cropGalleryFiles = async (files) => {
    const results = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const loaded = file.type.startsWith('image/') && await loadImage(file);
      if (!loaded) { results.push(file); continue; } // ditangani oleh pesan error yang sudah ada
      const cropped = await cropOne(file, loaded, `${i + 1} / ${files.length}`);
      if (!cropped) return null;
      results.push(cropped);
    }
    return results;
  };
})();