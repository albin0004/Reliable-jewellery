document.addEventListener('DOMContentLoaded', () => {

  // --- Strict Exact Decimal Precision Helpers (Across All Tabs & Narration) ---
  function cleanFloat(num) {
    if (num === '' || num === null || num === undefined || isNaN(num)) return 0;
    const n = parseFloat(num);
    if (isNaN(n)) return 0;
    // toPrecision(12) cleanly strips IEEE-754 binary floating point noise while keeping exact decimal precision
    const cleaned = parseFloat(n.toPrecision(12));
    return Math.abs(cleaned) === 0 ? 0 : cleaned;
  }

  function formatExact(num) {
    if (num === '' || num === null || num === undefined || isNaN(num)) return '';
    const cleaned = cleanFloat(num);
    return String(cleaned);
  }

  function roundTwo(num) {
    return cleanFloat(num);
  }

  function formatTwoDecimals(num) {
    return formatExact(num);
  }

  function parseSafeNum(val) {
    if (val === '' || val === null || val === undefined || isNaN(val)) return 0;
    return cleanFloat(val);
  }

  // --- Default Initial Tab Configurations & Definitions ---
  // Group A: Tabs 1 to 5 (Metal / Loss Calculation - Exact Decimal Precision)
  // Group B: Tabs 6 to 8 (Order & Weight Tracking - Exact Decimal Precision)
  // Group C: Tabs 9 & 10 (DROM / Deduction - Exact Decimal Precision)
  const DEFAULT_TABS_CONFIG = [
    { id: 'tab1', num: 1, group: 'A', defaultName: 'Tab 1' },
    { id: 'tab2', num: 2, group: 'A', defaultName: 'Tab 2' },
    { id: 'tab3', num: 3, group: 'A', defaultName: 'Tab 3' },
    { id: 'tab4', num: 4, group: 'A', defaultName: 'Tab 4' },
    { id: 'tab5', num: 5, group: 'A', defaultName: 'Tab 5' },
    { id: 'tab6', num: 6, group: 'B', defaultName: 'Tab 6' },
    { id: 'tab7', num: 7, group: 'B', defaultName: 'Tab 7' },
    { id: 'tab8', num: 8, group: 'B', defaultName: 'Tab 8' },
    { id: 'tab9', num: 9, group: 'C', defaultName: 'DROM' },
    { id: 'tab10', num: 10, group: 'C', defaultName: 'Tab 10' },
  ];

  // Dynamic Tabs Registry
  let tabsConfig = JSON.parse(JSON.stringify(DEFAULT_TABS_CONFIG));

  // Storage Keys
  const STORAGE_KEYS = {
    TABS_CONFIG: 'narration_tabs_config_v9',
    ROWS_DATA: 'narration_reconciliation_rows_v9',
    PHYSICAL_STOCK: 'narration_physical_stock_v9',
    REFERENCE_NO: 'narration_reference_no_v9',
    DOC_DATE: 'narration_doc_date_v9',
    TABS_META: 'narration_tabs_meta_v9',
    TABS_DATA: 'narration_tabs_data_v9',
    RESERVED_SHADES: 'narration_reserved_shades_v9',
    GROUP_A_BACKUPS: 'narration_group_a_backups_v1',
    ITEM_PHOTOS: 'narration_item_photos_v1',
    DIFFERENCE_SHEET: 'narration_difference_sheet_v1',
    // Fallback legacy keys
    LEGACY_ROWS_V8: 'narration_reconciliation_rows_v8',
    LEGACY_META_V8: 'narration_tabs_meta_v8',
    LEGACY_DATA_V8: 'narration_tabs_data_v8',
    LEGACY_STOCK_V8: 'narration_physical_stock_v8',
    LEGACY_REF_V8: 'narration_reference_no_v8',
    LEGACY_DATE_V8: 'narration_doc_date_v8',
    LEGACY_ROWS_V7: 'narration_reconciliation_rows_v7'
  };

  // --- Global Application State ---
  let currentView = 'narration'; // 'narration' or sub-tab ID
  let draggedNarrationTabId = null;
  let draggedSubTabRowIndex = null;
  let lastSelectedNarrationRow = null;
  let lastSelectedSubTabRow = null;
  let lastSelectedBackupRow = null;

  const state = {
    narration: {
      physicalStock: '',
      referenceNo: '',
      docDate: new Date().toISOString().split('T')[0],
      rows11Plus: [] // Manual rows after reserved tab rows
    },
    tabsConfig: tabsConfig,
    tabsMeta: {}, // { [tabId]: { name: string, date: string, group: string } }
    tabsData: {}  // { [tabId]: [ { col1, col2, col3, col4 } ] }
  };

  function isSafePropKey(key) {
    return typeof key === 'string' &&
      key.length > 0 &&
      key.length <= 80 &&
      key !== '__proto__' &&
      key !== 'constructor' &&
      key !== 'prototype' &&
      /^[a-zA-Z0-9_-]+$/.test(key);
  }

  function setSafeProp(obj, key, value) {
    if (!obj || typeof obj !== 'object' || !isSafePropKey(key)) return;
    Object.defineProperty(obj, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }

  function getSafeProp(obj, key) {
    if (!obj || typeof obj !== 'object' || !isSafePropKey(key)) return undefined;
    return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
  }

  function deleteSafeProp(obj, key) {
    if (!obj || typeof obj !== 'object' || !isSafePropKey(key)) return;
    Reflect.deleteProperty(obj, key);
  }

  // Initialize Default Tab State
  function initDefaultTabsState() {
    tabsConfig.forEach(cfg => {
      if (!getSafeProp(state.tabsMeta, cfg.id)) {
        setSafeProp(state.tabsMeta, cfg.id, {
          name: cfg.defaultName,
          date: new Date().toISOString().split('T')[0],
          group: cfg.group
        });
      }
      if (!getSafeProp(state.tabsData, cfg.id)) {
        setSafeProp(state.tabsData, cfg.id, [
          { col1: '', col2: '', col3: '', col4: '' },
          { col1: '', col2: '', col3: '', col4: '' },
          { col1: '', col2: '', col3: '', col4: '' }
        ]);
      }
    });
  }
  initDefaultTabsState();

  // --- DOM Elements ---
  // Narration View Elements
  const narrationView = document.getElementById('narrationView');
  const tableBody = document.getElementById('tableBody');
  const addRowBtn = document.getElementById('addRowBtn');
  const addBottomRowBtn = document.getElementById('addBottomRowBtn');
  const resetTableBtn = document.getElementById('resetTableBtn');
  const narrationUndoBtn = document.getElementById('narrationUndoBtn');
  const openAddTabModalBtn = document.getElementById('openAddTabModalBtn');
  const onHandStockVal = document.getElementById('onHandStockVal');
  const physicalStockInput = document.getElementById('physicalStockInput');
  const differenceVal = document.getElementById('differenceVal');
  const referenceInput = document.getElementById('referenceInput');
  const docDateInput = document.getElementById('docDateInput');

  // Subtab View Elements
  const subTabContentArea = document.getElementById('subTabContentArea');
  const subTabBackBtn = document.getElementById('subTabBackBtn');
  const subTabTitleDisplay = document.getElementById('subTabTitleDisplay');
  const subTabGroupBadge = document.getElementById('subTabGroupBadge');
  const editTabNameBtn = document.getElementById('editTabNameBtn');
  const subTabTitleInput = document.getElementById('subTabTitleInput');
  const subTabDateInput = document.getElementById('subTabDateInput');
  const subTabUndoBtn = document.getElementById('subTabUndoBtn');
  const subTabCopyBtn = document.getElementById('subTabCopyBtn');
  const subTabPasteBtn = document.getElementById('subTabPasteBtn');
  const subTabAddRowBtn = document.getElementById('subTabAddRowBtn');
  const subTabSaveBackupBtn = document.getElementById('subTabSaveBackupBtn');
  const subTabBottomAddRowBtn = document.getElementById('subTabBottomAddRowBtn');
  const subTabResetBtn = document.getElementById('subTabResetBtn');
  const subTabDeleteTabBtn = document.getElementById('subTabDeleteTabBtn');
  const subTabMetricsArea = document.getElementById('subTabMetricsArea');
  const subTabTable = document.getElementById('subTabTable');
  const subTabTableHead = document.getElementById('subTabTableHead');
  const subTabTableBody = document.getElementById('subTabTableBody');
  const subTabTableFoot = document.getElementById('subTabTableFoot');

  // Group A Item Photo Upload, Camera Capture, Crop & Hover Preview Elements
  const itemPhotoFileInput = document.getElementById('itemPhotoFileInput');
  const photoHoverPreview = document.getElementById('photoHoverPreview');
  const photoHoverPreviewImg = document.getElementById('photoHoverPreviewImg');
  const photoHoverPreviewCaption = document.getElementById('photoHoverPreviewCaption');

  const photoSourceModal = document.getElementById('photoSourceModal');
  const chooseUploadPhotoBtn = document.getElementById('chooseUploadPhotoBtn');
  const chooseCameraPhotoBtn = document.getElementById('chooseCameraPhotoBtn');
  const cancelPhotoSourceBtn = document.getElementById('cancelPhotoSourceBtn');

  const cameraCaptureModal = document.getElementById('cameraCaptureModal');
  const cameraDeviceSelect = document.getElementById('cameraDeviceSelect');
  const cameraVideoPreview = document.getElementById('cameraVideoPreview');
  const cameraCapturedPreview = document.getElementById('cameraCapturedPreview');
  const cameraSnapCanvas = document.getElementById('cameraSnapCanvas');
  const cameraErrorBox = document.getElementById('cameraErrorBox');
  const cameraErrorText = document.getElementById('cameraErrorText');
  const cameraFallbackUploadBtn = document.getElementById('cameraFallbackUploadBtn');
  const cancelCameraCaptureBtn = document.getElementById('cancelCameraCaptureBtn');
  const cameraLiveControls = document.getElementById('cameraLiveControls');
  const cameraSnapBtn = document.getElementById('cameraSnapBtn');
  const cameraReviewControls = document.getElementById('cameraReviewControls');
  const cameraRetakeBtn = document.getElementById('cameraRetakeBtn');
  const cameraCopyBtn = document.getElementById('cameraCopyBtn');
  const cameraUseCropBtn = document.getElementById('cameraUseCropBtn');

  const photoCropModal = document.getElementById('photoCropModal');
  const photoCropImage = document.getElementById('photoCropImage');
  const cancelPhotoCropBtn = document.getElementById('cancelPhotoCropBtn');
  const cropCopyBtn = document.getElementById('cropCopyBtn');
  const savePhotoCropBtn = document.getElementById('savePhotoCropBtn');
  const cropRotateLeftBtn = document.getElementById('cropRotateLeftBtn');
  const cropRotateRightBtn = document.getElementById('cropRotateRightBtn');
  const cropZoomInBtn = document.getElementById('cropZoomInBtn');
  const cropZoomOutBtn = document.getElementById('cropZoomOutBtn');
  const cropFlipHBtn = document.getElementById('cropFlipHBtn');
  const cropFlipVBtn = document.getElementById('cropFlipVBtn');
  const cropResetBtn = document.getElementById('cropResetBtn');

  // Photo Store, Camera & Cropper State
  let itemPhotosCache = {};
  try {
    const savedPhotos = localStorage.getItem(STORAGE_KEYS.ITEM_PHOTOS);
    if (savedPhotos) {
      itemPhotosCache = JSON.parse(savedPhotos) || {};
    }
  } catch (e) {
    itemPhotosCache = {};
  }
  let firebasePhotosRef = null;
  let activeCropper = null;
  let cropScaleX = 1;
  let cropScaleY = 1;
  let pendingPhotoTarget = null; // { tabId, rowIndex }
  let pendingRawPhotoDataUrl = '';
  let activeCameraStream = null;
  let capturedCameraDataUrl = '';

  function persistItemPhotosToStorage() {
    try {
      localStorage.setItem(STORAGE_KEYS.ITEM_PHOTOS, JSON.stringify(itemPhotosCache));
    } catch (e) {
      console.warn('LocalStorage photo cache warning:', e);
    }
  }

  function saveItemPhotoToDb(photoId, dataUrl) {
    if (!photoId || !dataUrl) return;
    itemPhotosCache[photoId] = dataUrl;
    persistItemPhotosToStorage();
    if (firebasePhotosRef) {
      firebasePhotosRef.child(photoId).set({
        dataUrl,
        updatedAt: Date.now()
      }).catch(err => {
        console.error('Firebase photo save error:', err);
      });
    }
  }

  function deleteItemPhotoFromDb(photoId) {
    if (!photoId) return;
    delete itemPhotosCache[photoId];
    persistItemPhotosToStorage();
    if (firebasePhotosRef) {
      firebasePhotosRef.child(photoId).remove().catch(err => {
        console.error('Firebase photo delete error:', err);
      });
    }
  }

  function isPhotoReferencedAnywhere(photoId) {
    if (!photoId) return false;

    if (state.tabsData && typeof state.tabsData === 'object') {
      const tabKeys = Object.keys(state.tabsData);
      for (let i = 0; i < tabKeys.length; i++) {
        const rows = state.tabsData[tabKeys[i]];
        if (!Array.isArray(rows)) continue;
        for (let j = 0; j < rows.length; j++) {
          if (rows[j] && rows[j].photoId === photoId) {
            return true;
          }
        }
      }
    }

    if (typeof groupABackupsMap !== 'undefined' && groupABackupsMap instanceof Map) {
      for (const list of groupABackupsMap.values()) {
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          if (entry && Array.isArray(entry.photos)) {
            if (entry.photos.some(p => p && p.photoId === photoId)) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  function deleteItemPhotoIfUnused(photoId) {
    if (!photoId) return;
    if (!isPhotoReferencedAnywhere(photoId)) {
      deleteItemPhotoFromDb(photoId);
    }
  }

  function deletePhotosForRows(rows) {
    if (!Array.isArray(rows)) return;
    const ids = rows.map(r => (r && r.photoId) ? r.photoId : '').filter(Boolean);
    rows.forEach(r => {
      if (r && r.photoId) {
        delete r.photoId;
      }
    });
    ids.forEach(id => deleteItemPhotoIfUnused(id));
  }

  function hidePhotoHoverPreview() {
    if (!photoHoverPreview) return;
    photoHoverPreview.classList.add('hidden');
  }

  document.addEventListener('pointermove', (e) => {
    if (!photoHoverPreview || photoHoverPreview.classList.contains('hidden')) return;
    if (!e.target || !e.target.closest || !e.target.closest('.photo-thumb-wrap, .backup-photo-thumb')) {
      hidePhotoHoverPreview();
    }
  });
  document.addEventListener('mouseleave', hidePhotoHoverPreview);
  window.addEventListener('scroll', hidePhotoHoverPreview, true);
  window.addEventListener('blur', hidePhotoHoverPreview);

  function positionPhotoHoverPreview(clientX, clientY) {
    if (!photoHoverPreview || photoHoverPreview.classList.contains('hidden')) return;
    const pad = 14;
    const rect = photoHoverPreview.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = clientX + pad;
    let top = clientY - rect.height / 2;

    if (left + rect.width + 8 > vw) {
      left = clientX - rect.width - pad;
    }
    if (left < 8) left = 8;
    if (top + rect.height + 8 > vh) {
      top = vh - rect.height - 8;
    }
    if (top < 8) top = 8;

    photoHoverPreview.style.left = `${left}px`;
    photoHoverPreview.style.top = `${top}px`;
  }

  function showPhotoHoverPreview(photoId, captionText, clientX, clientY) {
    if (!photoHoverPreview || !photoHoverPreviewImg) return;
    const dataUrl = itemPhotosCache[photoId];
    if (!dataUrl) return;
    const safeUrl = sanitizeImageDataUrl(dataUrl);
    if (!safeUrl) return;
    photoHoverPreviewImg.src = safeUrl;
    if (photoHoverPreviewCaption) {
      const cleanCaption = (captionText || '').trim();
      if (cleanCaption) {
        photoHoverPreviewCaption.textContent = cleanCaption;
        photoHoverPreviewCaption.classList.remove('hidden');
      } else {
        photoHoverPreviewCaption.textContent = '';
        photoHoverPreviewCaption.classList.add('hidden');
      }
    }
    photoHoverPreview.classList.remove('hidden');
    positionPhotoHoverPreview(clientX, clientY);
  }

  function openPhotoPickerForRow(tabId, rowIndex) {
    pendingPhotoTarget = { tabId, rowIndex };
    if (photoSourceModal) {
      photoSourceModal.classList.remove('hidden');
      refreshIcons(photoSourceModal);
    } else if (itemPhotoFileInput) {
      itemPhotoFileInput.value = '';
      itemPhotoFileInput.click();
    }
  }

  function closePhotoSourceModal(clearTarget = true) {
    if (photoSourceModal) photoSourceModal.classList.add('hidden');
    if (clearTarget) pendingPhotoTarget = null;
  }

  function stopCameraStream() {
    if (activeCameraStream) {
      activeCameraStream.getTracks().forEach(track => {
        try { track.stop(); } catch (e) {}
      });
      activeCameraStream = null;
    }
    if (cameraVideoPreview) {
      cameraVideoPreview.srcObject = null;
    }
  }

  function setCameraMode(mode) {
    // mode: 'live' | 'review' | 'error'
    if (cameraVideoPreview) cameraVideoPreview.classList.toggle('hidden', mode !== 'live');
    if (cameraCapturedPreview) cameraCapturedPreview.classList.toggle('hidden', mode !== 'review');
    if (cameraErrorBox) cameraErrorBox.classList.toggle('hidden', mode !== 'error');
    if (cameraLiveControls) cameraLiveControls.classList.toggle('hidden', mode !== 'live');
    if (cameraReviewControls) cameraReviewControls.classList.toggle('hidden', mode !== 'review');
  }

  async function populateCameraDevices(selectedDeviceId = '') {
    if (!cameraDeviceSelect || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter(d => d.kind === 'videoinput');
      if (videoInputs.length > 1) {
        cameraDeviceSelect.innerHTML = '';
        videoInputs.forEach((dev, idx) => {
          const opt = document.createElement('option');
          opt.value = dev.deviceId;
          opt.textContent = dev.label || `Camera ${idx + 1}`;
          if (selectedDeviceId && dev.deviceId === selectedDeviceId) opt.selected = true;
          cameraDeviceSelect.appendChild(opt);
        });
        cameraDeviceSelect.classList.remove('hidden');
      } else {
        cameraDeviceSelect.classList.add('hidden');
      }
    } catch (e) {
      cameraDeviceSelect.classList.add('hidden');
    }
  }

  async function startCameraStream(deviceId = '') {
    stopCameraStream();
    capturedCameraDataUrl = '';
    setCameraMode('live');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (cameraErrorText) {
        cameraErrorText.textContent = 'Camera capture is not supported in this browser or context. Please upload a photo instead.';
      }
      setCameraMode('error');
      refreshIcons(cameraCaptureModal);
      return;
    }

    try {
      const videoConstraints = deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 960 } }
        : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } };

      activeCameraStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false
      });

      if (cameraVideoPreview) {
        cameraVideoPreview.srcObject = activeCameraStream;
        await cameraVideoPreview.play().catch(() => {});
      }

      const activeTrack = activeCameraStream.getVideoTracks()[0];
      const activeSettings = activeTrack && activeTrack.getSettings ? activeTrack.getSettings() : {};
      await populateCameraDevices(activeSettings.deviceId || deviceId);
    } catch (err) {
      console.warn('Camera access failed:', err);
      if (cameraErrorText) {
        if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          cameraErrorText.textContent = 'Camera permission was denied. Please allow camera access in your browser or upload a photo.';
        } else if (err && err.name === 'NotFoundError') {
          cameraErrorText.textContent = 'No camera was found on this device. Please upload a photo instead.';
        } else {
          cameraErrorText.textContent = 'Could not start the camera. Make sure no other app is using it, or upload a photo.';
        }
      }
      setCameraMode('error');
      refreshIcons(cameraCaptureModal);
    }
  }

  function openCameraCaptureModal() {
    if (!cameraCaptureModal) return;
    cameraCaptureModal.classList.remove('hidden');
    refreshIcons(cameraCaptureModal);
    startCameraStream();
  }

  function closeCameraCaptureModal(clearTarget = true) {
    stopCameraStream();
    capturedCameraDataUrl = '';
    if (cameraCapturedPreview) cameraCapturedPreview.src = '';
    if (cameraCaptureModal) cameraCaptureModal.classList.add('hidden');
    if (clearTarget) pendingPhotoTarget = null;
  }

  function snapCameraPhoto() {
    if (!cameraVideoPreview || !cameraSnapCanvas || !activeCameraStream) return;
    const width = cameraVideoPreview.videoWidth || 1280;
    const height = cameraVideoPreview.videoHeight || 720;
    cameraSnapCanvas.width = width;
    cameraSnapCanvas.height = height;
    const ctx = cameraSnapCanvas.getContext('2d');
    ctx.drawImage(cameraVideoPreview, 0, 0, width, height);
    capturedCameraDataUrl = cameraSnapCanvas.toDataURL('image/jpeg', 0.92);

    if (cameraCapturedPreview) {
      cameraCapturedPreview.src = capturedCameraDataUrl;
    }
    setCameraMode('review');
    refreshIcons(cameraCaptureModal);
  }

  async function copyImageDataUrlToClipboard(dataUrl) {
    if (!dataUrl) return;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        const img = new Image();
        img.src = dataUrl;
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width;
        c.height = img.naturalHeight || img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const pngBlob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
        if (pngBlob) {
          await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
          showToast('Photo copied to clipboard.');
          return;
        }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(dataUrl);
        showToast('Photo data copied to clipboard.');
      }
    } catch (err) {
      console.warn('Copy image warning:', err);
      showToast('Unable to copy image in this browser.');
    }
  }

  function closePhotoCropModal() {
    if (activeCropper) {
      activeCropper.destroy();
      activeCropper = null;
    }
    cropScaleX = 1;
    cropScaleY = 1;
    if (photoCropModal) photoCropModal.classList.add('hidden');
    if (photoCropImage) photoCropImage.src = '';
    pendingRawPhotoDataUrl = '';
    pendingPhotoTarget = null;
  }

  function openPhotoCropModal(dataUrl) {
    if (!photoCropModal || !photoCropImage) return;
    pendingRawPhotoDataUrl = dataUrl;
    cropScaleX = 1;
    cropScaleY = 1;

    if (activeCropper) {
      activeCropper.destroy();
      activeCropper = null;
    }

    photoCropModal.querySelectorAll('.crop-ratio-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-ratio') === 'free');
    });

    photoCropModal.classList.remove('hidden');
    refreshIcons(photoCropModal);

    photoCropImage.onload = () => {
      if (typeof window.Cropper !== 'undefined') {
        activeCropper = new window.Cropper(photoCropImage, {
          viewMode: 1,
          autoCropArea: 0.85,
          responsive: true,
          background: false,
          movable: true,
          zoomable: true,
          rotatable: true,
          scalable: true
        });
      }
    };
    photoCropImage.src = dataUrl;
  }

  function commitCroppedPhoto() {
    if (!pendingPhotoTarget) {
      closePhotoCropModal();
      return;
    }
    const { tabId, rowIndex } = pendingPhotoTarget;
    const rows = state.tabsData[tabId];
    if (!Array.isArray(rows) || !rows[rowIndex]) {
      closePhotoCropModal();
      return;
    }

    const finalizeWithDataUrl = (croppedDataUrl) => {
      recordTabUndoState(tabId);
      const existingRow = rows[rowIndex];
      const oldPhotoId = existingRow.photoId || '';
      const newPhotoId = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

      saveItemPhotoToDb(newPhotoId, croppedDataUrl);
      existingRow.photoId = newPhotoId;

      if (oldPhotoId) {
        deleteItemPhotoIfUnused(oldPhotoId);
      }

      invalidateSubTab(tabId);
      if (currentView === tabId) {
        renderActiveSubTabView();
      }
      saveStateAndSync();
      closePhotoCropModal();
      showToast('Photo cropped & saved.');
    };

    if (activeCropper) {
      const canvas = activeCropper.getCroppedCanvas({
        maxWidth: 480,
        maxHeight: 480,
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high'
      });
      if (canvas) {
        finalizeWithDataUrl(canvas.toDataURL('image/jpeg', 0.78));
        return;
      }
    }

    // Fallback resize if Cropper.js didn't load
    const img = new Image();
    img.onload = () => {
      const maxDim = 480;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      finalizeWithDataUrl(c.toDataURL('image/jpeg', 0.78));
    };
    img.src = pendingRawPhotoDataUrl;
  }

  if (itemPhotoFileInput) {
    itemPhotoFileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        showToast('Please select a valid image file.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target && ev.target.result) {
          openPhotoCropModal(ev.target.result);
        }
      };
      reader.readAsDataURL(file);
    });
  }

  if (photoSourceModal) {
    if (chooseUploadPhotoBtn) {
      chooseUploadPhotoBtn.addEventListener('click', () => {
        closePhotoSourceModal(false);
        if (itemPhotoFileInput) {
          itemPhotoFileInput.value = '';
          itemPhotoFileInput.click();
        }
      });
    }
    if (chooseCameraPhotoBtn) {
      chooseCameraPhotoBtn.addEventListener('click', () => {
        closePhotoSourceModal(false);
        openCameraCaptureModal();
      });
    }
    if (cancelPhotoSourceBtn) {
      cancelPhotoSourceBtn.addEventListener('click', () => closePhotoSourceModal(true));
    }
    photoSourceModal.addEventListener('click', (e) => {
      if (e.target === photoSourceModal) closePhotoSourceModal(true);
    });
  }

  if (cameraCaptureModal) {
    if (cameraDeviceSelect) {
      cameraDeviceSelect.addEventListener('change', () => {
        startCameraStream(cameraDeviceSelect.value);
      });
    }
    if (cameraSnapBtn) {
      cameraSnapBtn.addEventListener('click', snapCameraPhoto);
    }
    if (cameraRetakeBtn) {
      cameraRetakeBtn.addEventListener('click', () => {
        capturedCameraDataUrl = '';
        if (cameraCapturedPreview) cameraCapturedPreview.src = '';
        if (activeCameraStream && activeCameraStream.active) {
          setCameraMode('live');
        } else {
          startCameraStream(cameraDeviceSelect ? cameraDeviceSelect.value : '');
        }
      });
    }
    if (cameraCopyBtn) {
      cameraCopyBtn.addEventListener('click', () => {
        if (capturedCameraDataUrl) copyImageDataUrlToClipboard(capturedCameraDataUrl);
      });
    }
    if (cameraUseCropBtn) {
      cameraUseCropBtn.addEventListener('click', () => {
        if (!capturedCameraDataUrl) return;
        const dataUrl = capturedCameraDataUrl;
        closeCameraCaptureModal(false);
        openPhotoCropModal(dataUrl);
      });
    }
    if (cameraFallbackUploadBtn) {
      cameraFallbackUploadBtn.addEventListener('click', () => {
        closeCameraCaptureModal(false);
        if (itemPhotoFileInput) {
          itemPhotoFileInput.value = '';
          itemPhotoFileInput.click();
        }
      });
    }
    if (cancelCameraCaptureBtn) {
      cancelCameraCaptureBtn.addEventListener('click', () => closeCameraCaptureModal(true));
    }
    cameraCaptureModal.addEventListener('click', (e) => {
      if (e.target === cameraCaptureModal) closeCameraCaptureModal(true);
    });
  }

  if (photoCropModal) {
    photoCropModal.querySelectorAll('.crop-ratio-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        photoCropModal.querySelectorAll('.crop-ratio-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        if (activeCropper) {
          const r = btn.getAttribute('data-ratio');
          activeCropper.setAspectRatio(r === 'free' ? NaN : parseFloat(r));
        }
      });
    });
    if (cropRotateLeftBtn) cropRotateLeftBtn.addEventListener('click', () => activeCropper && activeCropper.rotate(-90));
    if (cropRotateRightBtn) cropRotateRightBtn.addEventListener('click', () => activeCropper && activeCropper.rotate(90));
    if (cropZoomInBtn) cropZoomInBtn.addEventListener('click', () => activeCropper && activeCropper.zoom(0.15));
    if (cropZoomOutBtn) cropZoomOutBtn.addEventListener('click', () => activeCropper && activeCropper.zoom(-0.15));
    if (cropFlipHBtn) {
      cropFlipHBtn.addEventListener('click', () => {
        if (!activeCropper) return;
        cropScaleX = cropScaleX * -1;
        activeCropper.scaleX(cropScaleX);
      });
    }
    if (cropFlipVBtn) {
      cropFlipVBtn.addEventListener('click', () => {
        if (!activeCropper) return;
        cropScaleY = cropScaleY * -1;
        activeCropper.scaleY(cropScaleY);
      });
    }
    if (cropResetBtn) {
      cropResetBtn.addEventListener('click', () => {
        cropScaleX = 1;
        cropScaleY = 1;
        if (activeCropper) activeCropper.reset();
      });
    }
    if (cropCopyBtn) {
      cropCopyBtn.addEventListener('click', () => {
        if (activeCropper) {
          const canvas = activeCropper.getCroppedCanvas({
            maxWidth: 480,
            maxHeight: 480,
            imageSmoothingEnabled: true,
            imageSmoothingQuality: 'high'
          });
          if (canvas) {
            copyImageDataUrlToClipboard(canvas.toDataURL('image/png'));
            return;
          }
        }
        if (pendingRawPhotoDataUrl) copyImageDataUrlToClipboard(pendingRawPhotoDataUrl);
      });
    }
    if (cancelPhotoCropBtn) cancelPhotoCropBtn.addEventListener('click', closePhotoCropModal);
    if (savePhotoCropBtn) savePhotoCropBtn.addEventListener('click', commitCroppedPhoto);
    photoCropModal.addEventListener('click', (e) => {
      if (e.target === photoCropModal) closePhotoCropModal();
    });
  }

  // Backups View Elements
  const backupsView = document.getElementById('backupsView');
  const backupsBackBtn = document.getElementById('backupsBackBtn');
  const backupMonthSelect = document.getElementById('backupMonthSelect');
  const backupCustomDateRange = document.getElementById('backupCustomDateRange');
  const backupFromDateInput = document.getElementById('backupFromDateInput');
  const backupToDateInput = document.getElementById('backupToDateInput');
  const openManualBackupModalBtn = document.getElementById('openManualBackupModalBtn');
  const backupSubTabsBar = document.getElementById('backupSubTabsBar');
  const backupActiveTabNameVal = document.getElementById('backupActiveTabNameVal');
  const backupEntryCountVal = document.getElementById('backupEntryCountVal');
  const backupGrandCol3Val = document.getElementById('backupGrandCol3Val');
  const backupGrandLossVal = document.getElementById('backupGrandLossVal');
  const backupLogTableBody = document.getElementById('backupLogTableBody');
  const backupFootCol3Total = document.getElementById('backupFootCol3Total');
  const backupFootNetLossTotal = document.getElementById('backupFootNetLossTotal');

  // Standalone Difference Sheet View Elements
  const differenceView = document.getElementById('differenceView');
  const diffBackBtn = document.getElementById('diffBackBtn');
  const diffUndoBtn = document.getElementById('diffUndoBtn');
  const diffAddRowBtn = document.getElementById('diffAddRowBtn');
  const diffBottomAddRowBtn = document.getElementById('diffBottomAddRowBtn');
  const diffMetricTotalVal1 = document.getElementById('diffMetricTotalVal1');
  const diffMetricTotalVal2 = document.getElementById('diffMetricTotalVal2');
  const diffMetricTotalVal3 = document.getElementById('diffMetricTotalVal3');
  const differenceTable = document.getElementById('differenceTable');
  const differenceTableBody = document.getElementById('differenceTableBody');
  const diffFootTotalVal1 = document.getElementById('diffFootTotalVal1');
  const diffFootTotalVal2 = document.getElementById('diffFootTotalVal2');
  const diffFootTotalVal3 = document.getElementById('diffFootTotalVal3');

  // Manual Backup Entry Modal Elements
  const manualBackupModal = document.getElementById('manualBackupModal');
  const manualBackupModalTitle = document.getElementById('manualBackupModalTitle');
  const manualBackupForm = document.getElementById('manualBackupForm');
  const manualBackupDateInput = document.getElementById('manualBackupDateInput');
  const manualBackupCol3Input = document.getElementById('manualBackupCol3Input');
  const manualBackupLossInput = document.getElementById('manualBackupLossInput');
  const cancelManualBackupBtn = document.getElementById('cancelManualBackupBtn');

  // Left Sidebar Tab Navigation
  const leftSidebarTabs = document.getElementById('leftSidebarTabs') || document.getElementById('rightSidebarTabs');
  const sidebarTabsList = document.getElementById('sidebarTabsList');
  const mobileSidebarToggleBtn = document.getElementById('mobileSidebarToggleBtn');

  // Shared Components
  const headerDownloadBtn = document.getElementById('headerDownloadBtn');
  const syncBadge = document.getElementById('syncBadge');
  const syncStatusText = document.getElementById('syncStatusText');
  const syncWarningBanner = document.getElementById('syncWarningBanner');
  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toastMessage');

  // Confirm Modal Elements
  const confirmModal = document.getElementById('confirmModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalMessageText = document.getElementById('modalMessageText');
  const cancelModalBtn = document.getElementById('cancelModalBtn');
  const altModalBtn = document.getElementById('altModalBtn');
  const confirmModalBtn = document.getElementById('confirmModalBtn');
  let modalConfirmCallback = null;
  let modalAltCallback = null;

  // --- Per-Tab Isolated Undo System Engine (>= 25 Actions per Tab) ---
  const MAX_UNDO_STACK_SIZE = 50; // At least 25 actions supported per tab (capacity 50)
  const tabUndoStacks = {}; // { [tabId]: Array<Snapshot> }
  let activeEditSnapshot = null;
  let activeEditTabId = null;
  let editDebounceTimer = null;

  function getTabSnapshot(tabId) {
    if (!tabId || !state.tabsData[tabId]) return null;
    return {
      data: JSON.parse(JSON.stringify(state.tabsData[tabId] || [])),
      meta: JSON.parse(JSON.stringify(state.tabsMeta[tabId] || {}))
    };
  }

  function areTabSnapshotsEqual(snapA, snapB) {
    if (!snapA || !snapB) return false;
    return JSON.stringify(snapA) === JSON.stringify(snapB);
  }

  function recordTabUndoState(tabId) {
    if (!tabId || !state.tabsData[tabId]) return;
    if (!getSafeProp(tabUndoStacks, tabId)) {
      setSafeProp(tabUndoStacks, tabId, []);
    }
    const snap = getTabSnapshot(tabId);
    if (!snap) return;

    const stack = tabUndoStacks[tabId];
    if (stack.length > 0 && areTabSnapshotsEqual(stack[stack.length - 1], snap)) {
      return;
    }

    stack.push(snap);
    if (stack.length > MAX_UNDO_STACK_SIZE) {
      stack.shift();
    }
    updateUndoButtonsUI();
  }

  function undoTabAction(tabId) {
    if (!tabId || !tabUndoStacks[tabId] || tabUndoStacks[tabId].length === 0) {
      return false;
    }

    // Reset cell editing tracking
    activeEditSnapshot = null;
    activeEditTabId = null;
    clearTimeout(editDebounceTimer);

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const stack = tabUndoStacks[tabId];
    const previousState = stack.pop();
    if (!previousState) return false;

    // Restore tab data and meta strictly limited to this tab
    const restoredRows = JSON.parse(JSON.stringify(previousState.data || []));
    restoredRows.forEach(r => {
      if (r && r.photoId && r._undoPhotoDataUrl) {
        saveItemPhotoToDb(r.photoId, r._undoPhotoDataUrl);
      }
      if (r && '_undoPhotoDataUrl' in r) {
        delete r._undoPhotoDataUrl;
      }
    });
    setSafeProp(state.tabsData, tabId, restoredRows);
    if (previousState.meta) {
      setSafeProp(state.tabsMeta, tabId, JSON.parse(JSON.stringify(previousState.meta)));
    }

    // Invalidate tab calculations & re-render
    invalidateSubTab(tabId);
    if (currentView === tabId) {
      renderActiveSubTabView();
    }
    updateSidebarTabNames();
    calculateReconciliation(true);
    flushPendingSync();

    const tabName = state.tabsMeta[tabId]?.name || 'Tab';
    showToast(`Undid action in "${tabName}" (${stack.length} action${stack.length === 1 ? '' : 's'} remaining)`);
    updateUndoButtonsUI();
    return true;
  }

  function getNarrationSnapshot() {
    const manualRows = [];
    const manualRowEls = tableBody ? tableBody.querySelectorAll('tr:not([data-reserved-row])') : [];
    manualRowEls.forEach(row => {
      const narration = row.querySelector('.col-narration')?.value || '';
      const c1Raw = row.querySelector('.col-1')?.value || '';
      const c2Raw = row.querySelector('.col-2')?.value || '';
      const c3Raw = row.querySelector('.col-3')?.value || '';
      const shade = row.getAttribute('data-row-shade') || '';
      manualRows.push({
        narration,
        c1: c1Raw !== '' ? formatExact(c1Raw) : '',
        c2: c2Raw !== '' ? formatExact(c2Raw) : '',
        c3: c3Raw !== '' ? formatExact(c3Raw) : '',
        shade
      });
    });

    const reservedRowShades = {};
    if (tableBody) {
      tableBody.querySelectorAll('tr[data-reserved-row]').forEach(row => {
        const tabId = row.getAttribute('data-tab-id');
        const shade = row.getAttribute('data-row-shade') || '';
        if (tabId && shade) {
          reservedRowShades[tabId] = shade;
        }
      });
    }

    return {
      physicalStock: physicalStockInput ? physicalStockInput.value : '',
      referenceNo: referenceInput ? referenceInput.value : '',
      docDate: docDateInput ? docDateInput.value : '',
      rows11Plus: manualRows,
      reservedRowShades
    };
  }

  function areNarrationSnapshotsEqual(snapA, snapB) {
    if (!snapA || !snapB) return false;
    return JSON.stringify(snapA) === JSON.stringify(snapB);
  }

  function recordNarrationUndoState() {
    if (!tabUndoStacks['narration']) {
      tabUndoStacks['narration'] = [];
    }
    const snap = getNarrationSnapshot();
    const stack = tabUndoStacks['narration'];
    if (stack.length > 0 && areNarrationSnapshotsEqual(stack[stack.length - 1], snap)) {
      return;
    }
    stack.push(snap);
    if (stack.length > MAX_UNDO_STACK_SIZE) {
      stack.shift();
    }
    updateUndoButtonsUI();
  }

  function undoNarrationAction() {
    const stack = tabUndoStacks['narration'];
    if (!stack || stack.length === 0) return false;

    activeEditSnapshot = null;
    activeEditTabId = null;
    clearTimeout(editDebounceTimer);

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const previousState = stack.pop();
    if (!previousState) return false;

    if (physicalStockInput) physicalStockInput.value = previousState.physicalStock || '';
    if (referenceInput) referenceInput.value = previousState.referenceNo || '';
    if (docDateInput) docDateInput.value = previousState.docDate || new Date().toISOString().split('T')[0];

    if (Array.isArray(previousState.rows11Plus)) {
      syncManualRowsDOM(previousState.rows11Plus);
    }

    if (tableBody && previousState.reservedRowShades) {
      tableBody.querySelectorAll('tr[data-reserved-row]').forEach(tr => {
        const tId = tr.getAttribute('data-tab-id');
        const shade = previousState.reservedRowShades[tId] || '';
        if (shade) tr.setAttribute('data-row-shade', shade);
        else tr.removeAttribute('data-row-shade');
        if (state.tabsMeta[tId]) state.tabsMeta[tId].rowShade = shade;
      });
    }

    updateRowIndices();
    calculateReconciliation(true);
    flushPendingSync();
    adjustAllTextareaHeights();
    showToast(`Undid action in Narration (${stack.length} action${stack.length === 1 ? '' : 's'} remaining)`);
    updateUndoButtonsUI();
    return true;
  }

  function updateUndoButtonsUI() {
    if (subTabUndoBtn) {
      if (currentView && currentView.startsWith('tab')) {
        const stack = tabUndoStacks[currentView] || [];
        const count = stack.length;
        subTabUndoBtn.disabled = (count === 0);
        subTabUndoBtn.title = count > 0 
          ? `Undo last action in this tab (${count} available - Ctrl+Z)` 
          : `No actions to undo in this tab`;
      } else {
        subTabUndoBtn.disabled = true;
      }
    }

    if (narrationUndoBtn) {
      const stack = tabUndoStacks['narration'] || [];
      const count = stack.length;
      narrationUndoBtn.disabled = (count === 0);
      narrationUndoBtn.title = count > 0 
        ? `Undo last action in Narration (${count} available - Ctrl+Z)` 
        : `No actions to undo in Narration`;
    }

    if (diffUndoBtn) {
      const stack = tabUndoStacks['difference'] || [];
      const count = stack.length;
      diffUndoBtn.disabled = (count === 0);
      diffUndoBtn.title = count > 0
        ? `Undo last action in Difference (${count} available - Ctrl+Z)`
        : `No actions to undo in Difference`;
    }
  }

  // --- Cell Editing Undo Session Activity Tracker ---
  function handleCellEditingActivity() {
    if (activeEditSnapshot && activeEditTabId) {
      if (activeEditTabId === currentView) {
        if (activeEditTabId.startsWith('tab')) {
          const currentSnap = getTabSnapshot(activeEditTabId);
          if (!areTabSnapshotsEqual(activeEditSnapshot, currentSnap)) {
            const stack = tabUndoStacks[activeEditTabId] || (tabUndoStacks[activeEditTabId] = []);
            if (stack.length === 0 || !areTabSnapshotsEqual(stack[stack.length - 1], activeEditSnapshot)) {
              stack.push(activeEditSnapshot);
              if (stack.length > MAX_UNDO_STACK_SIZE) stack.shift();
              updateUndoButtonsUI();
            }
            activeEditSnapshot = null;
          }
        } else if (activeEditTabId === 'narration') {
          const currentSnap = getNarrationSnapshot();
          if (!areNarrationSnapshotsEqual(activeEditSnapshot, currentSnap)) {
            const stack = tabUndoStacks['narration'] || (tabUndoStacks['narration'] = []);
            if (stack.length === 0 || !areNarrationSnapshotsEqual(stack[stack.length - 1], activeEditSnapshot)) {
              stack.push(activeEditSnapshot);
              if (stack.length > MAX_UNDO_STACK_SIZE) stack.shift();
              updateUndoButtonsUI();
            }
            activeEditSnapshot = null;
          }
        } else if (activeEditTabId === 'difference') {
          const currentSnap = getDifferenceSnapshot();
          if (!areDifferenceSnapshotsEqual(activeEditSnapshot, currentSnap)) {
            const stack = tabUndoStacks['difference'] || (tabUndoStacks['difference'] = []);
            if (stack.length === 0 || !areDifferenceSnapshotsEqual(stack[stack.length - 1], activeEditSnapshot)) {
              stack.push(activeEditSnapshot);
              if (stack.length > MAX_UNDO_STACK_SIZE) stack.shift();
              updateUndoButtonsUI();
            }
            activeEditSnapshot = null;
          }
        }
      }
    }

    clearTimeout(editDebounceTimer);
    editDebounceTimer = setTimeout(() => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        if (currentView.startsWith('tab') && subTabContentArea && subTabContentArea.contains(activeEl)) {
          activeEditTabId = currentView;
          activeEditSnapshot = getTabSnapshot(currentView);
        } else if (currentView === 'narration' && narrationView && narrationView.contains(activeEl)) {
          activeEditTabId = 'narration';
          activeEditSnapshot = getNarrationSnapshot();
        } else if (currentView === 'difference' && differenceView && differenceView.contains(activeEl)) {
          activeEditTabId = 'difference';
          activeEditSnapshot = getDifferenceSnapshot();
        }
      }
    }, 1200);
  }

  // Track cell focus across sheets
  document.addEventListener('focusin', (e) => {
    const target = e.target;
    if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) return;
    if (target.readOnly || target.disabled) return;

    if (currentView.startsWith('tab')) {
      if (subTabContentArea && subTabContentArea.contains(target)) {
        activeEditTabId = currentView;
        activeEditSnapshot = getTabSnapshot(currentView);
      }
    } else if (currentView === 'narration') {
      if (narrationView && narrationView.contains(target)) {
        activeEditTabId = 'narration';
        activeEditSnapshot = getNarrationSnapshot();
      }
    } else if (currentView === 'difference') {
      if (differenceView && differenceView.contains(target)) {
        activeEditTabId = 'difference';
        activeEditSnapshot = getDifferenceSnapshot();
      }
    }
  });

  // Attach Undo Button Click Listeners
  if (subTabUndoBtn) {
    subTabUndoBtn.addEventListener('click', () => {
      if (currentView.startsWith('tab')) {
        undoTabAction(currentView);
      }
    });
  }

  if (narrationUndoBtn) {
    narrationUndoBtn.addEventListener('click', () => {
      undoNarrationAction();
    });
  }

  if (diffUndoBtn) {
    diffUndoBtn.addEventListener('click', () => {
      undoDifferenceAction();
    });
  }

  // --- Lucide Icons Refresh Helper ---
  function sanitizeImageDataUrl(url) {
    if (typeof url !== 'string') return '';
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url)) {
      return url;
    }
    return '';
  }

  const buttonOrigNodesMap = new WeakMap();

  function refreshIcons(container = document) {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({ root: container });
    }
  }

  // --- Toast System ---
  function showToast(msg) {
    if (!toast || !toastMessage) return;
    toastMessage.textContent = msg;
    toast.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 3000);
  }

  // --- Modal Helpers ---
  function showConfirmModal(title, message, onConfirm, options = {}) {
    if (!confirmModal) return;
    modalTitle.textContent = title;
    modalMessageText.textContent = message;
    if (confirmModalBtn) {
      confirmModalBtn.textContent = options.confirmText || 'Confirm';
      confirmModalBtn.className = `btn ${options.confirmClass || 'btn-danger'}`;
    }
    if (altModalBtn) {
      if (options.altText && typeof options.onAlt === 'function') {
        altModalBtn.textContent = options.altText;
        altModalBtn.className = `btn ${options.altClass || 'btn-secondary'}`;
        altModalBtn.classList.remove('hidden');
        modalAltCallback = options.onAlt;
      } else {
        altModalBtn.classList.add('hidden');
        modalAltCallback = null;
      }
    }
    modalConfirmCallback = onConfirm;
    confirmModal.classList.remove('hidden');
  }

  function hideConfirmModal() {
    if (!confirmModal) return;
    confirmModal.classList.add('hidden');
    modalConfirmCallback = null;
    modalAltCallback = null;
    if (confirmModalBtn) {
      confirmModalBtn.textContent = 'Confirm';
      confirmModalBtn.className = 'btn btn-danger';
    }
    if (altModalBtn) {
      altModalBtn.classList.add('hidden');
    }
  }

  if (cancelModalBtn) cancelModalBtn.addEventListener('click', hideConfirmModal);
  if (altModalBtn) {
    altModalBtn.addEventListener('click', () => {
      if (typeof modalAltCallback === 'function') {
        modalAltCallback();
      }
      hideConfirmModal();
    });
  }
  if (confirmModalBtn) {
    confirmModalBtn.addEventListener('click', () => {
      if (typeof modalConfirmCallback === 'function') {
        modalConfirmCallback();
      }
      hideConfirmModal();
    });
  }
  if (confirmModal) {
    confirmModal.addEventListener('click', (e) => {
      if (e.target === confirmModal) hideConfirmModal();
    });
  }

  // Helper to ensure strict group-wise order (Group A -> Group B -> Group C)
  function ensureTabsGroupWiseOrder(tabs) {
    if (!Array.isArray(tabs)) return [];
    const groupOrder = { 'A': 1, 'B': 2, 'C': 3 };
    const sorted = [...tabs].sort((a, b) => {
      const gA = groupOrder[a.group] || 99;
      const gB = groupOrder[b.group] || 99;
      return gA - gB;
    });
    sorted.forEach((t, idx) => {
      t.num = idx + 1;
    });
    return sorted;
  }

  // Insert newly created tab in strict group-wise sequence (at the end of its respective group)
  function insertTabGroupWise(newTabCfg) {
    const targetGroup = newTabCfg.group;
    let insertIdx = -1;

    if (targetGroup === 'A') {
      // Find the last index of Group A tabs
      for (let i = tabsConfig.length - 1; i >= 0; i--) {
        if (tabsConfig[i].group === 'A') {
          insertIdx = i + 1;
          break;
        }
      }
      if (insertIdx === -1) insertIdx = 0;
    } else if (targetGroup === 'B') {
      // Find the last index of Group B tabs
      for (let i = tabsConfig.length - 1; i >= 0; i--) {
        if (tabsConfig[i].group === 'B') {
          insertIdx = i + 1;
          break;
        }
      }
      if (insertIdx === -1) {
        // If no Group B tabs exist, insert after the last Group A tab
        for (let i = tabsConfig.length - 1; i >= 0; i--) {
          if (tabsConfig[i].group === 'A') {
            insertIdx = i + 1;
            break;
          }
        }
        if (insertIdx === -1) insertIdx = 0;
      }
    } else if (targetGroup === 'C') {
      // Find the last index of Group C tabs
      for (let i = tabsConfig.length - 1; i >= 0; i--) {
        if (tabsConfig[i].group === 'C') {
          insertIdx = i + 1;
          break;
        }
      }
      if (insertIdx === -1) {
        insertIdx = tabsConfig.length;
      }
    }

    if (insertIdx >= 0 && insertIdx <= tabsConfig.length) {
      tabsConfig.splice(insertIdx, 0, newTabCfg);
    } else {
      tabsConfig.push(newTabCfg);
    }

    // Re-index tab numbers (1..N) to match sequence
    tabsConfig.forEach((t, idx) => {
      t.num = idx + 1;
    });
  }

  // Helper to determine next logical tab number
  function getNextSequentialTabNumber() {
    let highestNum = 0;
    tabsConfig.forEach(t => {
      if (t.num && t.num > highestNum) highestNum = t.num;
      const match = (state.tabsMeta[t.id]?.name || t.defaultName || '').match(/Tab\s*(\d+)/i);
      if (match && parseInt(match[1], 10) > highestNum) {
        highestNum = parseInt(match[1], 10);
      }
    });
    return Math.max(highestNum + 1, tabsConfig.length + 1);
  }

  // --- Dynamic Tab Creation Engine (Strict Group-Wise Sequential Insertion) ---
  function createDynamicTab(group = 'A', customName = '') {
    const validGroup = (group === 'B' || group === 'C') ? group : 'A';
    const nextNum = getNextSequentialTabNumber();
    const newId = `tab_${validGroup.toLowerCase()}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const finalName = customName.trim() || `Tab ${nextNum}`;

    const newTabCfg = {
      id: newId,
      num: tabsConfig.length + 1,
      group: validGroup,
      defaultName: finalName
    };

    // Insert into tabsConfig in strict group-wise order: all Group A, then all Group B, then all Group C
    insertTabGroupWise(newTabCfg);
    state.tabsConfig = tabsConfig;

    // Initialize Tab Metadata
    state.tabsMeta[newId] = {
      name: finalName,
      date: new Date().toISOString().split('T')[0],
      group: validGroup
    };

    // Initialize 3 standard empty rows
    state.tabsData[newId] = [
      { col1: '', col2: '', col3: '', col4: '' },
      { col1: '', col2: '', col3: '', col4: '' },
      { col1: '', col2: '', col3: '', col4: '' }
    ];

    // Invalidate sub-tab cache
    invalidateSubTab(newId);

    // Rebuild Narration reserved rows & Sidebar
    buildReservedRows();
    buildSidebar();
    updateRowIndices();
    calculateReconciliation(true);
    flushPendingSync();

    // Switch view to the new tab
    switchView(newId);
    showToast(`Added "${finalName}" to Group ${validGroup}`);

    return newTabCfg;
  }

  // --- Dynamic Tab Deletion Engine ---
  function deleteDynamicTab(tabId) {
    const tabCfg = tabsConfig.find(t => t.id === tabId);
    if (!tabCfg) return;

    const tabName = state.tabsMeta[tabId]?.name || tabCfg.defaultName;

    showConfirmModal(
      `Delete Tab "${tabName}"?`,
      `Are you sure you want to delete "${tabName}" (Group ${tabCfg.group}) and all its items? This will remove its linked row from the Narration table.`,
      () => {
        // Remove from dynamic tabs registry
        tabsConfig = tabsConfig.filter(t => t.id !== tabId);
        // Re-index tab numbers
        tabsConfig.forEach((t, idx) => { t.num = idx + 1; });
        state.tabsConfig = tabsConfig;

        // Clean up metadata & data (and delete any stored photos from DB)
        deletePhotosForRows(getSafeProp(state.tabsData, tabId));
        deleteSafeProp(state.tabsMeta, tabId);
        deleteSafeProp(state.tabsData, tabId);
        deleteSafeProp(tabUndoStacks, tabId);
        deleteSafeProp(subTabCache, tabId);
        dirtyTabs.delete(tabId);

        // Rebuild Narration reserved rows & sidebar
        buildReservedRows();
        buildSidebar();
        updateRowIndices();
        calculateReconciliation(true);
        flushPendingSync();

        // Switch to narration if deleted tab was active
        if (currentView === tabId) {
          switchView('narration');
        }

        showToast(`Tab "${tabName}" deleted.`);
      }
    );
  }

  // Subtab Delete Tab Button Listener
  if (subTabDeleteTabBtn) {
    subTabDeleteTabBtn.addEventListener('click', () => {
      if (currentView.startsWith('tab')) {
        deleteDynamicTab(currentView);
      }
    });
  }

  // --- Auto-size Narration Textareas (Performance Optimized) ---
  let textareaResizeScheduled = false;
  function adjustAllTextareaHeights() {
    if (textareaResizeScheduled) return;
    textareaResizeScheduled = true;
    requestAnimationFrame(() => {
      const textareas = document.querySelectorAll('.col-narration, .subtab-col-1, .diff-col-item');
      textareas.forEach(textarea => {
        const currentHeight = textarea.offsetHeight;
        textarea.style.height = 'auto';
        const targetHeight = textarea.scrollHeight + 2;
        if (Math.abs(currentHeight - targetHeight) > 1) {
          textarea.style.height = targetHeight + 'px';
        } else {
          textarea.style.height = currentHeight + 'px';
        }
      });
      textareaResizeScheduled = false;
    });
  }

  // --- Memoization & Caching for Subtab Calculations ---
  const subTabCache = {};
  const dirtyTabs = new Set();

  function invalidateSubTab(tabId) {
    if (tabId) {
      dirtyTabs.add(tabId);
    } else {
      tabsConfig.forEach(t => dirtyTabs.add(t.id));
    }
  }

  /**
   * Calculates sub-tab metrics with caching/memoization.
   * If the tab has no numeric data entered, narrationOutput is '' (blank).
   */
  function calculateSubTab(tabId) {
    if (!dirtyTabs.has(tabId) && subTabCache[tabId]) {
      return subTabCache[tabId];
    }

    const cfg = tabsConfig.find(t => t.id === tabId);
    if (!cfg) return { hasData: false, narrationOutput: '' };

    const rows = state.tabsData[tabId] || [];
    let result = { hasData: false, narrationOutput: '' };

    if (cfg.group === 'A') {
      // Group A: Metal / Loss Calculation - Exact Decimal Precision
      let totalCol2 = 0;
      let totalCol3 = 0;
      let totalCol4 = 0;
      let hasNumericEntry = false;

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.col2 !== '' && r.col2 !== null && r.col2 !== undefined && !isNaN(r.col2)) {
          totalCol2 = cleanFloat(totalCol2 + parseFloat(r.col2));
          hasNumericEntry = true;
        }
        if (r.col3 !== '' && r.col3 !== null && r.col3 !== undefined && !isNaN(r.col3)) {
          totalCol3 = cleanFloat(totalCol3 + parseFloat(r.col3));
          hasNumericEntry = true;
        }
        if (r.col4 !== '' && r.col4 !== null && r.col4 !== undefined && !isNaN(r.col4)) {
          totalCol4 = cleanFloat(totalCol4 + parseFloat(r.col4));
          hasNumericEntry = true;
        }
      }

      const recd = cleanFloat(totalCol2 + totalCol3);
      const netLoss = cleanFloat(recd - totalCol4);

      result = {
        hasData: hasNumericEntry,
        totalCol2,
        totalCol3,
        recd,
        totalCol4,
        netLoss,
        narrationOutput: hasNumericEntry ? formatExact(netLoss) : ''
      };

    } else if (cfg.group === 'B') {
      // Group B: Order & Weight Tracking - Exact Decimal Precision
      let totalCol2 = 0;
      let hasNumericEntry = false;

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.col2 !== '' && r.col2 !== null && r.col2 !== undefined && !isNaN(r.col2)) {
          totalCol2 = cleanFloat(totalCol2 + cleanFloat(r.col2));
          hasNumericEntry = true;
        }
      }

      result = {
        hasData: hasNumericEntry,
        totalCol2,
        narrationOutput: hasNumericEntry ? formatExact(totalCol2) : ''
      };

    } else if (cfg.group === 'C') {
      // Group C: DROM / Deduction - Exact Decimal Precision
      let totalCol2 = 0;
      let totalCol3 = 0;
      let totalDiff = 0;
      let hasNumericEntry = false;

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const valA = (r.col2 !== '' && r.col2 !== null && r.col2 !== undefined && !isNaN(r.col2)) ? cleanFloat(r.col2) : null;
        const valB = (r.col3 !== '' && r.col3 !== null && r.col3 !== undefined && !isNaN(r.col3)) ? cleanFloat(r.col3) : null;

        if (valA !== null || valB !== null) {
          hasNumericEntry = true;
          const a = valA !== null ? valA : 0;
          const b = valB !== null ? valB : 0;
          totalCol2 = cleanFloat(totalCol2 + a);
          totalCol3 = cleanFloat(totalCol3 + b);
          totalDiff = cleanFloat(totalDiff + (a - b));
        }
      }

      result = {
        hasData: hasNumericEntry,
        totalCol2,
        totalCol3,
        totalDiff,
        narrationOutput: hasNumericEntry ? formatExact(totalDiff) : ''
      };
    }

    setSafeProp(subTabCache, tabId, result);
    dirtyTabs.delete(tabId);
    return result;
  }

  // --- Narration Table Reconciliation Calculations (Dynamic All Tabs) ---
  function calculateReconciliation(triggerSync = true) {
    let totalCol4 = 0;

    // All Dynamic Reserved Sub-Tab Rows
    tabsConfig.forEach((cfg, index) => {
      const tabId = cfg.id;
      const subResult = calculateSubTab(tabId);
      const rowEl = tableBody.querySelector(`tr[data-reserved-row="${index + 1}"]`);

      if (rowEl) {
        const col4Element = rowEl.querySelector('.col-4-display');
        const narrationTextarea = rowEl.querySelector('.col-narration');

        // Sync tab title if not actively focused
        if (document.activeElement !== narrationTextarea && narrationTextarea) {
          const expectedName = state.tabsMeta[tabId]?.name || cfg.defaultName;
          if (narrationTextarea.value !== expectedName) {
            narrationTextarea.value = expectedName;
          }
        }

        // Sub-tab output into Column 4
        if (subResult.hasData && subResult.narrationOutput !== '') {
          const valNum = parseFloat(subResult.narrationOutput);
          const formatted = formatExact(subResult.narrationOutput);
          if (col4Element.textContent !== formatted) {
            col4Element.textContent = formatted;
          }
          totalCol4 = cleanFloat(totalCol4 + valNum);

          col4Element.classList.remove('positive', 'negative');
          if (valNum > 0) col4Element.classList.add('positive');
          else if (valNum < 0) col4Element.classList.add('negative');
        } else {
          if (col4Element.textContent !== '') col4Element.textContent = '';
          col4Element.classList.remove('positive', 'negative');
        }
      }
    });

    // Rows after reserved tab rows (Manual rows)
    const manualRows = tableBody.querySelectorAll('tr:not([data-reserved-row])');
    manualRows.forEach(row => {
      const c1Input = row.querySelector('.col-1');
      const c2Input = row.querySelector('.col-2');
      const c3Input = row.querySelector('.col-3');
      const col4Element = row.querySelector('.col-4-display');

      const c1 = cleanFloat(c1Input?.value);
      const c2 = cleanFloat(c2Input?.value);
      const c3 = cleanFloat(c3Input?.value);

      const hasValues = (c1Input?.value !== '' || c2Input?.value !== '' || c3Input?.value !== '');
      if (hasValues) {
        // Col 4 = Col 3 - Col 1 - Col 2
        const col4Val = cleanFloat(c3 - c1 - c2);
        totalCol4 = cleanFloat(totalCol4 + col4Val);
        const formatted = formatExact(col4Val);
        if (col4Element.textContent !== formatted) {
          col4Element.textContent = formatted;
        }

        col4Element.classList.remove('positive', 'negative');
        if (col4Val > 0) col4Element.classList.add('positive');
        else if (col4Val < 0) col4Element.classList.add('negative');
      } else {
        if (col4Element.textContent !== '') col4Element.textContent = '';
        col4Element.classList.remove('positive', 'negative');
      }
    });

    // Update Narration Summary Footer
    if (onHandStockVal) {
      const onHandFormatted = totalCol4 === 0 ? '' : formatExact(totalCol4);
      if (onHandStockVal.textContent !== onHandFormatted) {
        onHandStockVal.textContent = onHandFormatted;
      }
    }

    const physicalStockRaw = physicalStockInput.value;
    const physicalStock = physicalStockRaw !== '' ? cleanFloat(physicalStockRaw) : 0;
    const difference = cleanFloat(physicalStock - totalCol4);

    if (differenceVal) {
      const diffFormatted = (physicalStockRaw === '' && totalCol4 === 0) ? '' : formatExact(difference);
      if (differenceVal.textContent !== diffFormatted) {
        differenceVal.textContent = diffFormatted;
      }
      differenceVal.classList.remove('difference-positive', 'difference-negative');
      if (difference > 0) differenceVal.classList.add('difference-positive');
      else if (difference < 0) differenceVal.classList.add('difference-negative');
    }

    // Update sidebar in-place without destroying DOM buttons
    updateSidebarValues();

    // Trigger local and cloud sync
    if (triggerSync) {
      saveStateAndSync();
    }
  }

  // --- Narration Table DOM Builders ---

  // Build all Reserved Rows in Narration Table for all configured sub-tabs
  function buildReservedRows() {
    clearRowSelection();
    // Collect existing manual rows before rebuilding
    const manualRowsData = [];
    const manualRowEls = tableBody.querySelectorAll('tr:not([data-reserved-row])');
    manualRowEls.forEach(row => {
      const narration = row.querySelector('.col-narration')?.value || '';
      const c1Raw = row.querySelector('.col-1')?.value || '';
      const c2Raw = row.querySelector('.col-2')?.value || '';
      const c3Raw = row.querySelector('.col-3')?.value || '';
      const shade = row.getAttribute('data-row-shade') || '';
      manualRowsData.push({
        narration,
        c1: c1Raw !== '' ? formatExact(c1Raw) : '',
        c2: c2Raw !== '' ? formatExact(c2Raw) : '',
        c3: c3Raw !== '' ? formatExact(c3Raw) : '',
        shade
      });
    });

    tableBody.innerHTML = '';

    tabsConfig.forEach((cfg, index) => {
      const tabId = cfg.id;
      const rowNum = index + 1;
      const tabName = state.tabsMeta[tabId]?.name || cfg.defaultName;
      const isGroupB = cfg.group === 'B';
      const shade = state.tabsMeta[tabId]?.rowShade || (state.narration.reservedShades && state.narration.reservedShades[tabId]) || '';

      const tr = document.createElement('tr');
      tr.setAttribute('data-reserved-row', rowNum);
      tr.setAttribute('data-tab-id', tabId);
      tr.className = `reserved-tab-row ${isGroupB ? 'group-b-row' : ''}`;
      if (shade) tr.setAttribute('data-row-shade', shade);

      tr.innerHTML = `
        <td class="row-num-cell" data-label="NUMBER">
          <div class="row-num-wrapper">
            ${isGroupB ? `
              <span class="row-drag-handle narration-group-b-drag" draggable="true" title="Drag to rearrange Group B tab in reconciliation" data-html2canvas-ignore="true">
                <i data-lucide="grip-vertical"></i>
              </span>` : ''}
            <span class="row-num-text"></span>
          </div>
        </td>
        <td data-label="NARRATION" data-col-idx="1">
          <div class="reserved-narration-cell">
            <textarea class="cell-textarea col-narration" rows="1"></textarea>
          </div>
        </td>
        <td data-label="1" data-col-idx="2">
          <input type="text" class="cell-input col-1 reserved-input" readonly tabindex="-1" value="—">
        </td>
        <td data-label="2" data-col-idx="3">
          <input type="text" class="cell-input col-2 reserved-input" readonly tabindex="-1" value="—">
        </td>
        <td data-label="3" data-col-idx="4">
          <input type="text" class="cell-input col-3 reserved-input" readonly tabindex="-1" value="—">
        </td>
        <td class="computed-cell col-4-display reserved-col-4" data-label="4" data-col-idx="5"></td>
        <td class="no-capture-cell" data-html2canvas-ignore="true">
          <div class="row-actions-cell">
            <button type="button" class="row-palette-btn narration-palette-btn" title="Highlight row">
              <i data-lucide="palette"></i>
            </button>
            <button type="button" class="reserved-remove-btn">
              <i data-lucide="trash-2"></i>
            </button>
            <button type="button" class="row-transfer-btn reserved-transfer-btn">
              <i data-lucide="arrow-right-left"></i>
            </button>
            <button type="button" class="reserved-jump-btn">
              <i data-lucide="arrow-up-right"></i>
            </button>
          </div>
        </td>
      `;

      tr.querySelector('.row-num-text').textContent = String(rowNum);
      const narrationInput = tr.querySelector('.col-narration');
      narrationInput.placeholder = `${cfg.defaultName}...`;
      narrationInput.value = tabName;
      tr.querySelectorAll('.reserved-input').forEach(inp => {
        inp.title = `Calculated in ${tabName} (Group ${cfg.group})`;
      });
      tr.querySelector('.reserved-col-4').title = `Auto-calculated from ${tabName}`;
      tr.querySelector('.narration-palette-btn').setAttribute('data-tab-id', tabId);
      const remBtn = tr.querySelector('.reserved-remove-btn');
      remBtn.setAttribute('data-tab-id', tabId);
      remBtn.title = `Delete ${tabName}`;
      const trfBtn = tr.querySelector('.reserved-transfer-btn');
      trfBtn.setAttribute('data-tab-id', tabId);
      trfBtn.title = `Transfer ${tabName} data`;
      const jmpBtn = tr.querySelector('.reserved-jump-btn');
      jmpBtn.setAttribute('data-jump-tab', tabId);
      jmpBtn.title = `Open ${tabName}`;

      // Allow editing Narration column to rename the tab
      narrationInput.addEventListener('input', () => {
        narrationInput.style.height = 'auto';
        narrationInput.style.height = (narrationInput.scrollHeight + 2) + 'px';
      });
      narrationInput.addEventListener('change', () => {
        const newName = narrationInput.value.trim() || cfg.defaultName;
        renameTab(tabId, newName);
      });

      // Jump button opens corresponding sub-tab
      tr.querySelector('.reserved-jump-btn').addEventListener('click', () => {
        switchView(tabId);
      });

      // Delete Tab action button
      tr.querySelector('.reserved-remove-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteDynamicTab(tabId);
      });

      // Drag and drop for Group B tab rows in Narration table
      if (isGroupB) {
        const handle = tr.querySelector('.narration-group-b-drag');
        if (handle) {
          handle.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            draggedNarrationTabId = tabId;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', tabId);
            tr.classList.add('is-dragging');
          });

          handle.addEventListener('dragend', () => {
            tr.classList.remove('is-dragging');
            tableBody.querySelectorAll('tr').forEach(r => {
              r.classList.remove('drag-over-top', 'drag-over-bottom', 'is-dragging');
            });
            draggedNarrationTabId = null;
          });
        }

        tr.addEventListener('dragover', (e) => {
          if (!draggedNarrationTabId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = tr.getBoundingClientRect();
          const isAbove = e.clientY < rect.top + rect.height / 2;
          tr.classList.toggle('drag-over-top', isAbove);
          tr.classList.toggle('drag-over-bottom', !isAbove);
        });

        tr.addEventListener('dragleave', () => {
          tr.classList.remove('drag-over-top', 'drag-over-bottom');
        });

        tr.addEventListener('drop', (e) => {
          if (!draggedNarrationTabId) return;
          e.preventDefault();
          tr.classList.remove('drag-over-top', 'drag-over-bottom');
          if (draggedNarrationTabId === tabId) return;

          const fromIdx = tabsConfig.findIndex(t => t.id === draggedNarrationTabId);
          const toIdx = tabsConfig.findIndex(t => t.id === tabId);
          if (fromIdx === -1 || toIdx === -1) return;

          recordNarrationUndoState();

          const rect = tr.getBoundingClientRect();
          const isAbove = e.clientY < rect.top + rect.height / 2;

          const movedTab = tabsConfig.splice(fromIdx, 1)[0];
          let insertIdx;
          if (fromIdx < toIdx) {
            insertIdx = isAbove ? toIdx - 1 : toIdx;
          } else {
            insertIdx = isAbove ? toIdx : toIdx + 1;
          }
          tabsConfig.splice(insertIdx, 0, movedTab);

          // Re-index tab numbers (1..N) to match sequence
          tabsConfig.forEach((t, idx) => {
            t.num = idx + 1;
          });
          state.tabsConfig = tabsConfig;

          buildReservedRows();
          buildSidebar();
          calculateReconciliation(true);
          saveStateAndSync();
          showToast('Group B tabs rearranged.');
        });
      }

      tableBody.appendChild(tr);
    });

    // Rebuild manual rows
    manualRowsData.forEach(r => createManualRowElement(r));

    refreshIcons(tableBody);
  }

  // Build Manual Row (Row after reserved rows)
  function createManualRowElement(data = { narration: '', c1: '', c2: '', c3: '', shade: '' }) {
    const tr = document.createElement('tr');
    tr.className = 'manual-row';
    if (data.shade) tr.setAttribute('data-row-shade', data.shade);

    const c1Val = data.c1 !== undefined && data.c1 !== null ? data.c1 : '';
    const c2Val = data.c2 !== undefined && data.c2 !== null ? data.c2 : '';
    const c3Val = data.c3 !== undefined && data.c3 !== null ? data.c3 : '';

    tr.innerHTML = `
      <td class="row-num-cell" data-label="NUMBER">
        <div class="row-num-wrapper">
          <span class="row-num-text"></span>
        </div>
      </td>
      <td data-label="NARRATION" data-col-idx="1">
        <textarea class="cell-textarea col-narration" placeholder="Enter narration..." rows="1"></textarea>
      </td>
      <td data-label="1" data-col-idx="2">
        <input type="text" inputmode="decimal" class="cell-input col-1" placeholder="">
      </td>
      <td data-label="2" data-col-idx="3">
        <input type="text" inputmode="decimal" class="cell-input col-2" placeholder="">
      </td>
      <td data-label="3" data-col-idx="4">
        <input type="text" inputmode="decimal" class="cell-input col-3" placeholder="">
      </td>
      <td class="computed-cell col-4-display" data-label="4" data-col-idx="5"></td>
      <td class="no-capture-cell" style="text-align: center;" data-html2canvas-ignore="true">
        <div class="row-actions-cell">
          <button type="button" class="row-palette-btn manual-palette-btn" title="Change row color">
            <i data-lucide="palette"></i>
          </button>
          <button type="button" class="delete-row-btn manual-delete-btn" title="Delete Row">
            <i data-lucide="trash-2"></i>
          </button>
          <button type="button" class="row-transfer-btn manual-transfer-btn" title="Transfer Row">
            <i data-lucide="arrow-right-left"></i>
          </button>
        </div>
      </td>
    `;

    tr.querySelector('.col-narration').value = data.narration || '';
    tr.querySelector('.col-1').value = c1Val;
    tr.querySelector('.col-2').value = c2Val;
    tr.querySelector('.col-3').value = c3Val;

    // Event listeners
    const numInputs = tr.querySelectorAll('.cell-input.col-1, .cell-input.col-2, .cell-input.col-3');
    numInputs.forEach(input => {
      input.addEventListener('input', () => {
        input.value = input.value.replace(/[^0-9.-]/g, '');
        handleCellEditingActivity();
        calculateReconciliation(true);
      });
      input.addEventListener('blur', () => {
        calculateReconciliation(true);
        flushPendingSync();
      });
    });

    const narrationInput = tr.querySelector('.col-narration');
    narrationInput.addEventListener('input', () => {
      narrationInput.style.height = 'auto';
      narrationInput.style.height = (narrationInput.scrollHeight + 2) + 'px';
      handleCellEditingActivity();
      saveStateAndSync();
    });
    narrationInput.addEventListener('blur', flushPendingSync);

    // Delete manual row directly
    tr.querySelector('.manual-delete-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      recordNarrationUndoState();
      clearRowSelection();
      tr.remove();
      updateRowIndices();
      calculateReconciliation(true);
      flushPendingSync();
      showToast('Row deleted.');
    });

    tableBody.appendChild(tr);
    refreshIcons(tr);
    return tr;
  }

  // Re-index all row numbers
  function updateRowIndices() {
    const rows = tableBody.querySelectorAll('tr');
    rows.forEach((row, index) => {
      const numCell = row.querySelector('.row-num-text') || row.querySelector('.row-num-cell');
      if (numCell) numCell.textContent = index + 1;
    });
  }

  // --- Sub-Tab View Rendering ---

  function renderActiveSubTabView() {
    if (!currentView.startsWith('tab')) return;

    const tabId = currentView;
    const cfg = tabsConfig.find(t => t.id === tabId);
    if (!cfg) {
      switchView('narration');
      return;
    }

    const meta = state.tabsMeta[tabId] || { name: cfg.defaultName, date: new Date().toISOString().split('T')[0], group: cfg.group };
    const rows = state.tabsData[tabId] || [];

    // Header Controls
    subTabTitleDisplay.textContent = meta.name;
    subTabTitleInput.value = meta.name;
    subTabDateInput.value = meta.date || new Date().toISOString().split('T')[0];

    // Group Badge
    if (subTabGroupBadge) {
      subTabGroupBadge.className = `subtab-group-badge badge-${cfg.group.toLowerCase()}`;
      subTabGroupBadge.textContent = `Group ${cfg.group}`;
    }

    // Show "Save to Backup" button only for Group A tabs
    if (subTabSaveBackupBtn) {
      if (cfg.group === 'A') subTabSaveBackupBtn.classList.remove('hidden');
      else subTabSaveBackupBtn.classList.add('hidden');
    }

    // Calculate Sub-tab Metrics
    const subResult = calculateSubTab(tabId);

    // Render Metric Cards
    renderSubTabMetricCards(cfg, subResult);

    // Render Table Head
    renderSubTabTableHead(cfg);

    // Render Table Body
    renderSubTabTableBody(cfg, rows);

    // Render Table Foot
    renderSubTabTableFoot(cfg, subResult);

    refreshIcons();
    adjustAllTextareaHeights();
  }

  function renderSubTabMetricCards(cfg, subResult) {
    if (!subTabMetricsArea) return;

    if (subTabMetricsArea.getAttribute('data-tab-group') !== cfg.group) {
      subTabMetricsArea.setAttribute('data-tab-group', cfg.group);

      if (cfg.group === 'A') {
        subTabMetricsArea.innerHTML = `
          <div class="metric-card">
            <span class="metric-card-label">Gold Given</span>
            <span class="metric-card-val" id="metricGivenGoldVal">—</span>
          </div>
          <div class="metric-card">
            <span class="metric-card-label">Col 3 Total</span>
            <span class="metric-card-val" id="metricCol3Val">—</span>
          </div>
          <div class="metric-card">
            <span class="metric-card-label">REC'D (Col 2 + Col 3)</span>
            <span class="metric-card-val" id="metricRecdVal">—</span>
          </div>
          <div class="metric-card">
            <span class="metric-card-label">Col 4 Total</span>
            <span class="metric-card-val" id="metricCol4Val">—</span>
          </div>
          <div class="metric-card highlight loss-card">
            <span class="metric-card-label">Net Calculated Loss</span>
            <span class="metric-card-val" id="metricLossVal">—</span>
          </div>
        `;
      } else if (cfg.group === 'B') {
        subTabMetricsArea.innerHTML = `
          <div class="metric-card">
            <span class="metric-card-label">Total Item Entries</span>
            <span class="metric-card-val" id="metricItemEntriesVal">0</span>
          </div>
          <div class="metric-card highlight">
            <span class="metric-card-label">Total Col 2 (Amount / Value 1)</span>
            <span class="metric-card-val" id="metricTotalCol2Val">—</span>
          </div>
        `;
      } else if (cfg.group === 'C') {
        subTabMetricsArea.innerHTML = `
          <div class="metric-card">
            <span class="metric-card-label">Total Input Value A</span>
            <span class="metric-card-val" id="metricTotalAVal">—</span>
          </div>
          <div class="metric-card">
            <span class="metric-card-label">Total Input Value B</span>
            <span class="metric-card-val" id="metricTotalBVal">—</span>
          </div>
          <div class="metric-card highlight">
            <span class="metric-card-label">Total Net Difference</span>
            <span class="metric-card-val" id="metricNetDiffVal">—</span>
          </div>
        `;
      }
    }

    updateSubTabMetricValues(cfg, subResult);
  }

  function updateSubTabMetricValues(cfg, subResult) {
    if (cfg.group === 'A') {
      const given = document.getElementById('metricGivenGoldVal');
      const col3 = document.getElementById('metricCol3Val');
      const recd = document.getElementById('metricRecdVal');
      const col4 = document.getElementById('metricCol4Val');
      const loss = document.getElementById('metricLossVal');
      if (given) given.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '—';
      if (col3) col3.textContent = subResult.hasData ? formatExact(subResult.totalCol3) : '—';
      if (recd) recd.textContent = subResult.hasData ? formatExact(subResult.recd) : '—';
      if (col4) col4.textContent = subResult.hasData ? formatExact(subResult.totalCol4) : '—';
      if (loss) loss.textContent = subResult.hasData ? formatExact(subResult.netLoss) : '—';
    } else if (cfg.group === 'B') {
      const entries = document.getElementById('metricItemEntriesVal');
      const totalCol2 = document.getElementById('metricTotalCol2Val');
      if (entries) entries.textContent = state.tabsData[cfg.id]?.length || 0;
      if (totalCol2) totalCol2.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '—';
    } else if (cfg.group === 'C') {
      const totalA = document.getElementById('metricTotalAVal');
      const totalB = document.getElementById('metricTotalBVal');
      const netDiff = document.getElementById('metricNetDiffVal');
      if (totalA) totalA.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '—';
      if (totalB) totalB.textContent = subResult.hasData ? formatExact(subResult.totalCol3) : '—';
      if (netDiff) netDiff.textContent = subResult.hasData ? formatExact(subResult.totalDiff) : '—';
    }
  }

  function renderSubTabTableHead(cfg) {
    if (!subTabTableHead) return;
    if (subTabTable) subTabTable.setAttribute('data-tab-group', cfg.group);
    if (subTabTableHead.getAttribute('data-tab-group') === cfg.group) return;
    subTabTableHead.setAttribute('data-tab-group', cfg.group);

    if (cfg.group === 'A') {
      subTabTableHead.innerHTML = `
        <tr>
          <th class="col-num-th">No.</th>
          <th class="col-narration-th" data-col-idx="1">Item Name</th>
          <th class="col-photo-th">Photo</th>
          <th class="col-val-th" data-col-idx="2">2</th>
          <th class="col-val-th" data-col-idx="3">3</th>
          <th class="col-val-th" data-col-idx="4">4</th>
          <th class="col-action-th no-capture-cell" data-html2canvas-ignore="true">Action</th>
        </tr>
      `;
    } else if (cfg.group === 'B') {
      subTabTableHead.innerHTML = `
        <tr>
          <th class="col-num-th">No.</th>
          <th class="col-narration-th" data-col-idx="1">Order / Item Name</th>
          <th class="col-val-th" data-col-idx="2">Amount / Value 1</th>
          <th class="col-val-th" data-col-idx="3">Value 2 (Ref)</th>
          <th class="col-val-th" data-col-idx="4">Value 3 (Ref)</th>
          <th class="col-action-th no-capture-cell" data-html2canvas-ignore="true">Action</th>
        </tr>
      `;
    } else if (cfg.group === 'C') {
      subTabTableHead.innerHTML = `
        <tr>
          <th class="col-num-th">No.</th>
          <th class="col-narration-th" data-col-idx="1">DROM / Item Name</th>
          <th class="col-val-th" data-col-idx="2">Input Value A</th>
          <th class="col-val-th" data-col-idx="3">Input Value B</th>
          <th class="col-val-th" data-col-idx="4">Difference</th>
          <th class="col-action-th no-capture-cell" data-html2canvas-ignore="true">Action</th>
        </tr>
      `;
    }
  }

  function renderSubTabTableBody(cfg, rows) {
    if (!subTabTableBody) return;
    subTabTableBody.innerHTML = '';

    const isGroupB = cfg.group === 'B';

    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      tr.className = `subtab-row ${isGroupB ? 'group-b-subtab-row' : ''}`;
      tr.setAttribute('data-row-idx', idx);
      const shade = r.shade || '';
      if (shade) tr.setAttribute('data-row-shade', shade);

      const rowNumHtml = `
        <td class="row-num-cell" data-label="NUMBER">
          <div class="row-num-wrapper">
            ${isGroupB ? `
              <span class="row-drag-handle subtab-drag-handle" draggable="true" title="Drag to rearrange item" data-html2canvas-ignore="true">
                <i data-lucide="grip-vertical"></i>
              </span>` : ''}
            <span class="row-num-text"></span>
          </div>
        </td>
      `;

      const actionsHtml = `
        <td class="no-capture-cell" style="text-align: center;" data-html2canvas-ignore="true">
          <div class="row-actions-cell">
            <button type="button" class="row-palette-btn subtab-palette-btn" title="Change row color">
              <i data-lucide="palette"></i>
            </button>
            <button type="button" class="delete-row-btn subtab-delete-row-btn" title="Delete Row">
              <i data-lucide="trash-2"></i>
            </button>
            <button type="button" class="row-transfer-btn subtab-transfer-btn" title="Transfer Row">
              <i data-lucide="arrow-right-left"></i>
            </button>
          </div>
        </td>
      `;

      const col2Val = r.col2 !== '' && r.col2 !== undefined && r.col2 !== null ? r.col2 : '';
      const col3Val = r.col3 !== '' && r.col3 !== undefined && r.col3 !== null ? r.col3 : '';
      const col4Val = r.col4 !== '' && r.col4 !== undefined && r.col4 !== null ? r.col4 : '';

      if (cfg.group === 'A') {
        const photoId = r.photoId || '';
        const photoSrc = photoId ? sanitizeImageDataUrl(itemPhotosCache[photoId] || '') : '';
        const hasValidPhoto = Boolean(photoId && photoSrc);
        const photoCellHtml = hasValidPhoto
          ? `<div class="photo-cell-inner">
               <div class="photo-thumb-wrap" title="Hover to preview • Click to replace/crop">
                 <img class="photo-thumb-img" alt="Item photo">
                 <button type="button" class="photo-remove-btn" title="Remove photo" aria-label="Remove photo">&times;</button>
               </div>
             </div>`
          : `<div class="photo-cell-inner">
               <button type="button" class="photo-upload-btn" title="Upload &amp; crop photo" aria-label="Upload photo">
                 <i data-lucide="camera"></i>
               </button>
             </div>`;

        tr.innerHTML = `
          ${rowNumHtml}
          <td data-col-idx="1">
            <textarea class="cell-textarea subtab-col-1" rows="1" placeholder="Item description..."></textarea>
          </td>
          <td class="subtab-photo-cell">
            ${photoCellHtml}
          </td>
          <td data-col-idx="2">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-2" placeholder="">
          </td>
          <td data-col-idx="3">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-3" placeholder="">
          </td>
          <td data-col-idx="4">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-4" placeholder="">
          </td>
          ${actionsHtml}
        `;
        if (hasValidPhoto) {
          const thumbWrap = tr.querySelector('.photo-thumb-wrap');
          const thumbImg = tr.querySelector('.photo-thumb-img');
          if (thumbWrap) thumbWrap.setAttribute('data-photo-id', photoId);
          if (thumbImg) {
            thumbImg.setAttribute('data-photo-id', photoId);
            thumbImg.src = photoSrc;
          }
        }
      } else if (cfg.group === 'B') {
        tr.innerHTML = `
          ${rowNumHtml}
          <td data-col-idx="1">
            <textarea class="cell-textarea subtab-col-1" rows="1" placeholder="Item description..."></textarea>
          </td>
          <td data-col-idx="2">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-2" placeholder="">
          </td>
          <td data-col-idx="3">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-3" placeholder="">
          </td>
          <td data-col-idx="4">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-4" placeholder="">
          </td>
          ${actionsHtml}
        `;
      } else if (cfg.group === 'C') {
        tr.innerHTML = `
          ${rowNumHtml}
          <td data-col-idx="1">
            <textarea class="cell-textarea subtab-col-1" rows="1" placeholder="Item description..."></textarea>
          </td>
          <td data-col-idx="2">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-2" placeholder="">
          </td>
          <td data-col-idx="3">
            <input type="text" inputmode="decimal" class="cell-input subtab-col-3" placeholder="">
          </td>
          <td class="computed-cell subtab-col-diff" data-col-idx="4"></td>
          ${actionsHtml}
        `;
        let rowDiffFormatted = '';
        if (r.col2 !== '' || r.col3 !== '') {
          const a = cleanFloat(r.col2);
          const b = cleanFloat(r.col3);
          rowDiffFormatted = formatExact(a - b);
        }
        const diffCell = tr.querySelector('.subtab-col-diff');
        if (diffCell) diffCell.textContent = rowDiffFormatted;
      }

      tr.querySelector('.row-num-text').textContent = String(idx + 1);
      tr.querySelectorAll('.subtab-palette-btn, .subtab-delete-row-btn, .subtab-transfer-btn').forEach(b => {
        b.setAttribute('data-row-index', String(idx));
      });

      // Input event listeners
      const col1Input = tr.querySelector('.subtab-col-1');
      const col2Input = tr.querySelector('.subtab-col-2');
      const col3Input = tr.querySelector('.subtab-col-3');
      const col4Input = tr.querySelector('.subtab-col-4');
      if (col1Input) col1Input.value = r.col1 || '';
      if (col2Input) col2Input.value = col2Val;
      if (col3Input) col3Input.value = col3Val;
      if (col4Input) col4Input.value = col4Val;

      const handleCellInput = () => {
        const existingPhotoId = state.tabsData[cfg.id][idx]?.photoId || '';
        const updatedRow = {
          col1: col1Input?.value || '',
          col2: col2Input?.value || '',
          col3: col3Input?.value || '',
          col4: col4Input ? col4Input.value : '',
          shade: tr.getAttribute('data-row-shade') || ''
        };
        if (existingPhotoId) updatedRow.photoId = existingPhotoId;
        const tabRows = getSafeProp(state.tabsData, cfg.id);
        if (Array.isArray(tabRows) && Number.isInteger(idx) && idx >= 0 && idx < tabRows.length) {
          tabRows.splice(idx, 1, updatedRow);
        }

        handleCellEditingActivity();
        invalidateSubTab(cfg.id);

        // If Group C, update row difference immediately
        if (cfg.group === 'C') {
          const diffCell = tr.querySelector('.subtab-col-diff');
          if (col2Input.value !== '' || col3Input.value !== '') {
            const a = cleanFloat(col2Input.value);
            const b = cleanFloat(col3Input.value);
            diffCell.textContent = formatExact(a - b);
          } else {
            diffCell.textContent = '';
          }
        }

        // Recalculate Subtab summary in-place
        const newResult = calculateSubTab(cfg.id);
        updateSubTabMetricValues(cfg, newResult);
        updateSubTabTableFootValues(cfg, newResult);
        calculateReconciliation(true);
      };

      if (col1Input) {
        col1Input.addEventListener('input', () => {
          col1Input.style.height = 'auto';
          col1Input.style.height = (col1Input.scrollHeight + 2) + 'px';
          handleCellInput();
        });
      }

      [col2Input, col3Input, col4Input].forEach(inp => {
        if (!inp) return;
        inp.addEventListener('input', () => {
          inp.value = inp.value.replace(/[^0-9.-]/g, '');
          handleCellInput();
        });
        inp.addEventListener('blur', () => {
          handleCellInput();
          flushPendingSync();
        });
      });

      // Group A Photo cell listeners (Upload, Crop, Hover Preview, Remove)
      if (cfg.group === 'A') {
        const uploadBtn = tr.querySelector('.photo-upload-btn');
        if (uploadBtn) {
          uploadBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openPhotoPickerForRow(cfg.id, idx);
          });
        }

        const thumbWrap = tr.querySelector('.photo-thumb-wrap');
        if (thumbWrap) {
          const photoId = thumbWrap.getAttribute('data-photo-id');
          thumbWrap.addEventListener('click', (e) => {
            if (e.target.closest('.photo-remove-btn')) return;
            e.stopPropagation();
            hidePhotoHoverPreview();
            openPhotoPickerForRow(cfg.id, idx);
          });
          thumbWrap.addEventListener('mouseenter', (e) => {
            showPhotoHoverPreview(photoId, col1Input?.value || '', e.clientX, e.clientY);
          });
          thumbWrap.addEventListener('mousemove', (e) => {
            positionPhotoHoverPreview(e.clientX, e.clientY);
          });
          thumbWrap.addEventListener('mouseleave', () => {
            hidePhotoHoverPreview();
          });
        }

        const removePhotoBtn = tr.querySelector('.photo-remove-btn');
        if (removePhotoBtn) {
          removePhotoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            hidePhotoHoverPreview();
            const rowObj = state.tabsData[cfg.id][idx];
            if (!rowObj || !rowObj.photoId) return;
            recordTabUndoState(cfg.id);
            const stack = tabUndoStacks[cfg.id];
            if (stack && stack.length > 0) {
              const lastSnap = stack[stack.length - 1];
              if (lastSnap?.data?.[idx] && itemPhotosCache[rowObj.photoId]) {
                lastSnap.data[idx]._undoPhotoDataUrl = itemPhotosCache[rowObj.photoId];
              }
            }
            const removedPhotoId = rowObj.photoId;
            delete rowObj.photoId;
            deleteItemPhotoIfUnused(removedPhotoId);
            invalidateSubTab(cfg.id);
            renderActiveSubTabView();
            saveStateAndSync();
            flushPendingSync();
            showToast(isPhotoReferencedAnywhere(removedPhotoId)
              ? 'Photo removed from item (kept in backup).'
              : 'Photo deleted from database.');
          });
        }
      }

      // Delete row button
      tr.querySelector('.subtab-delete-row-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        hidePhotoHoverPreview();
        const deletedRow = state.tabsData[cfg.id][idx];
        recordTabUndoState(cfg.id);
        if (deletedRow?.photoId) {
          const stack = tabUndoStacks[cfg.id];
          if (stack && stack.length > 0) {
            const lastSnap = stack[stack.length - 1];
            if (lastSnap?.data?.[idx] && itemPhotosCache[deletedRow.photoId]) {
              lastSnap.data[idx]._undoPhotoDataUrl = itemPhotosCache[deletedRow.photoId];
            }
          }
        }
        clearRowSelection();
        state.tabsData[cfg.id].splice(idx, 1);
        if (deletedRow?.photoId) {
          deleteItemPhotoIfUnused(deletedRow.photoId);
        }
        if (state.tabsData[cfg.id].length === 0) {
          state.tabsData[cfg.id].push({ col1: '', col2: '', col3: '', col4: '', shade: '' });
        }
        invalidateSubTab(cfg.id);
        renderActiveSubTabView();
        calculateReconciliation(true);
        flushPendingSync();
        showToast('Row deleted.');
      });

      // Drag and drop for Group B item rows
      if (isGroupB) {
        const handle = tr.querySelector('.subtab-drag-handle');
        if (handle) {
          handle.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            draggedSubTabRowIndex = idx;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(idx));
            tr.classList.add('is-dragging');
          });

          handle.addEventListener('dragend', () => {
            tr.classList.remove('is-dragging');
            if (subTabTableBody) {
              subTabTableBody.querySelectorAll('tr').forEach(r => {
                r.classList.remove('drag-over-top', 'drag-over-bottom', 'is-dragging');
              });
            }
            draggedSubTabRowIndex = null;
          });
        }

        tr.addEventListener('dragover', (e) => {
          if (draggedSubTabRowIndex === null) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = tr.getBoundingClientRect();
          const isAbove = e.clientY < rect.top + rect.height / 2;
          tr.classList.toggle('drag-over-top', isAbove);
          tr.classList.toggle('drag-over-bottom', !isAbove);
        });

        tr.addEventListener('dragleave', () => {
          tr.classList.remove('drag-over-top', 'drag-over-bottom');
        });

        tr.addEventListener('drop', (e) => {
          if (draggedSubTabRowIndex === null) return;
          e.preventDefault();
          tr.classList.remove('drag-over-top', 'drag-over-bottom');
          const targetIdx = idx;
          if (draggedSubTabRowIndex === targetIdx) return;

          const rect = tr.getBoundingClientRect();
          const isAbove = e.clientY < rect.top + rect.height / 2;

          const tabData = state.tabsData[cfg.id];
          if (!tabData) return;

          recordTabUndoState(cfg.id);

          const movedItem = tabData.splice(draggedSubTabRowIndex, 1)[0];
          let newInsertIdx;
          if (draggedSubTabRowIndex < targetIdx) {
            newInsertIdx = isAbove ? targetIdx - 1 : targetIdx;
          } else {
            newInsertIdx = isAbove ? targetIdx : targetIdx + 1;
          }
          if (newInsertIdx < 0) newInsertIdx = 0;
          if (newInsertIdx > tabData.length) newInsertIdx = tabData.length;

          tabData.splice(newInsertIdx, 0, movedItem);

          invalidateSubTab(cfg.id);
          renderActiveSubTabView();
          calculateReconciliation(true);
          saveStateAndSync();
          showToast('Items rearranged successfully.');
        });
      }

      subTabTableBody.appendChild(tr);
    });

    refreshIcons(subTabTableBody);
  }

  function renderSubTabTableFoot(cfg, subResult) {
    if (!subTabTableFoot) return;

    if (subTabTableFoot.getAttribute('data-tab-group') !== cfg.group) {
      subTabTableFoot.setAttribute('data-tab-group', cfg.group);

      if (cfg.group === 'A') {
        subTabTableFoot.innerHTML = `
          <tr class="summary-tr">
            <td colspan="3" class="summary-label-cell summary-label-left">Gold Given</td>
            <td class="summary-value-cell" id="footTotalGiven"></td>
            <td class="summary-value-cell" id="footTotalCol3"></td>
            <td class="summary-value-cell"></td>
            <td class="no-capture-cell summary-spacer-cell" data-html2canvas-ignore="true"></td>
          </tr>
          <tr class="summary-tr summary-recd-tr">
            <td colspan="3" class="summary-label-cell summary-label-left">Received (Col 2 + Col 3)</td>
            <td class="summary-value-cell"></td>
            <td class="summary-value-cell summary-accent-val" id="footRecd"></td>
            <td class="summary-value-cell" id="footCol4"></td>
            <td class="no-capture-cell summary-spacer-cell" data-html2canvas-ignore="true"></td>
          </tr>
          <tr class="summary-tr summary-loss-tr">
            <td colspan="5" class="summary-label-cell summary-loss-label" id="footLossLabel">Net Loss</td>
            <td class="summary-value-cell summary-loss-val" id="footLossVal"></td>
            <td class="no-capture-cell summary-spacer-cell" data-html2canvas-ignore="true"></td>
          </tr>
        `;
      } else if (cfg.group === 'B') {
        subTabTableFoot.innerHTML = `
          <tr class="summary-tr summary-recd-tr">
            <td colspan="2" class="summary-label-cell summary-label-left">Total</td>
            <td class="summary-value-cell summary-accent-val" id="footTotalCol2"></td>
            <td class="summary-value-cell summary-muted-val">—</td>
            <td class="summary-value-cell summary-muted-val">—</td>
            <td class="no-capture-cell summary-spacer-cell" data-html2canvas-ignore="true"></td>
          </tr>
        `;
      } else if (cfg.group === 'C') {
        subTabTableFoot.innerHTML = `
          <tr class="summary-tr summary-recd-tr">
            <td colspan="2" class="summary-label-cell summary-label-left">Total</td>
            <td class="summary-value-cell" id="footTotalA"></td>
            <td class="summary-value-cell" id="footTotalB"></td>
            <td class="summary-value-cell summary-accent-val" id="footTotalDiff"></td>
            <td class="no-capture-cell summary-spacer-cell" data-html2canvas-ignore="true"></td>
          </tr>
        `;
      }
    }

    updateSubTabTableFootValues(cfg, subResult);
  }

  function updateSubTabTableFootValues(cfg, subResult) {
    if (cfg.group === 'A') {
      const g = document.getElementById('footTotalGiven');
      const c3 = document.getElementById('footTotalCol3');
      const recd = document.getElementById('footRecd');
      const c4 = document.getElementById('footCol4');
      const loss = document.getElementById('footLossVal');
      if (g) g.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '';
      if (c3) c3.textContent = subResult.hasData ? formatExact(subResult.totalCol3) : '';
      if (recd) recd.textContent = subResult.hasData ? formatExact(subResult.recd) : '';
      if (c4) c4.textContent = subResult.hasData ? formatExact(subResult.totalCol4) : '';
      if (loss) loss.textContent = subResult.hasData ? formatExact(subResult.netLoss) : '';
    } else if (cfg.group === 'B') {
      const t2 = document.getElementById('footTotalCol2');
      if (t2) t2.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '';
    } else if (cfg.group === 'C') {
      const a = document.getElementById('footTotalA');
      const b = document.getElementById('footTotalB');
      const diff = document.getElementById('footTotalDiff');
      if (a) a.textContent = subResult.hasData ? formatExact(subResult.totalCol2) : '';
      if (b) b.textContent = subResult.hasData ? formatExact(subResult.totalCol3) : '';
      if (diff) diff.textContent = subResult.hasData ? formatExact(subResult.totalDiff) : '';
    }
  }

  // --- View Switching System ---

  function switchView(viewId) {
    currentView = viewId;
    hidePhotoHoverPreview();
    activeEditSnapshot = null;
    activeEditTabId = null;
    clearTimeout(editDebounceTimer);
    if (typeof clearRowSelection === 'function') clearRowSelection();
    if (typeof clearCellSelection === 'function') clearCellSelection();
    lastFocusedSubTabCell = null;

    if (viewId === 'narration') {
      narrationView.classList.remove('hidden');
      subTabContentArea.classList.add('hidden');
      if (backupsView) backupsView.classList.add('hidden');
      if (differenceView) differenceView.classList.add('hidden');
      calculateReconciliation(false);
      adjustAllTextareaHeights();
    } else if (viewId === 'backups') {
      narrationView.classList.add('hidden');
      subTabContentArea.classList.add('hidden');
      if (differenceView) differenceView.classList.add('hidden');
      if (backupsView) backupsView.classList.remove('hidden');
      renderBackupsView();
    } else if (viewId === 'difference') {
      narrationView.classList.add('hidden');
      subTabContentArea.classList.add('hidden');
      if (backupsView) backupsView.classList.add('hidden');
      if (differenceView) differenceView.classList.remove('hidden');
      renderDifferenceView();
    } else {
      narrationView.classList.add('hidden');
      if (backupsView) backupsView.classList.add('hidden');
      if (differenceView) differenceView.classList.add('hidden');
      subTabContentArea.classList.remove('hidden');
      renderActiveSubTabView();
    }

    // Collapse mobile navigation drawer on selection
    if (leftSidebarTabs) {
      leftSidebarTabs.classList.remove('expanded-mobile');
    }

    // Update Sidebar active state & Undo button state
    updateSidebarUI();
    updateUndoButtonsUI();

    refreshIcons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // --- Left Sidebar Tab Switcher (Grouped with Add Tab Buttons) ---

  function buildSidebar() {
    if (!sidebarTabsList) return;
    renderSidebarSheetList();

    const sidebarHeaderBar = document.getElementById('sidebarHeaderBar');
    const toggleMobileNav = (e) => {
      if (window.innerWidth > 992) return;
      if (e) e.stopPropagation();
      if (leftSidebarTabs) {
        leftSidebarTabs.classList.toggle('expanded-mobile');
      }
    };

    if (sidebarHeaderBar) {
      sidebarHeaderBar.onclick = toggleMobileNav;
    } else if (mobileSidebarToggleBtn && leftSidebarTabs) {
      mobileSidebarToggleBtn.onclick = toggleMobileNav;
    }
  }

  function renderSidebarSheetList() {
    if (!sidebarTabsList) return;
    sidebarTabsList.innerHTML = '';

    // 1. Home Narration Tab Button
    const narrationBtn = document.createElement('button');
    narrationBtn.className = `sidebar-tab-btn sidebar-primary-btn ${currentView === 'narration' ? 'active' : ''}`;
    narrationBtn.setAttribute('data-sidebar-id', 'narration');
    narrationBtn.innerHTML = `
      <div class="sidebar-tab-left">
        <i data-lucide="file-spreadsheet" class="sidebar-nav-icon"></i>
        <span class="sidebar-tab-name">Reconciliation</span>
      </div>
    `;
    narrationBtn.addEventListener('click', () => {
      switchView('narration');
    });
    sidebarTabsList.appendChild(narrationBtn);

    // 2. Group A Monthly Backups Navigation Button
    const backupsBtn = document.createElement('button');
    backupsBtn.className = `sidebar-tab-btn sidebar-primary-btn sidebar-backups-btn ${currentView === 'backups' ? 'active' : ''}`;
    backupsBtn.setAttribute('data-sidebar-id', 'backups');
    backupsBtn.innerHTML = `
      <div class="sidebar-tab-left">
        <i data-lucide="archive" class="sidebar-nav-icon sidebar-backups-icon"></i>
        <span class="sidebar-tab-name">Monthly Backups</span>
      </div>
    `;
    backupsBtn.addEventListener('click', () => {
      switchView('backups');
    });
    sidebarTabsList.appendChild(backupsBtn);

    // 3. Standalone Difference Sheet Navigation Button
    const differenceBtn = document.createElement('button');
    differenceBtn.className = `sidebar-tab-btn sidebar-primary-btn sidebar-difference-btn ${currentView === 'difference' ? 'active' : ''}`;
    differenceBtn.setAttribute('data-sidebar-id', 'difference');
    differenceBtn.innerHTML = `
      <div class="sidebar-tab-left">
        <i data-lucide="calculator" class="sidebar-nav-icon sidebar-difference-icon"></i>
        <span class="sidebar-tab-name">Difference</span>
      </div>
    `;
    differenceBtn.addEventListener('click', () => {
      switchView('difference');
    });
    sidebarTabsList.appendChild(differenceBtn);

    // Groups A, B, and C definitions
    const groups = [
      { key: 'A', name: 'Group A', desc: 'Metal & Loss', badgeClass: 'badge-a' },
      { key: 'B', name: 'Group B', desc: 'Orders', badgeClass: 'badge-b' },
      { key: 'C', name: 'Group C', desc: 'Deductions', badgeClass: 'badge-c' }
    ];

    groups.forEach(grp => {
      const grpTabs = tabsConfig.filter(t => t.group === grp.key);

      const sectionEl = document.createElement('div');
      sectionEl.className = 'sidebar-group-section';

      const headerEl = document.createElement('div');
      headerEl.className = 'sidebar-group-header';
      headerEl.innerHTML = `
        <div class="sidebar-group-title">
          <span class="sidebar-group-dot dot-${grp.key.toLowerCase()}"></span>
          <span class="sidebar-group-label">${grp.name}</span>
          <span class="sidebar-group-sub">${grp.desc}</span>
        </div>
        <button class="sidebar-group-add-btn btn-grp-${grp.key.toLowerCase()}" title="Add sheet to ${grp.name}" aria-label="Add sheet to ${grp.name}" data-group-add="${grp.key}">
          <i data-lucide="plus"></i>
        </button>
      `;

      headerEl.querySelector('.sidebar-group-add-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        createDynamicTab(grp.key);
      });

      sectionEl.appendChild(headerEl);

      // Group Tabs
      grpTabs.forEach(cfg => {
        const meta = state.tabsMeta[cfg.id] || { name: cfg.defaultName };
        const subResult = calculateSubTab(cfg.id);

        const btn = document.createElement('button');
        btn.className = `sidebar-tab-btn ${currentView === cfg.id ? 'active' : ''}`;
        btn.setAttribute('data-sidebar-id', cfg.id);

        btn.innerHTML = `
          <div class="sidebar-tab-left">
            <span class="sidebar-dot"></span>
            <span class="sidebar-tab-name"></span>
          </div>
        `;
        btn.querySelector('.sidebar-tab-name').textContent = meta.name;
        if (subResult.narrationOutput) {
          const valSpan = document.createElement('span');
          valSpan.className = 'sidebar-tab-val';
          valSpan.textContent = subResult.narrationOutput;
          btn.appendChild(valSpan);
        }

        btn.addEventListener('click', () => {
          switchView(cfg.id);
        });

        sectionEl.appendChild(btn);
      });

      sidebarTabsList.appendChild(sectionEl);
    });

    updateMobileActiveSheetLabel();
    refreshIcons(sidebarTabsList);
  }

  function updateMobileActiveSheetLabel() {
    const labelEl = document.getElementById('mobileActiveSheetLabel');
    if (!labelEl) return;
    if (currentView === 'narration') {
      labelEl.textContent = 'Reconciliation';
    } else if (currentView === 'backups') {
      labelEl.textContent = 'Monthly Backups';
    } else if (currentView === 'difference') {
      labelEl.textContent = 'Difference';
    } else {
      const cfg = tabsConfig.find(t => t.id === currentView);
      labelEl.textContent = state.tabsMeta[currentView]?.name || cfg?.defaultName || 'Sheet';
    }
  }

  // In-place update of sidebar calculated values
  function updateSidebarValues() {
    if (!sidebarTabsList) return;
    for (let i = 0; i < tabsConfig.length; i++) {
      const cfg = tabsConfig[i];
      const subResult = calculateSubTab(cfg.id);
      const btn = sidebarTabsList.querySelector(`[data-sidebar-id="${cfg.id}"]`);
      if (btn) {
        let valSpan = btn.querySelector('.sidebar-tab-val');
        const valText = subResult.narrationOutput || '';
        if (valText) {
          if (!valSpan) {
            valSpan = document.createElement('span');
            valSpan.className = 'sidebar-tab-val';
            btn.appendChild(valSpan);
          }
          if (valSpan.textContent !== valText) {
            valSpan.textContent = valText;
          }
        } else if (valSpan) {
          valSpan.remove();
        }
      }
    }
  }

  // In-place update of sidebar tab names without DOM recreation
  function updateSidebarTabNames() {
    if (!sidebarTabsList) return;
    for (let i = 0; i < tabsConfig.length; i++) {
      const cfg = tabsConfig[i];
      const btn = sidebarTabsList.querySelector(`[data-sidebar-id="${cfg.id}"]`);
      if (btn) {
        const nameSpan = btn.querySelector('.sidebar-tab-name');
        const name = state.tabsMeta[cfg.id]?.name || cfg.defaultName;
        if (nameSpan && nameSpan.textContent !== name) {
          nameSpan.textContent = name;
        }
      }
    }
    updateMobileActiveSheetLabel();
  }

  function updateSidebarUI() {
    if (!sidebarTabsList) return;
    const allBtns = sidebarTabsList.querySelectorAll('.sidebar-tab-btn');
    allBtns.forEach(btn => {
      const id = btn.getAttribute('data-sidebar-id');
      if (id === currentView) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });
    updateMobileActiveSheetLabel();
  }

  // --- Renaming Tabs (Global Sync) ---

  function renameTab(tabId, newName) {
    const meta = getSafeProp(state.tabsMeta, tabId);
    if (!newName || !meta) return;
    if (meta.name === newName) return;

    recordTabUndoState(tabId);
    meta.name = newName;

    // Update subtab header if active
    if (currentView === tabId) {
      subTabTitleDisplay.textContent = newName;
      subTabTitleInput.value = newName;
    }

    // Update Narration row narration textarea in-place
    const cfg = tabsConfig.find(t => t.id === tabId);
    if (cfg) {
      const rowEl = tableBody.querySelector(`tr[data-reserved-row="${cfg.num}"]`);
      if (rowEl) {
        const txt = rowEl.querySelector('.col-narration');
        if (txt && txt.value !== newName) txt.value = newName;
      }
    }

    // Update sidebar navigation list in-place
    updateSidebarTabNames();

    saveStateAndSync();
    flushPendingSync();
    showToast(`Tab renamed to "${newName}"`);
  }

  // Header Title Edit in Sub-Tab
  if (editTabNameBtn && subTabTitleInput && subTabTitleDisplay) {
    const beginHeaderRename = () => {
      subTabTitleDisplay.classList.add('hidden');
      subTabTitleInput.classList.remove('hidden');
      subTabTitleInput.focus();
      subTabTitleInput.select();
    };
    editTabNameBtn.addEventListener('click', beginHeaderRename);
    subTabTitleDisplay.addEventListener('click', beginHeaderRename);

    const commitHeaderRename = () => {
      const newName = subTabTitleInput.value.trim() || state.tabsMeta[currentView]?.name;
      renameTab(currentView, newName);
      subTabTitleInput.classList.add('hidden');
      subTabTitleDisplay.classList.remove('hidden');
      subTabTitleDisplay.textContent = newName;
    };

    subTabTitleInput.addEventListener('blur', commitHeaderRename);
    subTabTitleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') commitHeaderRename();
      else if (e.key === 'Escape') {
        subTabTitleInput.value = state.tabsMeta[currentView]?.name;
        subTabTitleInput.classList.add('hidden');
        subTabTitleDisplay.classList.remove('hidden');
      }
    });
  }

  // Subtab Date Change Listener
  if (subTabDateInput) {
    subTabDateInput.addEventListener('input', () => {
      if (currentView.startsWith('tab')) {
        recordTabUndoState(currentView);
        const meta = getSafeProp(state.tabsMeta, currentView);
        if (meta) meta.date = subTabDateInput.value;
        saveStateAndSync();
      }
    });
  }

  // Subtab Dynamic Row Management (+ Add Row / + Add Item)
  function handleAddSubTabRow() {
    if (!currentView.startsWith('tab')) return;
    const tabId = currentView;
    recordTabUndoState(tabId);
    if (!getSafeProp(state.tabsData, tabId)) {
      setSafeProp(state.tabsData, tabId, []);
    }
    getSafeProp(state.tabsData, tabId).push({ col1: '', col2: '', col3: '', col4: '' });
    invalidateSubTab(tabId);
    renderActiveSubTabView();
    calculateReconciliation(true);
    flushPendingSync();
    showToast('New item added.');

    // Auto-focus the newly added row description input
    setTimeout(() => {
      const rows = subTabTableBody ? subTabTableBody.querySelectorAll('tr') : [];
      if (rows.length > 0) {
        const lastRow = rows[rows.length - 1];
        const textarea = lastRow.querySelector('.subtab-col-1');
        if (textarea) {
          textarea.focus();
          textarea.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }, 50);
  }

  if (subTabAddRowBtn) {
    subTabAddRowBtn.addEventListener('click', handleAddSubTabRow);
  }
  if (subTabBottomAddRowBtn) {
    subTabBottomAddRowBtn.addEventListener('click', handleAddSubTabRow);
  }

  // Subtab Reset (Clears only active sub-tab)
  if (subTabResetBtn) {
    subTabResetBtn.addEventListener('click', () => {
      if (!currentView.startsWith('tab')) return;
      const meta = state.tabsMeta[currentView];
      const tabName = meta?.name || 'this sub-sheet';

      showConfirmModal(
        `Reset ${tabName}?`,
        `This action will clear all row entries in "${tabName}" without affecting other tabs or the main Narration sheet.`,
        () => {
          recordTabUndoState(currentView);
          deletePhotosForRows(getSafeProp(state.tabsData, currentView));
          setSafeProp(state.tabsData, currentView, [
            { col1: '', col2: '', col3: '', col4: '' },
            { col1: '', col2: '', col3: '', col4: '' },
            { col1: '', col2: '', col3: '', col4: '' }
          ]);
          invalidateSubTab(currentView);
          renderActiveSubTabView();
          calculateReconciliation(true);
          flushPendingSync();
          showToast(`"${tabName}" data cleared.`);
        }
      );
    });
  }

  // Subtab Back to Narration
  if (subTabBackBtn) {
    subTabBackBtn.addEventListener('click', () => switchView('narration'));
  }

  // --- Narration Action Buttons ---

  // Add Manual Row
  const handleAddManualRow = () => {
    recordNarrationUndoState();
    createManualRowElement();
    updateRowIndices();
    calculateReconciliation(true);
    flushPendingSync();
    adjustAllTextareaHeights();
    showToast('Extra row added.');
  };

  if (addRowBtn) addRowBtn.addEventListener('click', handleAddManualRow);
  if (addBottomRowBtn) addBottomRowBtn.addEventListener('click', handleAddManualRow);

  // Narration Reset Button
  if (resetTableBtn) {
    resetTableBtn.addEventListener('click', () => {
      showConfirmModal(
        'Reset Narration Table?',
        'This will clear manual rows and reset Document Date, Ref, and Physical Stock. Sub-sheet data will remain safe.',
        () => {
          recordNarrationUndoState();
          // Remove manual rows
          const manualRows = tableBody.querySelectorAll('tr:not([data-reserved-row])');
          manualRows.forEach(r => r.remove());

          // Reset inputs
          physicalStockInput.value = '';
          referenceInput.value = '';
          docDateInput.value = new Date().toISOString().split('T')[0];

          updateRowIndices();
          calculateReconciliation(true);
          flushPendingSync();
          adjustAllTextareaHeights();
          showToast('Narration table reset.');
        }
      );
    });
  }

  // Narration Document Inputs
  physicalStockInput.addEventListener('input', () => {
    physicalStockInput.value = physicalStockInput.value.replace(/[^0-9.-]/g, '');
    handleCellEditingActivity();
    calculateReconciliation(true);
  });
  physicalStockInput.addEventListener('blur', () => {
    calculateReconciliation(true);
    flushPendingSync();
  });
  referenceInput.addEventListener('input', () => {
    handleCellEditingActivity();
    calculateReconciliation(true);
  });
  referenceInput.addEventListener('blur', flushPendingSync);
  docDateInput.addEventListener('input', () => {
    handleCellEditingActivity();
    calculateReconciliation(true);
  });
  docDateInput.addEventListener('blur', flushPendingSync);

  // --- Three-Tier Real-Time Synchronization Engine ---
  // Tier 1: LocalStorage + BroadcastChannel for instant same-device sync (<1ms)
  // Tier 2: Firebase Realtime Database for multi-device cloud persistence
  // Tier 3: Supabase Realtime Channel for multi-client websocket subscriptions & broadcasts

  const syncDeviceId = 'dev_' + Math.random().toString(36).substring(2, 9);
  let lastAppliedRemoteTimestamp = 0;
  let syncDebounceTimer = null;
  let isLocalUpdate = false;

  function updateSyncStatus(statusClass, text) {
    if (!syncBadge || !syncStatusText) return;
    syncBadge.className = 'sync-status-badge ' + statusClass;
    syncStatusText.textContent = text;

    if (syncWarningBanner) {
      if (statusClass === 'online') syncWarningBanner.classList.add('hidden');
      else if (statusClass === 'offline') syncWarningBanner.classList.remove('hidden');
      else syncWarningBanner.classList.add('hidden');
    }
  }

  // 1. BroadcastChannel for Instant Same-Device / Multi-Tab Synchronization (<1ms)
  let localBroadcastChannel = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      localBroadcastChannel = new BroadcastChannel('narration_realtime_sync_channel');
      localBroadcastChannel.onmessage = (event) => {
        if (event && event.data && event.data.type === 'NAR_STATE_SYNC') {
          applyIncomingState(event.data.payload);
        } else if (event && event.data && event.data.type === 'NAR_BACKUPS_SYNC') {
          applyIncomingBackups(event.data.payload);
        } else if (event && event.data && event.data.type === 'NAR_DIFFERENCE_SYNC') {
          applyIncomingDifferenceSheet(event.data.payload);
        }
      };
    } catch (e) {
      console.warn('BroadcastChannel not available:', e);
    }
  }

  // 2. Supabase Realtime Client & Channel
  let supabaseClient = null;
  let supabaseRealtimeChannel = null;

  function initSupabaseSync() {
    const savedConfig = localStorage.getItem('narration_supabase_config');
    let config = window.SUPABASE_CONFIG;
    if (!config && savedConfig) {
      try { config = JSON.parse(savedConfig); } catch (e) {}
    }

    if (typeof window.supabase !== 'undefined' && config && config.url && config.key) {
      try {
        supabaseClient = window.supabase.createClient(config.url, config.key);
        supabaseRealtimeChannel = supabaseClient.channel('narration_realtime_room', {
          config: { broadcast: { self: false } }
        });

        supabaseRealtimeChannel
          .on('broadcast', { event: 'state_update' }, ({ payload }) => {
            applyIncomingState(payload);
          })
          .on('broadcast', { event: 'backups_update' }, ({ payload }) => {
            applyIncomingBackups(payload);
          })
          .on('broadcast', { event: 'difference_update' }, ({ payload }) => {
            applyIncomingDifferenceSheet(payload);
          })
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              updateSyncStatus('online', 'Synced');
            }
          });
      } catch (err) {
        console.warn('Supabase Realtime initialization warning:', err);
      }
    }
  }

  // Global setup helper for Supabase
  window.configureSupabase = function(urlOrConfig, key) {
    let cfg = typeof urlOrConfig === 'object' ? urlOrConfig : { url: urlOrConfig, key };
    if (cfg.url && cfg.key) {
      localStorage.setItem('narration_supabase_config', JSON.stringify(cfg));
      window.SUPABASE_CONFIG = cfg;
      initSupabaseSync();
      return 'Supabase configured and connected.';
    }
    return 'Please provide { url, key }.';
  };

  // 3. Firebase Realtime Database Configuration
  const firebaseConfig = {
    apiKey: "AIzaSyDOpVI5vTwh_90zESP62jgpuFPv3IxYkQQ",
    authDomain: "narration-52020.firebaseapp.com",
    databaseURL: "https://narration-52020-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "narration-52020",
    storageBucket: "narration-52020.firebasestorage.app",
    messagingSenderId: "14513385271",
    appId: "1:14513385271:web:3a1dbac09802674b76b4b2"
  };

  let firebaseDbRef = null;
  let firebaseBackupsRef = null;
  let firebaseDifferenceRef = null;

  function initFirebaseSync() {
    if (typeof firebase === 'undefined') {
      updateSyncStatus('offline', 'Local only');
      return;
    }

    try {
      let narrationApp;
      const existingApp = firebase.apps.find(a => a && a.name === "narrationApp");
      if (existingApp) {
        narrationApp = existingApp;
      } else {
        narrationApp = firebase.initializeApp(firebaseConfig, "narrationApp");
      }

      const db = firebase.database(narrationApp);
      firebaseDbRef = db.ref('narration_isolated_projects/narration_stock_ledger_v1');
      firebaseBackupsRef = db.ref('narration_isolated_projects/narration_group_a_backups_v1');
      firebasePhotosRef = db.ref('narration_isolated_projects/narration_item_photos_v1');
      firebaseDifferenceRef = db.ref('narration_isolated_projects/narration_difference_sheet_v1');

      const connectedRef = db.ref('.info/connected');
      connectedRef.on('value', (snap) => {
        if (snap.val() === true) {
          updateSyncStatus('online', 'Synced');
        } else {
          updateSyncStatus('connecting', 'Syncing');
        }
      });

      firebaseDbRef.on('value', (snapshot) => {
        if (isLocalUpdate) return;
        const data = snapshot.val();
        if (!data) return;

        if (data.deviceId !== syncDeviceId) {
          applyIncomingState(data);
        }
      }, (err) => {
        console.error('Firebase sync error:', err);
        updateSyncStatus('offline', 'Offline');
      });

      if (firebaseBackupsRef) {
        firebaseBackupsRef.on('value', (snapshot) => {
          if (isBackupsLocalUpdate) return;
          const data = snapshot.val();
          if (!data) return;
          if (data.deviceId !== syncDeviceId) {
            applyIncomingBackups(data);
          }
        }, (err) => {
          console.warn('Firebase backups node sync warning:', err);
        });
      }

      if (firebaseDifferenceRef) {
        firebaseDifferenceRef.on('value', (snapshot) => {
          if (isDifferenceLocalUpdate) return;
          const data = snapshot.val();
          if (!data) return;
          if (data.deviceId !== syncDeviceId) {
            applyIncomingDifferenceSheet(data);
          }
        }, (err) => {
          console.warn('Firebase difference sheet sync warning:', err);
        });
      }

      if (firebasePhotosRef) {
        firebasePhotosRef.on('value', (snapshot) => {
          const remotePhotos = snapshot.val() || {};
          const nextCache = {};
          Object.keys(remotePhotos).forEach(pId => {
            const entry = remotePhotos[pId];
            if (entry && entry.dataUrl) {
              const safeUrl = sanitizeImageDataUrl(entry.dataUrl);
              if (safeUrl) setSafeProp(nextCache, pId, safeUrl);
            }
          });
          itemPhotosCache = nextCache;
          persistItemPhotosToStorage();

          // Clean up any orphaned photoIds on rows whose photo no longer exists in Firebase
          let prunedOrphan = false;
          if (state.tabsData && typeof state.tabsData === 'object') {
            Object.keys(state.tabsData).forEach(tId => {
              const rows = state.tabsData[tId];
              if (!Array.isArray(rows)) return;
              rows.forEach(r => {
                if (r && r.photoId && !itemPhotosCache[r.photoId]) {
                  delete r.photoId;
                  prunedOrphan = true;
                }
              });
            });
          }
          if (prunedOrphan) {
            saveStateAndSync();
          }

          if (currentView && currentView.startsWith('tab')) {
            const activeCfg = tabsConfig.find(t => t.id === currentView);
            if (activeCfg && activeCfg.group === 'A') {
              const isTyping = document.activeElement && subTabContentArea && subTabContentArea.contains(document.activeElement);
              if (!isTyping) {
                renderSubTabTableBody(activeCfg, state.tabsData[currentView] || []);
              } else if (subTabTableBody) {
                subTabTableBody.querySelectorAll('.photo-thumb-img[data-photo-id]').forEach(img => {
                  const pid = img.getAttribute('data-photo-id');
                  const safeUrl = pid ? sanitizeImageDataUrl(getSafeProp(itemPhotosCache, pid)) : '';
                  if (safeUrl && img.src !== safeUrl) {
                    img.src = safeUrl;
                  }
                });
              }
            }
          }
        }, (err) => {
          console.warn('Firebase photos node sync warning:', err);
        });
      }

    } catch (e) {
      console.error('Failed to initialize Firebase:', e);
      updateSyncStatus('offline', 'Local Storage Mode');
    }
  }

  // Gather serialized payload
  function getSerializedState() {
    const manualRows = [];
    const manualRowEls = tableBody.querySelectorAll('tr:not([data-reserved-row])');
    manualRowEls.forEach(row => {
      const narration = row.querySelector('.col-narration')?.value || '';
      const c1Raw = row.querySelector('.col-1')?.value || '';
      const c2Raw = row.querySelector('.col-2')?.value || '';
      const c3Raw = row.querySelector('.col-3')?.value || '';
      const shade = row.getAttribute('data-row-shade') || '';
      manualRows.push({
        narration,
        c1: c1Raw !== '' ? formatExact(c1Raw) : '',
        c2: c2Raw !== '' ? formatExact(c2Raw) : '',
        c3: c3Raw !== '' ? formatExact(c3Raw) : '',
        shade
      });
    });

    const reservedRowShades = {};
    tableBody.querySelectorAll('tr[data-reserved-row]').forEach(row => {
      const tabId = row.getAttribute('data-tab-id');
      const shade = row.getAttribute('data-row-shade') || '';
      if (tabId && shade) {
        reservedRowShades[tabId] = shade;
        if (state.tabsMeta[tabId]) state.tabsMeta[tabId].rowShade = shade;
      }
    });

    return {
      narration: {
        physicalStock: physicalStockInput.value,
        referenceNo: referenceInput.value,
        docDate: docDateInput.value,
        rows11Plus: manualRows,
        reservedRowShades
      },
      tabsConfig: tabsConfig,
      tabsMeta: state.tabsMeta,
      tabsData: state.tabsData,
      groupABackups: serializeGroupABackups(),
      lastUpdated: Date.now(),
      deviceId: syncDeviceId
    };
  }

  // Save state immediately (optimistic UI) and debounce network push
  function saveStateAndSync() {
    const payload = getSerializedState();

    // 1. Instant LocalStorage Cache
    try {
      localStorage.setItem(STORAGE_KEYS.TABS_CONFIG, JSON.stringify(tabsConfig));
      localStorage.setItem(STORAGE_KEYS.PHYSICAL_STOCK, payload.narration.physicalStock);
      localStorage.setItem(STORAGE_KEYS.REFERENCE_NO, payload.narration.referenceNo);
      localStorage.setItem(STORAGE_KEYS.DOC_DATE, payload.narration.docDate);
      localStorage.setItem(STORAGE_KEYS.ROWS_DATA, JSON.stringify(payload.narration.rows11Plus));
      localStorage.setItem(STORAGE_KEYS.TABS_META, JSON.stringify(payload.tabsMeta));
      localStorage.setItem(STORAGE_KEYS.TABS_DATA, JSON.stringify(payload.tabsData));
      localStorage.setItem(STORAGE_KEYS.RESERVED_SHADES, JSON.stringify(payload.narration.reservedRowShades || {}));
    } catch (e) {
      console.warn('LocalStorage save warning:', e);
    }

    // 2. Instant Same-Device Cross-Tab Broadcast (<1ms)
    if (localBroadcastChannel) {
      try {
        localBroadcastChannel.postMessage({
          type: 'NAR_STATE_SYNC',
          payload
        });
      } catch (e) {}
    }

    // 3. Debounced Multi-Device Network Push (150ms debounce)
    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      // Firebase Realtime DB
      if (firebaseDbRef) {
        isLocalUpdate = true;
        firebaseDbRef.set(payload).then(() => {
          isLocalUpdate = false;
        }).catch(err => {
          isLocalUpdate = false;
          console.error('Firebase save error:', err);
          updateSyncStatus('offline', 'Sync Connection Failed');
        });
      }

      // Supabase Realtime Broadcast
      if (supabaseRealtimeChannel) {
        try {
          supabaseRealtimeChannel.send({
            type: 'broadcast',
            event: 'state_update',
            payload
          });
        } catch (err) {
          console.warn('Supabase broadcast error:', err);
        }
      }
    }, 150);
  }

  // Flush any pending debounced sync immediately
  function flushPendingSync() {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
      const payload = getSerializedState();

      if (firebaseDbRef) {
        isLocalUpdate = true;
        firebaseDbRef.set(payload).finally(() => { isLocalUpdate = false; });
      }

      if (supabaseRealtimeChannel) {
        try {
          supabaseRealtimeChannel.send({
            type: 'broadcast',
            event: 'state_update',
            payload
          });
        } catch (e) {}
      }
    }
  }

  // Synchronize manual rows DOM in-place without destroying and recreating nodes
  function syncManualRowsDOM(remoteRows) {
    const existingRows = Array.from(tableBody.querySelectorAll('tr:not([data-reserved-row])'));

    for (let i = 0; i < Math.min(existingRows.length, remoteRows.length); i++) {
      const tr = existingRows[i];
      const r = remoteRows[i];
      const narr = tr.querySelector('.col-narration');
      const c1 = tr.querySelector('.col-1');
      const c2 = tr.querySelector('.col-2');
      const c3 = tr.querySelector('.col-3');
      if (narr && document.activeElement !== narr && narr.value !== (r.narration || '')) {
        narr.value = r.narration || '';
      }
      if (c1 && document.activeElement !== c1 && c1.value !== (r.c1 || '')) {
        c1.value = r.c1 || '';
      }
      if (c2 && document.activeElement !== c2 && c2.value !== (r.c2 || '')) {
        c2.value = r.c2 || '';
      }
      if (c3 && document.activeElement !== c3 && c3.value !== (r.c3 || '')) {
        c3.value = r.c3 || '';
      }
      if (r.shade) {
        tr.setAttribute('data-row-shade', r.shade);
      } else {
        tr.removeAttribute('data-row-shade');
      }
    }

    if (remoteRows.length > existingRows.length) {
      for (let i = existingRows.length; i < remoteRows.length; i++) {
        createManualRowElement(remoteRows[i]);
      }
      updateRowIndices();
    } else if (existingRows.length > remoteRows.length) {
      for (let i = remoteRows.length; i < existingRows.length; i++) {
        existingRows[i].remove();
      }
      updateRowIndices();
    }
  }

  // Conflict-Resolution Granular State Merger
  function applyIncomingState(data) {
    if (!data) return;

    // Filter out our own echo
    if (data.deviceId === syncDeviceId) return;

    // Ignore out-of-order stale packets
    if (data.lastUpdated && data.lastUpdated < lastAppliedRemoteTimestamp) {
      return;
    }
    lastAppliedRemoteTimestamp = data.lastUpdated || Date.now();

    const activeEl = document.activeElement;

    // 1. Tab Configuration Merge (Detect dynamic tabs created or removed remotely)
    if (Array.isArray(data.tabsConfig) && data.tabsConfig.length > 0) {
      const ordered = ensureTabsGroupWiseOrder(data.tabsConfig);
      const currentIds = tabsConfig.map(t => t.id).join(',');
      const remoteIds = ordered.map(t => t.id).join(',');
      if (currentIds !== remoteIds) {
        tabsConfig = ordered;
        state.tabsConfig = tabsConfig;
        buildReservedRows();
        buildSidebar();
      }
    }

    // 2. Tab Metadata Merge (Names & Dates)
    if (data.tabsMeta && typeof data.tabsMeta === 'object') {
      let anyRenamed = false;
      Object.keys(data.tabsMeta).forEach(tId => {
        if (!isSafePropKey(tId)) return;
        const incoming = data.tabsMeta[tId];
        if (!incoming || typeof incoming !== 'object') return;
        if (!getSafeProp(state.tabsMeta, tId)) {
          setSafeProp(state.tabsMeta, tId, {
            name: typeof incoming.name === 'string' ? incoming.name : '',
            date: typeof incoming.date === 'string' ? incoming.date : '',
            group: typeof incoming.group === 'string' ? incoming.group : 'A',
            rowShade: typeof incoming.rowShade === 'string' ? incoming.rowShade : ''
          });
          anyRenamed = true;
        } else {
          if (incoming.name && incoming.name !== state.tabsMeta[tId].name) {
            state.tabsMeta[tId].name = incoming.name;
            anyRenamed = true;
          }
          if (incoming.date) {
            state.tabsMeta[tId].date = incoming.date;
          }
          if (incoming.group) {
            state.tabsMeta[tId].group = incoming.group;
          }
        }
      });
      if (anyRenamed) {
        updateSidebarTabNames();
        if (currentView.startsWith('tab')) {
          const meta = state.tabsMeta[currentView];
          if (meta && subTabTitleDisplay && activeEl !== subTabTitleInput) {
            subTabTitleDisplay.textContent = meta.name;
            subTabTitleInput.value = meta.name;
          }
        }
      }
    }

    // 3. Sub-tabs Data Merge
    if (data.tabsData && typeof data.tabsData === 'object') {
      Object.keys(data.tabsData).forEach(tId => {
        const incomingRows = data.tabsData[tId];
        if (!Array.isArray(incomingRows)) return;

        // Invalidate cache for updated tab
        invalidateSubTab(tId);

        if (tId !== currentView) {
          // Tab is not currently open: update in background
          setSafeProp(state.tabsData, tId, incomingRows);
        } else {
          // Tab is currently open! Check if user is actively typing in a row
          const subRows = Array.from(subTabTableBody.querySelectorAll('tr'));
          let activeRowIndex = -1;
          if (activeEl && subTabContentArea.contains(activeEl)) {
            const tr = activeEl.closest('tr');
            if (tr) activeRowIndex = subRows.indexOf(tr);
          }

          if (activeRowIndex === -1 || incomingRows.length !== subRows.length) {
            // User not typing or row count changed: full update
            state.tabsData[tId] = incomingRows;
            renderSubTabTableBody(tabsConfig.find(t => t.id === tId) || { group: 'A' }, incomingRows);
          } else {
            // User is typing in activeRowIndex: update other rows without disturbing cursor
            incomingRows.forEach((r, idx) => {
              if (idx !== activeRowIndex) {
                state.tabsData[tId][idx] = r;
                const tr = subRows[idx];
                if (tr) {
                  const c1 = tr.querySelector('.subtab-col-1');
                  const c2 = tr.querySelector('.subtab-col-2');
                  const c3 = tr.querySelector('.subtab-col-3');
                  const c4 = tr.querySelector('.subtab-col-4');
                  if (c1 && activeEl !== c1) c1.value = r.col1 || '';
                  if (c2 && activeEl !== c2) c2.value = r.col2 || '';
                  if (c3 && activeEl !== c3) c3.value = r.col3 || '';
                  if (c4 && activeEl !== c4) c4.value = r.col4 || '';
                }
              }
            });
          }
        }
      });
    }

    // 4. Narration Document & Rows Merge
    if (data.narration) {
      if (data.narration.physicalStock !== undefined && activeEl !== physicalStockInput) {
        physicalStockInput.value = data.narration.physicalStock !== '' ? formatExact(data.narration.physicalStock) : '';
      }
      if (data.narration.referenceNo !== undefined && activeEl !== referenceInput) {
        referenceInput.value = data.narration.referenceNo;
      }
      if (data.narration.docDate !== undefined && activeEl !== docDateInput) {
        docDateInput.value = data.narration.docDate;
      }

      if (Array.isArray(data.narration.rows11Plus)) {
        syncManualRowsDOM(data.narration.rows11Plus);
      }

      if (data.narration.reservedRowShades && typeof data.narration.reservedRowShades === 'object') {
        Object.keys(data.narration.reservedRowShades).forEach(tId => {
          if (state.tabsMeta[tId]) state.tabsMeta[tId].rowShade = data.narration.reservedRowShades[tId];
          const tr = tableBody.querySelector(`tr[data-tab-id="${tId}"]`);
          if (tr) {
            const sh = data.narration.reservedRowShades[tId];
            if (sh) tr.setAttribute('data-row-shade', sh);
            else tr.removeAttribute('data-row-shade');
          }
        });
      }
    }

    // 4b. Group A Monthly Backups Merge (Independent of tab resets)
    if (data.groupABackups && typeof data.groupABackups === 'object') {
      hydrateGroupABackupsMap(data.groupABackups);
      try {
        localStorage.setItem(STORAGE_KEYS.GROUP_A_BACKUPS, JSON.stringify(serializeGroupABackups()));
      } catch (e) {}
      if (currentView === 'backups') {
        renderBackupsView();
      }
    }

    // 5. Update UI in-place
    if (currentView === 'narration') {
      calculateReconciliation(false);
      adjustAllTextareaHeights();
    } else {
      const cfg = tabsConfig.find(t => t.id === currentView);
      if (cfg) {
        const subResult = calculateSubTab(currentView);
        updateSubTabMetricValues(cfg, subResult);
        updateSubTabTableFootValues(cfg, subResult);
        calculateReconciliation(false);
      }
    }

    updateSidebarValues();
  }

  // --- ROW COLORING & ROW SELECTION CONTROLLER ---
  let activeFloatingPopover = null;

  function getShadeDisplayName(shade) {
    switch (shade) {
      case 'peach': return 'Warm Peach';
      case 'mint': return 'Mint Sage';
      case 'periwinkle': return 'Soft Periwinkle';
      case 'rose': return 'Rose Blush';
      default: return 'Default Color';
    }
  }

  function getActiveTableBody() {
    if (currentView === 'narration') {
      return tableBody;
    } else if (currentView === 'backups') {
      return backupLogTableBody;
    } else if (currentView === 'difference') {
      return differenceTableBody;
    } else {
      return subTabTableBody;
    }
  }

  function getSelectedRows() {
    const tbody = getActiveTableBody();
    if (!tbody) return [];
    return Array.from(tbody.querySelectorAll('tr.row-selected'));
  }

  function clearRowSelection() {
    document.querySelectorAll('tr.row-selected, .ledger-table tr.row-selected').forEach(tr => {
      tr.classList.remove('row-selected');
    });
    lastSelectedNarrationRow = null;
    lastSelectedSubTabRow = null;
    lastSelectedBackupRow = null;
    updateRowSelectionBadges();
    closeFloatingPalette();
  }

  function updateRowSelectionBadges() {
    const narrBadge = document.getElementById('narrationSelectedCount');
    const subBadge = document.getElementById('subTabSelectedCount');
    const stickyBadge = document.getElementById('stickySelectionBadge');
    const stickyPanel = document.getElementById('stickyColorPanel');
    const stickyColorControls = document.getElementById('stickyColorControlsWrap');

    const narrSelected = tableBody ? tableBody.querySelectorAll('tr.row-selected').length : 0;
    const subSelected = subTabTableBody ? subTabTableBody.querySelectorAll('tr.row-selected').length : 0;
    const bkpSelected = backupLogTableBody ? backupLogTableBody.querySelectorAll('tr.row-selected').length : 0;
    const activeSelected = (currentView === 'narration')
      ? narrSelected
      : (currentView === 'backups'
        ? bkpSelected
        : (currentView === 'difference' ? 0 : subSelected));

    if (narrBadge) {
      narrBadge.textContent = `${narrSelected} selected`;
      narrBadge.classList.toggle('hidden', narrSelected === 0);
    }
    if (subBadge) {
      subBadge.textContent = `${subSelected} selected`;
      subBadge.classList.toggle('hidden', subSelected === 0);
    }
    if (stickyBadge) {
      stickyBadge.textContent = `${activeSelected} selected`;
      stickyBadge.classList.toggle('hidden', activeSelected === 0);
    }
    if (stickyColorControls) {
      stickyColorControls.classList.toggle('hidden', currentView === 'backups');
    }
    if (stickyPanel) {
      stickyPanel.classList.toggle('is-visible', activeSelected > 0);
    }
  }

  function applyShadeToRows(targetRows, shade) {
    if (!targetRows || targetRows.length === 0) return;

    if (currentView === 'difference') {
      recordDifferenceUndoState();
      targetRows.forEach(tr => {
        if (shade) tr.setAttribute('data-row-shade', shade);
        else tr.removeAttribute('data-row-shade');
        const rIdx = parseInt(tr.getAttribute('data-row-idx'), 10);
        if (!isNaN(rIdx) && differenceRows[rIdx]) {
          differenceRows[rIdx].shade = shade;
        }
      });
      saveDifferenceSheetAndSync(true);
      clearRowSelection();
      const name = getShadeDisplayName(shade);
      showToast(shade ? `${name} applied to ${targetRows.length} row(s).` : `Cleared background color for ${targetRows.length} row(s).`);
      return;
    }

    if (currentView === 'narration') {
      recordNarrationUndoState();
    } else if (currentView.startsWith('tab')) {
      recordTabUndoState(currentView);
    }

    targetRows.forEach(tr => {
      if (shade) {
        tr.setAttribute('data-row-shade', shade);
      } else {
        tr.removeAttribute('data-row-shade');
      }

      // Check if it's reserved row in Narration table
      const tabId = tr.getAttribute('data-tab-id');
      if (tabId) {
        if (!state.tabsMeta[tabId]) state.tabsMeta[tabId] = {};
        state.tabsMeta[tabId].rowShade = shade;
      }

      // Check if it's manual row in Narration table
      if (tr.classList.contains('manual-row')) {
        const manualRows = Array.from(tableBody.querySelectorAll('tr.manual-row'));
        const mIdx = manualRows.indexOf(tr);
        if (mIdx !== -1 && state.narration.rows11Plus && state.narration.rows11Plus[mIdx]) {
          state.narration.rows11Plus[mIdx].shade = shade;
        }
      }

      // Check if it's subtab row
      if (tr.classList.contains('subtab-row') && currentView.startsWith('tab')) {
        const rIdx = parseInt(tr.getAttribute('data-row-idx'), 10);
        if (!isNaN(rIdx) && state.tabsData[currentView] && state.tabsData[currentView][rIdx]) {
          state.tabsData[currentView][rIdx].shade = shade;
        }
      }
    });

    saveStateAndSync();
    clearRowSelection();

    const name = getShadeDisplayName(shade);
    if (shade) {
      showToast(`${name} applied to ${targetRows.length} row(s).`);
    } else {
      showToast(`Cleared background color for ${targetRows.length} row(s).`);
    }
  }

  function closeFloatingPalette() {
    if (activeFloatingPopover) {
      activeFloatingPopover.remove();
      activeFloatingPopover = null;
    }
  }

  function openFloatingPalette(btn, tr) {
    closeFloatingPalette();

    const popover = document.createElement('div');
    popover.className = 'row-palette-popover no-capture-cell';
    popover.setAttribute('data-html2canvas-ignore', 'true');

    popover.innerHTML = `
      <button type="button" class="swatch-btn swatch-peach" data-popover-shade="peach" title="Warm Amber" aria-label="Warm Amber"></button>
      <button type="button" class="swatch-btn swatch-mint" data-popover-shade="mint" title="Soft Sage" aria-label="Soft Sage"></button>
      <button type="button" class="swatch-btn swatch-periwinkle" data-popover-shade="periwinkle" title="Soft Indigo" aria-label="Soft Indigo"></button>
      <button type="button" class="swatch-btn swatch-rose" data-popover-shade="rose" title="Soft Rose" aria-label="Soft Rose"></button>
      <button type="button" class="swatch-btn swatch-clear" data-popover-shade="" title="Clear highlight" aria-label="Clear highlight">
        <i data-lucide="x"></i>
      </button>
    `;

    document.body.appendChild(popover);
    refreshIcons(popover);

    const btnRect = btn.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();

    let top = btnRect.bottom + window.scrollY + 4;
    let left = btnRect.right + window.scrollX - popoverRect.width;
    if (left < 10) left = 10;
    if (top + popoverRect.height > window.innerHeight + window.scrollY) {
      top = btnRect.top + window.scrollY - popoverRect.height - 4;
    }

    popover.style.top = top + 'px';
    popover.style.left = left + 'px';

    popover.querySelectorAll('[data-popover-shade]').forEach(swatch => {
      swatch.addEventListener('click', (e) => {
        e.stopPropagation();
        const shade = swatch.getAttribute('data-popover-shade');
        const selected = getSelectedRows();
        const targets = (selected.length > 0 && selected.includes(tr)) ? selected : [tr];
        applyShadeToRows(targets, shade);
        closeFloatingPalette();
      });
    });

    activeFloatingPopover = popover;
  }

  function initRowColorAndSelectionEngine() {
    // 1. Sticky Color Selection Panel (Right side of screen)
    const stickyPanel = document.getElementById('stickyColorPanel');
    if (stickyPanel) {
      // Swatches: apply chosen color to selected rows
      stickyPanel.querySelectorAll('.sticky-swatch-btn[data-shade]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const shade = btn.getAttribute('data-shade') || '';
          const selected = getSelectedRows();

          if (selected.length === 0) {
            showToast('Click or drag row numbers (No.) to select rows first.');
            return;
          }

          applyShadeToRows(selected, shade);
        });
      });

      // Reset Selected button: reverts selected row colors to default
      const resetSelBtn = document.getElementById('stickyResetSelectedBtn');
      if (resetSelBtn) {
        resetSelBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const selected = getSelectedRows();
          if (selected.length === 0) {
            showToast('No rows selected to reset. Drag row numbers to select.');
            return;
          }
          applyShadeToRows(selected, '');
        });
      }

      // Reset All Rows button: reverts all row colors in active sheet to default theme
      const resetAllBtn = document.getElementById('stickyResetAllBtn');
      if (resetAllBtn) {
        resetAllBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (currentView === 'difference') {
            recordDifferenceUndoState();
            differenceRows.forEach(r => {
              if (r) r.shade = '';
            });
            if (differenceTableBody) {
              differenceTableBody.querySelectorAll('tr[data-row-shade]').forEach(tr => {
                tr.removeAttribute('data-row-shade');
              });
            }
            saveDifferenceSheetAndSync(true);
            showToast('All row colors reverted to default theme.');
            return;
          }
          if (currentView === 'narration') {
            recordNarrationUndoState();
            // Revert all reserved rows in reconciliation
            Object.keys(state.tabsMeta).forEach(tId => {
              if (state.tabsMeta[tId]) {
                delete state.tabsMeta[tId].rowShade;
              }
            });
            // Revert all manual rows
            if (Array.isArray(state.narration.rows11Plus)) {
              state.narration.rows11Plus.forEach(r => {
                if (r) delete r.shade;
              });
            }
            try {
              localStorage.removeItem(STORAGE_KEYS.RESERVED_SHADES);
            } catch (err) {}
            if (tableBody) {
              tableBody.querySelectorAll('tr[data-row-shade]').forEach(tr => {
                tr.removeAttribute('data-row-shade');
              });
            }
          } else if (currentView.startsWith('tab')) {
            recordTabUndoState(currentView);
            // Revert all rows in active subtab
            const tabRows = state.tabsData[currentView];
            if (Array.isArray(tabRows)) {
              tabRows.forEach(r => {
                if (r) delete r.shade;
              });
            }
            if (subTabTableBody) {
              subTabTableBody.querySelectorAll('tr[data-row-shade]').forEach(tr => {
                tr.removeAttribute('data-row-shade');
              });
            }
          }
          saveStateAndSync();
          showToast('All row colors reverted to default theme.');
        });
      }

      // Selection Badge: click to clear row selection
      const badge = document.getElementById('stickySelectionBadge');
      if (badge) {
        badge.title = 'Click to clear row selection';
        badge.style.cursor = 'pointer';
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          clearRowSelection();
        });
      }
    }

    // 2. Mouse-based Drag Selection Engine (Exclusively from Number column)
    let isRowDragSelecting = false;
    let dragSelectStartTr = null;
    let dragSelectTbody = null;
    let isCtrlDrag = false;
    let ctrlDragTargetState = true;
    let dragInitialSelection = new Set();
    let lastHoveredTr = null;

    function handleRowDragHover(tr) {
      if (!isRowDragSelecting || !dragSelectTbody || !dragSelectStartTr) return;
      if (tr === lastHoveredTr) return;
      lastHoveredTr = tr;

      const allRows = Array.from(dragSelectTbody.querySelectorAll('tr'));
      const startIdx = allRows.indexOf(dragSelectStartTr);
      const currentIdx = allRows.indexOf(tr);
      if (startIdx === -1 || currentIdx === -1) return;

      const minIdx = Math.min(startIdx, currentIdx);
      const maxIdx = Math.max(startIdx, currentIdx);

      if (isCtrlDrag) {
        allRows.forEach((row, i) => {
          if (i >= minIdx && i <= maxIdx) {
            row.classList.toggle('row-selected', ctrlDragTargetState);
          } else {
            row.classList.toggle('row-selected', dragInitialSelection.has(row));
          }
        });
      } else {
        allRows.forEach((row, i) => {
          if (i >= minIdx && i <= maxIdx) {
            row.classList.add('row-selected');
          } else {
            row.classList.remove('row-selected');
          }
        });
      }

      updateRowSelectionBadges();
    }

    // A. Mousedown listener
    document.addEventListener('mousedown', (e) => {
      // Primary mouse button only
      if (e.button !== 0) return;

      const numCell = e.target.closest('.row-num-cell');
      const isStickyPanel = e.target.closest('#stickyColorPanel');
      const isPopover = e.target.closest('.row-palette-popover');
      const isPaletteBtn = e.target.closest('.row-palette-btn');
      const isTransferBtn = e.target.closest('.row-transfer-btn');
      const isTransferModal = e.target.closest('#transferModal');

      // If the user clicks anywhere outside row selection controls or transfer buttons/modal, clear row selection
      if (!numCell && !isStickyPanel && !isPopover && !isPaletteBtn && !isTransferBtn && !isTransferModal) {
        clearRowSelection();
      }

      // Exclude Group B reordering drag handle
      if (e.target.closest('.row-drag-handle')) return;

      if (!numCell) return;

      const tr = numCell.closest('tr');
      if (!tr || tr.querySelector('.backup-empty-state')) return;
      const tbody = tr.closest('tbody');
      if (!tbody) return;

      const isNarration = (tbody === tableBody);
      const isBackups = (tbody === backupLogTableBody);
      const allRows = Array.from(tbody.querySelectorAll('tr')).filter(r => !r.querySelector('.backup-empty-state'));
      const currentIdx = allRows.indexOf(tr);
      if (currentIdx === -1) return;

      closeFloatingPalette();
      if (typeof clearCellSelection === 'function') clearCellSelection();

      let lastRow = isNarration ? lastSelectedNarrationRow : (isBackups ? lastSelectedBackupRow : lastSelectedSubTabRow);

      // Shift-click range selection
      if (e.shiftKey && lastRow && tbody.contains(lastRow)) {
        const lastIdx = allRows.indexOf(lastRow);
        const start = Math.min(lastIdx, currentIdx);
        const end = Math.max(lastIdx, currentIdx);
        for (let i = start; i <= end; i++) {
          allRows[i].classList.add('row-selected');
        }
        if (isNarration) lastSelectedNarrationRow = tr;
        else if (isBackups) lastSelectedBackupRow = tr;
        else lastSelectedSubTabRow = tr;
        updateRowSelectionBadges();
        e.preventDefault();
        return;
      }

      // Ctrl / Cmd modifier: toggle target row and allow ctrl-drag
      if (e.ctrlKey || e.metaKey) {
        isCtrlDrag = true;
        ctrlDragTargetState = !tr.classList.contains('row-selected');
        tr.classList.toggle('row-selected', ctrlDragTargetState);
        dragInitialSelection = new Set(tbody.querySelectorAll('tr.row-selected'));
      } else {
        // Standard click / drag-start: clear other selections
        isCtrlDrag = false;
        document.querySelectorAll('.ledger-table tr.row-selected, tr.row-selected').forEach(r => {
          if (r !== tr) r.classList.remove('row-selected');
        });
        tr.classList.add('row-selected');
        dragInitialSelection = new Set([tr]);
      }

      // Initialize drag-selection tracking
      isRowDragSelecting = true;
      dragSelectStartTr = tr;
      dragSelectTbody = tbody;
      lastHoveredTr = tr;

      if (isNarration) lastSelectedNarrationRow = tr;
      else if (isBackups) lastSelectedBackupRow = tr;
      else lastSelectedSubTabRow = tr;

      const table = tbody.closest('.ledger-table');
      if (table) table.classList.add('is-drag-selecting');

      updateRowSelectionBadges();
      e.preventDefault(); // Prevent text highlighting while drag-selecting rows
    });

    // B. Focusin listener: clears row selection when navigating or typing in cells
    document.addEventListener('focusin', (e) => {
      if (e.target.closest('input, textarea, select') && !e.target.closest('#transferModal')) {
        clearRowSelection();
      }
    });

    // C. Mousemove & Mouseover listeners for smooth drag selection
    document.addEventListener('mouseover', (e) => {
      if (!isRowDragSelecting || !dragSelectTbody || !dragSelectStartTr) return;
      const tr = e.target.closest('tr');
      if (!tr || tr.closest('tbody') !== dragSelectTbody || tr.querySelector('.backup-empty-state')) return;
      handleRowDragHover(tr);
    });

    // D. Mouseup / Blur: Complete row drag-selection
    const endRowDragSelection = () => {
      if (typeof stopAutoScroll === 'function') stopAutoScroll();
      if (isRowDragSelecting) {
        isRowDragSelecting = false;
        document.querySelectorAll('.ledger-table.is-drag-selecting').forEach(tbl => {
          tbl.classList.remove('is-drag-selecting');
        });
        if (lastHoveredTr && dragSelectTbody) {
          if (dragSelectTbody === tableBody) lastSelectedNarrationRow = lastHoveredTr;
          else if (dragSelectTbody === backupLogTableBody) lastSelectedBackupRow = lastHoveredTr;
          else lastSelectedSubTabRow = lastHoveredTr;
        }
        dragSelectStartTr = null;
        dragSelectTbody = null;
        lastHoveredTr = null;
        updateRowSelectionBadges();
      }
    };

    document.addEventListener('mouseup', endRowDragSelection);
    window.addEventListener('blur', endRowDragSelection);

    // 3. Document Click for Inline Palette Button & Outside Popover Dismissal
    document.addEventListener('click', (e) => {
      // Inline row palette button
      const paletteBtn = e.target.closest('.row-palette-btn');
      if (paletteBtn) {
        e.stopPropagation();
        const tr = paletteBtn.closest('tr');
        if (tr) {
          if (activeFloatingPopover && activeFloatingPopover._triggerBtn === paletteBtn) {
            closeFloatingPalette();
          } else {
            openFloatingPalette(paletteBtn, tr);
            if (activeFloatingPopover) activeFloatingPopover._triggerBtn = paletteBtn;
          }
        }
        return;
      }

      // If clicked inside active floating popover
      if (activeFloatingPopover && activeFloatingPopover.contains(e.target)) {
        return;
      }
      closeFloatingPalette();
    });

    // 4. Keyboard Shortcuts: Escape clears selections/popovers; Ctrl+Z/Cmd+Z triggers Per-Tab Undo
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeFloatingPalette();
        clearRowSelection();
        clearCellSelection();
      }

      // Per-Tab Isolated Undo Shortcut (Ctrl+Z / Cmd+Z)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        if (confirmModal && !confirmModal.classList.contains('hidden')) return;

        if (currentView === 'narration') {
          if (tabUndoStacks['narration'] && tabUndoStacks['narration'].length > 0) {
            e.preventDefault();
            undoNarrationAction();
          }
        } else if (currentView === 'difference') {
          if (tabUndoStacks['difference'] && tabUndoStacks['difference'].length > 0) {
            e.preventDefault();
            undoDifferenceAction();
          }
        } else if (currentView && currentView.startsWith('tab')) {
          if (tabUndoStacks[currentView] && tabUndoStacks[currentView].length > 0) {
            e.preventDefault();
            undoTabAction(currentView);
          }
        }
      }
    });
  }

  // --- Initial Application Load ---
  function init() {
    // 1. Recover tabsConfig from LocalStorage or legacy state
    try {
      const savedConfig = localStorage.getItem(STORAGE_KEYS.TABS_CONFIG);
      if (savedConfig) {
        const parsed = JSON.parse(savedConfig);
        if (Array.isArray(parsed) && parsed.length > 0) {
          tabsConfig = ensureTabsGroupWiseOrder(parsed);
          state.tabsConfig = tabsConfig;
        }
      }

      // 2. Recover tab metadata and data
      const savedMeta = localStorage.getItem(STORAGE_KEYS.TABS_META) || localStorage.getItem(STORAGE_KEYS.LEGACY_META_V8);
      if (savedMeta) {
        const parsed = JSON.parse(savedMeta);
        Object.keys(parsed).forEach(k => {
          state.tabsMeta[k] = parsed[k];
        });
      }

      const savedData = localStorage.getItem(STORAGE_KEYS.TABS_DATA) || localStorage.getItem(STORAGE_KEYS.LEGACY_DATA_V8);
      if (savedData) {
        const parsed = JSON.parse(savedData);
        Object.keys(parsed).forEach(k => {
          state.tabsData[k] = parsed[k];
        });
      }

      // Recover reserved row shades for Narration table
      const savedReservedShades = localStorage.getItem(STORAGE_KEYS.RESERVED_SHADES);
      if (savedReservedShades) {
        try {
          const parsedShades = JSON.parse(savedReservedShades);
          Object.keys(parsedShades).forEach(tId => {
            if (state.tabsMeta[tId]) {
              state.tabsMeta[tId].rowShade = parsedShades[tId];
            }
          });
        } catch (e) {}
      }

      // Ensure all tabs in tabsConfig have initialized meta & data
      initDefaultTabsState();

      // Invalidate calculations
      tabsConfig.forEach(t => dirtyTabs.add(t.id));

      const savedPhysicalStock = localStorage.getItem(STORAGE_KEYS.PHYSICAL_STOCK) || localStorage.getItem(STORAGE_KEYS.LEGACY_STOCK_V8);
      if (savedPhysicalStock !== null && savedPhysicalStock !== '') {
        physicalStockInput.value = formatExact(savedPhysicalStock);
      }

      const savedRefNo = localStorage.getItem(STORAGE_KEYS.REFERENCE_NO) || localStorage.getItem(STORAGE_KEYS.LEGACY_REF_V8);
      if (savedRefNo !== null) referenceInput.value = savedRefNo;

      const savedDocDate = localStorage.getItem(STORAGE_KEYS.DOC_DATE) || localStorage.getItem(STORAGE_KEYS.LEGACY_DATE_V8);
      if (savedDocDate !== null) docDateInput.value = savedDocDate;
      else docDateInput.value = new Date().toISOString().split('T')[0];

      // Recover Group A Monthly Backups independently
      loadGroupABackupsFromStorage();

      // Recover Standalone Difference Sheet independently
      loadDifferenceSheetFromStorage();

    } catch (e) {
      console.error('Error recovering localStorage state:', e);
    }

    // 3. Build Reserved Rows in Narration Table for all configured sub-tabs
    buildReservedRows();

    // 4. Load Manual Rows
    try {
      const savedManualRows = localStorage.getItem(STORAGE_KEYS.ROWS_DATA) || localStorage.getItem(STORAGE_KEYS.LEGACY_ROWS_V8);
      if (savedManualRows) {
        const parsed = JSON.parse(savedManualRows);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsed.forEach(r => createManualRowElement(r));
        }
      } else {
        const legacyRows = localStorage.getItem(STORAGE_KEYS.LEGACY_ROWS_V7);
        if (legacyRows) {
          try {
            const parsed = JSON.parse(legacyRows);
            if (Array.isArray(parsed) && parsed.length > 10) {
              parsed.slice(10).forEach(r => createManualRowElement(r));
            }
          } catch (err) { /* ignore */ }
        }
      }
    } catch (e) {
      console.error('Failed to load manual rows:', e);
    }

    updateRowIndices();

    // 5. Build Navigation Sidebar
    buildSidebar();

    // 6. Calculate reconciliation
    calculateReconciliation(false);
    adjustAllTextareaHeights();
    refreshIcons();

    // 7. Initialize Row Color & Selection Engine
    initRowColorAndSelectionEngine();

    // 8. Connect Multi-Device Synchronization (Firebase & Supabase)
    initSupabaseSync();
    initFirebaseSync();

    // 9. Initialize Undo Buttons
    updateUndoButtonsUI();
  }

  // --- Report Image Export ---
  if (headerDownloadBtn) {
    headerDownloadBtn.addEventListener('click', () => {
      showToast('Generating report image...');

      const captureArea = document.getElementById('mainCaptureArea');
      const cardElement = captureArea.querySelector('.table-card:not(.hidden)');
      const tableResponsive = cardElement ? cardElement.querySelector('.table-responsive') : captureArea.querySelector('.table-responsive');
      const computedBg = window.getComputedStyle(document.body).backgroundColor || '#f8fafc';
      const originalScrollLeft = tableResponsive ? tableResponsive.scrollLeft : 0;

      document.body.classList.add('is-exporting-image');

      // Sync input values to DOM attributes for html2canvas
      const allInputs = captureArea.querySelectorAll('input');
      allInputs.forEach(input => input.setAttribute('value', input.value));

      const allTextareas = captureArea.querySelectorAll('textarea');
      allTextareas.forEach(textarea => {
        textarea.textContent = textarea.value;
        textarea.style.height = 'auto';
        textarea.style.height = (textarea.scrollHeight + 2) + 'px';
      });

      setTimeout(() => {
        adjustAllTextareaHeights();

        const exportWidth = 780;
        const exportHeight = Math.ceil(Math.max(
          captureArea.scrollHeight,
          captureArea.offsetHeight,
          cardElement ? cardElement.scrollHeight : 0,
          cardElement ? cardElement.offsetHeight : 0,
          cardElement ? cardElement.getBoundingClientRect().height : 0
        )) + 30;

        if (window.html2canvas) {
          html2canvas(captureArea, {
            scale: 2,
            useCORS: true,
            backgroundColor: computedBg,
            logging: false,
            scrollX: 0,
            scrollY: 0,
            width: exportWidth,
            height: exportHeight,
            windowWidth: 800,
            windowHeight: exportHeight,
            onclone: (clonedDoc) => {
              const clonedCapture = clonedDoc.getElementById('mainCaptureArea');
              if (clonedCapture) {
                clonedCapture.style.width = exportWidth + 'px';
                clonedCapture.style.height = exportHeight + 'px';
                clonedCapture.style.overflow = 'visible';
              }
              const clonedCard = clonedDoc.querySelector('.table-card:not(.hidden)');
              if (clonedCard) {
                clonedCard.style.overflow = 'visible';
                clonedCard.style.height = 'auto';
              }
            }
          }).then(canvas => {
            const imageUri = canvas.toDataURL('image/png');

            const now = new Date();
            let dateStr = docDateInput.value;
            if (!dateStr) {
              const yyyy = now.getFullYear();
              const mm = String(now.getMonth() + 1).padStart(2, '0');
              const dd = String(now.getDate()).padStart(2, '0');
              dateStr = `${yyyy}-${mm}-${dd}`;
            }
            const hh = String(now.getHours()).padStart(2, '0');
            const min = String(now.getMinutes()).padStart(2, '0');
            const ss = String(now.getSeconds()).padStart(2, '0');
            const timeStr = `${hh}-${min}-${ss}`;

            const sheetPrefix = currentView === 'narration' 
              ? 'Narration' 
              : (currentView === 'difference'
                ? 'Difference'
                : (currentView === 'backups'
                  ? 'Monthly_Backups'
                  : (state.tabsMeta[currentView]?.name || currentView).replace(/[^a-zA-Z0-9_-]/g, '_')));

            const filename = `${sheetPrefix}-${dateStr}-${timeStr}.png`;

            const link = document.createElement('a');
            link.download = filename;
            link.href = imageUri;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            showToast('Report image downloaded successfully!');
          }).catch(err => {
            console.error('Image capture failed:', err);
            showToast('Image export failed.');
          }).finally(() => {
            document.body.classList.remove('is-exporting-image');
            if (tableResponsive) tableResponsive.scrollLeft = originalScrollLeft;
            adjustAllTextareaHeights();
          });
        } else {
          document.body.classList.remove('is-exporting-image');
          showToast('Export library not loaded.');
        }
      }, 100);
    });
  }

  // ==========================================
  // EXCEL & GOOGLE SHEETS TABLE COPY ENGINE
  // ==========================================

  function getFormattedTableData(targetView) {
    if (targetView === 'narration') {
      const headers = ['No.', 'NARRATION', '1', '2', '3', '4'];
      const rows = [];

      // Reserved rows for all sub-sheets
      tabsConfig.forEach((cfg, idx) => {
        const tabId = cfg.id;
        const tabName = state.tabsMeta[tabId]?.name || cfg.defaultName;
        const subResult = calculateSubTab(tabId);
        const balance = (cfg.group === 'A')
          ? (subResult.hasData ? formatExact(subResult.narrationOutput) : '')
          : (subResult.hasData ? formatTwoDecimals(subResult.narrationOutput) : '');
        rows.push([String(idx + 1), tabName, '', '', '', balance]);
      });

      // Manual rows
      const manualRows = tableBody.querySelectorAll('tr:not([data-reserved-row])');
      manualRows.forEach((r, idx) => {
        const narr = r.querySelector('.col-narration')?.value || '';
        const c1 = r.querySelector('.col-1')?.value || '';
        const c2 = r.querySelector('.col-2')?.value || '';
        const c3 = r.querySelector('.col-3')?.value || '';
        const c4 = r.querySelector('.col-4-display')?.textContent || '';
        rows.push([
          String(tabsConfig.length + idx + 1),
          narr,
          c1,
          c2,
          c3,
          c4
        ]);
      });

      const onHandVal = document.getElementById('onHandStockVal')?.textContent || '';
      const physicalVal = physicalStockInput?.value !== '' ? formatExact(physicalStockInput.value) : '';
      const diffVal = document.getElementById('differenceVal')?.textContent || '';

      const summary = [
        ['', 'ON HAND STOCK', '', '', '', onHandVal],
        ['', 'PHYSICAL STOCK', '', '', '', physicalVal],
        ['', 'DIFFERENCE', '', '', '', diffVal]
      ];

      return {
        title: 'Stock Reconciliation',
        headers,
        rows,
        summary
      };
    }

    // Active Sub-Tab
    const tabId = targetView;
    const cfg = tabsConfig.find(t => t.id === tabId) || tabsConfig[0];
    const meta = state.tabsMeta[tabId] || { name: cfg.defaultName, date: '' };
    const rowsData = state.tabsData[tabId] || [];
    const subResult = calculateSubTab(tabId);

    let headers = [];
    let rows = [];
    let summary = [];

    if (cfg.group === 'A') {
      headers = ['No.', 'Item Name', '2', '3', '4'];
      rows = rowsData.map((r, idx) => [
        String(idx + 1),
        r.col1 || '',
        r.col2 !== undefined && r.col2 !== null && r.col2 !== '' ? String(r.col2) : '',
        r.col3 !== undefined && r.col3 !== null && r.col3 !== '' ? String(r.col3) : '',
        r.col4 !== undefined && r.col4 !== null && r.col4 !== '' ? String(r.col4) : ''
      ]);
      summary = [
        ['', 'Gold Given', subResult.hasData ? formatExact(subResult.totalCol2) : '', '', ''],
        ['', 'RECD', '', subResult.hasData ? formatExact(subResult.recd) : '', subResult.hasData ? formatExact(subResult.totalCol4) : ''],
        ['', 'NET LOSS:', '', '', subResult.hasData ? formatExact(subResult.netLoss) : '']
      ];
    } else if (cfg.group === 'B') {
      headers = ['No.', 'Order / Item Name', 'Amount / Value 1', 'Value 2 (Ref)', 'Value 3 (Ref)'];
      rows = rowsData.map((r, idx) => [
        String(idx + 1),
        r.col1 || '',
        r.col2 !== '' && r.col2 !== undefined && r.col2 !== null ? String(r.col2) : '',
        r.col3 !== '' && r.col3 !== undefined && r.col3 !== null ? String(r.col3) : '',
        r.col4 !== '' && r.col4 !== undefined && r.col4 !== null ? String(r.col4) : ''
      ]);
      summary = [
        ['', 'TOTAL', subResult.hasData ? formatExact(subResult.totalCol2) : '', '', '']
      ];
    } else if (cfg.group === 'C') {
      headers = ['No.', 'DROM / Item Name', 'Input Value A', 'Input Value B', 'Difference'];
      rows = rowsData.map((r, idx) => {
        let diffStr = '';
        if (r.col2 !== '' || r.col3 !== '') {
          const a = cleanFloat(r.col2);
          const b = cleanFloat(r.col3);
          diffStr = formatExact(a - b);
        }
        return [
          String(idx + 1),
          r.col1 || '',
          r.col2 !== '' && r.col2 !== undefined && r.col2 !== null ? String(r.col2) : '',
          r.col3 !== '' && r.col3 !== undefined && r.col3 !== null ? String(r.col3) : '',
          diffStr
        ];
      });
      summary = [
        ['', 'TOTAL', subResult.hasData ? formatExact(subResult.totalCol2) : '', subResult.hasData ? formatExact(subResult.totalCol3) : '', subResult.hasData ? formatExact(subResult.totalDiff) : '']
      ];
    }

    return {
      title: meta.name || cfg.defaultName,
      headers,
      rows,
      summary
    };
  }

  const escapeHtml = (text) => {
    const div = document.createElement('div');
    div.textContent = (text === null || text === undefined) ? '' : String(text);
    return div.innerHTML;
  };

  // --- DISABLE DRAG AND DROP OR LEFT-CLICK DRAG TO COPY AND PASTE FIGURES BETWEEN CELLS ---
  document.addEventListener('dragstart', (e) => {
    // Only permit HTML5 dragstart on Group B row rearrangement handles
    if (!e.target.closest('.row-drag-handle')) {
      e.preventDefault();
    }
  });

  document.addEventListener('drop', (e) => {
    // Prevent dropping dragged figures or text into table cells
    if (e.target.closest('.cell-input, .cell-textarea, .reserved-input, .summary-table-input, .subtab-input')) {
      e.preventDefault();
    }
  });

  // --- AUTO-SCROLL ENGINE DURING DRAG SELECTION ---
  let autoScrollRafId = null;
  let lastDragMouseX = 0;
  let lastDragMouseY = 0;

  function startAutoScrollIfNeeded() {
    if (autoScrollRafId) return;

    const SCROLL_MARGIN = 80; // px from viewport top/bottom to start scrolling
    const MAX_SPEED = 28;     // max scroll speed in px per frame

    const autoScrollStep = () => {
      if (!isRowDragSelecting && !isDraggingCellRange && !isCellMouseDown) {
        stopAutoScroll();
        return;
      }

      const vHeight = window.innerHeight;
      let delta = 0;

      if (lastDragMouseY < SCROLL_MARGIN && lastDragMouseY >= 0) {
        const factor = (SCROLL_MARGIN - lastDragMouseY) / SCROLL_MARGIN;
        delta = -Math.max(4, Math.round(factor * MAX_SPEED));
      } else if (lastDragMouseY > vHeight - SCROLL_MARGIN) {
        const factor = (lastDragMouseY - (vHeight - SCROLL_MARGIN)) / SCROLL_MARGIN;
        delta = Math.max(4, Math.round(factor * MAX_SPEED));
      }

      if (delta !== 0) {
        window.scrollBy(0, delta);

        // Update selection with element under cursor after scrolling
        const safeY = Math.max(10, Math.min(vHeight - 10, lastDragMouseY));
        const safeX = Math.max(10, Math.min(window.innerWidth - 10, lastDragMouseX));
        const el = document.elementFromPoint(safeX, safeY);

        if (el) {
          if (isRowDragSelecting && dragSelectTbody) {
            const tr = el.closest('tr');
            if (tr && tr.closest('tbody') === dragSelectTbody) {
              handleRowDragHover(tr);
            }
          } else if (dragStartCoords && dragStartCoords.table) {
            const td = el.closest('td[data-col-idx]');
            if (td) {
              const coords = getCellCoordinates(td);
              if (coords && coords.tableId === dragStartCoords.tableId) {
                isDraggingCellRange = true;
                updateRangeHighlight(dragStartCoords, coords);
              }
            }
          }
        }
      }

      autoScrollRafId = requestAnimationFrame(autoScrollStep);
    };

    autoScrollRafId = requestAnimationFrame(autoScrollStep);
  }

  function stopAutoScroll() {
    if (autoScrollRafId) {
      cancelAnimationFrame(autoScrollRafId);
      autoScrollRafId = null;
    }
  }

  // Track mouse coordinates globally during drag
  document.addEventListener('mousemove', (e) => {
    lastDragMouseX = e.clientX;
    lastDragMouseY = e.clientY;

    if (isRowDragSelecting || isDraggingCellRange || isCellMouseDown) {
      startAutoScrollIfNeeded();
    }
  });

  // Helper to fetch all valid selectable and copyable data rows from a table
  function getTableDataRows(table) {
    if (!table) return [];
    return Array.from(table.querySelectorAll('tbody tr, tfoot tr.summary-tr')).filter(r => {
      return !r.classList.contains('add-row-tr') &&
             !r.classList.contains('no-copy-row') &&
             !r.hasAttribute('data-copy-ignore') &&
             !r.querySelector('#addBottomRowBtn');
    });
  }

  // --- TABLE CELL RANGE SELECTION ENGINE (Excel / Sheets Multi-Column & Multi-Row Drag) ---
  let activeRangeSelection = null;
  let isCellMouseDown = false;
  let dragStartCoords = null;
  let isDraggingCellRange = false;

  function clearCellSelection() {
    document.querySelectorAll('.ledger-table td.cell-selected').forEach(td => {
      td.classList.remove('cell-selected');
    });
    document.querySelectorAll('.ledger-table tr.has-selected-cells').forEach(tr => {
      tr.classList.remove('has-selected-cells');
    });
    activeRangeSelection = null;
  }

  function getCellCoordinates(td) {
    if (!td || !td.hasAttribute('data-col-idx')) return null;
    const tr = td.closest('tr');
    if (!tr) return null;
    const table = tr.closest('.ledger-table');
    if (!table) return null;

    const allRows = getTableDataRows(table);
    const rowIdx = allRows.indexOf(tr);
    const colIdx = parseInt(td.getAttribute('data-col-idx'), 10);
    if (rowIdx === -1 || isNaN(colIdx)) return null;

    return {
      table,
      tableId: table.id,
      rowIdx,
      colIdx,
      td,
      tr,
      allRows
    };
  }

  let lastFocusedSubTabCell = null;
  if (subTabTableBody) {
    subTabTableBody.addEventListener('focusin', (e) => {
      const target = e.target;
      if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) return;
      const tr = target.closest('tr');
      if (!tr) return;
      const allTrs = Array.from(subTabTableBody.querySelectorAll('tr'));
      const rowIdx = allTrs.indexOf(tr);
      if (rowIdx === -1) return;
      let colIdx = 0;
      if (target.classList.contains('subtab-col-2')) colIdx = 1;
      else if (target.classList.contains('subtab-col-3')) colIdx = 2;
      else if (target.classList.contains('subtab-col-4')) colIdx = 3;
      lastFocusedSubTabCell = { tabId: currentView, rowIdx, colIdx };
    });
  }

  function getActiveSubTabGroup() {
    const cfg = tabsConfig.find(t => t.id === currentView);
    return cfg ? cfg.group : (subTabTable?.getAttribute('data-tab-group') || 'A');
  }

  function flashVisualFeedback(elements, className = 'copy-flash') {
    const list = Array.isArray(elements) ? elements : [elements];
    list.forEach(el => {
      if (!el) return;
      el.classList.remove(className);
      void el.offsetWidth;
      el.classList.add(className);
      setTimeout(() => el.classList.remove(className), 800);
    });
  }

  function updateRangeHighlight(start, current) {
    if (!start || !current || !start.table) return;
    const minRow = Math.min(start.rowIdx, current.rowIdx);
    const maxRow = Math.max(start.rowIdx, current.rowIdx);
    const minCol = Math.min(start.colIdx, current.colIdx);
    const maxCol = Math.max(start.colIdx, current.colIdx);

    const table = start.table;
    const allRows = getTableDataRows(table);
    const selectedCells = [];
    const spanGroupAPhoto = (start.tableId === 'subTabTable' && getActiveSubTabGroup() === 'A' && minCol <= 1 && maxCol >= 2);

    // Clear previous cell selections and row highlights in active table
    table.querySelectorAll('.cell-selected').forEach(cell => cell.classList.remove('cell-selected'));
    table.querySelectorAll('tr.has-selected-cells').forEach(tr => tr.classList.remove('has-selected-cells'));

    for (let r = minRow; r <= maxRow; r++) {
      const tr = allRows[r];
      if (!tr) continue;
      tr.classList.add('has-selected-cells');

      for (let c = minCol; c <= maxCol; c++) {
        const cell = tr.querySelector(`td[data-col-idx="${c}"]`);
        if (cell) {
          cell.classList.add('cell-selected');
          selectedCells.push(cell);
        }
        if (c === 1 && spanGroupAPhoto) {
          const photoCell = tr.querySelector('.subtab-photo-cell');
          if (photoCell) photoCell.classList.add('cell-selected');
        }
      }
    }

    activeRangeSelection = {
      tableId: start.tableId,
      table: start.table,
      minRow,
      maxRow,
      minCol,
      maxCol,
      cells: selectedCells,
      allRows
    };
  }

  // Cell Range Mouse Listeners
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;

    const td = e.target.closest('td[data-col-idx]');
    if (!td) {
      if (!e.target.closest('#stickyColorPanel, .row-palette-popover, .row-palette-btn, .row-num-cell')) {
        clearCellSelection();
      }
      return;
    }

    // Clear full-row selection when user clicks a specific cell
    if (typeof clearRowSelection === 'function') {
      clearRowSelection();
    }

    const coords = getCellCoordinates(td);
    if (!coords) return;

    isCellMouseDown = true;
    dragStartCoords = coords;
    isDraggingCellRange = false;
    updateRangeHighlight(coords, coords);
  });

  document.addEventListener('mousemove', (e) => {
    if (!isCellMouseDown || !dragStartCoords) return;

    const td = e.target.closest('td[data-col-idx]');
    if (!td) return;

    const coords = getCellCoordinates(td);
    if (!coords || coords.tableId !== dragStartCoords.tableId) return;

    if (coords.rowIdx !== dragStartCoords.rowIdx || coords.colIdx !== dragStartCoords.colIdx) {
      isDraggingCellRange = true;
      try {
        window.getSelection()?.removeAllRanges();
      } catch (err) {}
      updateRangeHighlight(dragStartCoords, coords);
    }
  });

  document.addEventListener('mouseup', () => {
    stopAutoScroll();
    if (isDraggingCellRange && activeRangeSelection && activeRangeSelection.cells.length > 1) {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }
    isCellMouseDown = false;
    dragStartCoords = null;
    isDraggingCellRange = false;
  });

  // Helper to build TSV and HTML table from 2D array of strings
  function formatTsvCell(val) {
    const str = (val === null || val === undefined) ? '' : String(val);
    if (str.includes('\t') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function buildClipboardPayloads(cleanRows) {
    const tsv = cleanRows.map(r => r.map(formatTsvCell).join('\t')).join('\r\n');
    const htmlTable = '<table border="1" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:11pt;">' +
      cleanRows.map(r => '<tr>' + r.map(c => `<td style="padding:5px 10px;border:1px solid #cbd5e1;">${escapeHtml(c).replace(/\r?\n/g, '<br>')}</td>`).join('') + '</tr>').join('') +
      '</table>';
    return { tsv, htmlTable };
  }

  function writeGridToClipboard(e, cleanRows, successToastMsg) {
    if (!cleanRows || cleanRows.length === 0) return false;
    const { tsv, htmlTable } = buildClipboardPayloads(cleanRows);

    if (e.clipboardData) {
      e.clipboardData.setData('text/plain', tsv);
      e.clipboardData.setData('text/html', htmlTable);
      e.preventDefault();
      if (successToastMsg) {
        showToast(successToastMsg);
      }
      return true;
    }
    return false;
  }

  async function copyGridToClipboardAsync(cleanRows, successToastMsg) {
    if (!cleanRows || cleanRows.length === 0) return false;
    const { tsv, htmlTable } = buildClipboardPayloads(cleanRows);

    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new window.ClipboardItem({
            'text/plain': new Blob([tsv], { type: 'text/plain' }),
            'text/html': new Blob([htmlTable], { type: 'text/html' })
          })
        ]);
        if (successToastMsg) showToast(successToastMsg);
        return true;
      }
    } catch (err) {
      // Fall through to writeText / execCommand fallback
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(tsv);
        if (successToastMsg) showToast(successToastMsg);
        return true;
      }
    } catch (err) {
      // Fall through to execCommand fallback
    }

    try {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok && successToastMsg) showToast(successToastMsg);
      return ok;
    } catch (err) {
      showToast('Unable to copy automatically. Please press Ctrl+C.');
      return false;
    }
  }

  function extractRowCellsForExcel(tr, tableId) {
    const isSubTab = (tableId === 'subTabTable');
    const group = isSubTab ? getActiveSubTabGroup() : null;

    if (tr.classList.contains('summary-tr')) {
      const labelCell = tr.querySelector('.summary-label-cell');
      const label = labelCell ? labelCell.innerText.replace(/\s+/g, ' ').trim() : '';
      if (isSubTab && group === 'A') {
        const valCells = Array.from(tr.querySelectorAll('.summary-value-cell')).map(c => {
          const inp = c.querySelector('input');
          return inp ? inp.value : c.innerText.replace(/\s+/g, ' ').trim();
        });
        if (tr.classList.contains('summary-loss-tr')) {
          return [label, '', '', '', valCells[0] || ''];
        }
        return [label, '', valCells[0] || '', valCells[1] || '', valCells[2] || ''];
      }
      if (isSubTab) {
        const valCells = Array.from(tr.querySelectorAll('.summary-value-cell')).map(c => {
          const inp = c.querySelector('input');
          return inp ? inp.value : c.innerText.replace(/\s+/g, ' ').trim();
        });
        return [label, ...valCells];
      }
      if (tableId === 'differenceTable') {
        const valCells = Array.from(tr.querySelectorAll('.summary-value-cell')).map(c => {
          const inp = c.querySelector('input');
          return inp ? inp.value : c.innerText.replace(/\s+/g, ' ').trim();
        });
        return [label, '', valCells[0] || '', valCells[1] || '', valCells[2] || ''];
      }
      const valCell = tr.querySelector('.summary-value-cell');
      let val = '';
      if (valCell) {
        const input = valCell.querySelector('input');
        val = input ? input.value : valCell.innerText.replace(/\s+/g, ' ').trim();
      }
      return [label, '', '', '', val];
    }

    const dataCells = Array.from(tr.querySelectorAll('td[data-col-idx]'));
    if (dataCells.length > 0) {
      const vals = dataCells.map(cell => {
        const input = cell.querySelector('input, textarea');
        if (input) return input.value;
        return cell.innerText.replace(/\s+/g, ' ').trim();
      });
      // Group A sub-tabs have an empty Photo cell between Item Name (col 1) and Col 2
      if (isSubTab && group === 'A' && vals.length >= 4) {
        return [vals[0], '', vals[1], vals[2], vals[3]];
      }
      return vals;
    }

    const genericCells = Array.from(tr.querySelectorAll('th:not(.col-num-th):not(.no-capture-cell), td:not(.row-num-cell):not(.no-capture-cell)'));
    return genericCells.map(c => c.innerText.replace(/\s+/g, ' ').trim());
  }

  // --- TABLE COPY HANDLER (Range Drag, Row Selection & Multi-Cell Table Copy for Excel / Google Sheets) ---
  document.addEventListener('copy', (e) => {
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
      if (activeEl.selectionStart !== activeEl.selectionEnd) {
        // Normal single-cell text selection within active input
        return;
      }
    }

    // 1. Check if Multi-Cell Range Drag Selection is active
    if (activeRangeSelection && activeRangeSelection.cells.length > 0) {
      const allRows = activeRangeSelection.allRows || getTableDataRows(activeRangeSelection.table);
      const isSubTabGroupA = (activeRangeSelection.tableId === 'subTabTable' && getActiveSubTabGroup() === 'A');
      const extractedRows = [];

      for (let r = activeRangeSelection.minRow; r <= activeRangeSelection.maxRow; r++) {
        const tr = allRows[r];
        if (!tr) continue;

        if (tr.classList.contains('summary-tr')) {
          const fullSummary = extractRowCellsForExcel(tr, activeRangeSelection.tableId);
          const summaryRow = [];
          for (let c = activeRangeSelection.minCol; c <= activeRangeSelection.maxCol; c++) {
            if (isSubTabGroupA) {
              if (c === 1) summaryRow.push(fullSummary[0] || '');
              else summaryRow.push(fullSummary[c] || '');
            } else {
              summaryRow.push(fullSummary[c - 1] || '');
            }
            if (c === 1 && isSubTabGroupA && activeRangeSelection.maxCol >= 2) {
              summaryRow.push('');
            }
          }
          extractedRows.push(summaryRow);
        } else {
          const rowData = [];
          for (let c = activeRangeSelection.minCol; c <= activeRangeSelection.maxCol; c++) {
            const td = tr.querySelector(`td[data-col-idx="${c}"]`);
            if (td) {
              const input = td.querySelector('input, textarea');
              const val = input ? input.value : td.innerText.replace(/\s+/g, ' ').trim();
              rowData.push(val);
            } else {
              rowData.push('');
            }
            if (c === 1 && isSubTabGroupA && activeRangeSelection.maxCol >= 2) {
              rowData.push('');
            }
          }
          extractedRows.push(rowData);
        }
      }

      const cleanRows = extractedRows.filter(r => r && r.length > 0 && !r.join(' ').toLowerCase().includes('add extra row'));
      if (cleanRows.length > 0) {
        const colCount = cleanRows[0].length;
        if (writeGridToClipboard(e, cleanRows, `Copied ${cleanRows.length} row(s) [${colCount} col(s)] for Excel!`)) {
          flashVisualFeedback(activeRangeSelection.cells, 'copy-flash');
          return;
        }
      }
    }

    // 2. Check if Row Selection (.row-selected) is active
    const selectedTrs = Array.from(document.querySelectorAll('.ledger-table tr.row-selected')).filter(tr => {
      return !tr.classList.contains('add-row-tr') &&
             !tr.classList.contains('no-copy-row') &&
             !tr.hasAttribute('data-copy-ignore') &&
             !tr.querySelector('#addBottomRowBtn');
    });

    if (selectedTrs.length > 0) {
      const tableId = selectedTrs[0].closest('.ledger-table')?.id || '';
      const extractedRows = selectedTrs.map(tr => extractRowCellsForExcel(tr, tableId));

      const cleanRows = extractedRows.filter(r => r && r.length > 0 && !r.join(' ').toLowerCase().includes('add extra row'));
      if (cleanRows.length > 0) {
        if (writeGridToClipboard(e, cleanRows, `Copied ${cleanRows.length} selected row(s) for Excel!`)) {
          flashVisualFeedback(selectedTrs, 'copy-flash');
          return;
        }
      }
    }

    // 3. Native text selection across table cells / rows
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;

    const recTable = document.getElementById('reconciliationTable');
    const subTable = document.getElementById('subTabTable');
    const diffTable = document.getElementById('differenceTable');
    let targetTable = null;

    if (recTable && (recTable.contains(selection.anchorNode) || recTable.contains(selection.focusNode) || selection.containsNode(recTable, true))) {
      targetTable = recTable;
    } else if (subTable && (subTable.contains(selection.anchorNode) || subTable.contains(selection.focusNode) || selection.containsNode(subTable, true))) {
      targetTable = subTable;
    } else if (diffTable && (diffTable.contains(selection.anchorNode) || diffTable.contains(selection.focusNode) || selection.containsNode(diffTable, true))) {
      targetTable = diffTable;
    }

    if (!targetTable) {
      const rawText = selection.toString();
      if (rawText.toLowerCase().includes('add extra row')) {
        const cleaned = rawText.split(/\r?\n/).filter(line => !line.toLowerCase().includes('add extra row')).join('\r\n');
        if (e.clipboardData) {
          e.clipboardData.setData('text/plain', cleaned);
          e.preventDefault();
        }
      }
      return;
    }

    const tableRows = getTableDataRows(targetTable);
    const selectedRows = tableRows.filter(tr => {
      try {
        return selection.containsNode(tr, true);
      } catch (err) {
        return false;
      }
    });

    if (selectedRows.length === 0) return;

    const extractedData = selectedRows.map(tr => extractRowCellsForExcel(tr, targetTable.id));

    const cleanRows = extractedData.filter(r => r && r.length > 0 && !r.join(' ').toLowerCase().includes('add extra row'));
    if (cleanRows.length > 0) {
      if (writeGridToClipboard(e, cleanRows, `Copied ${cleanRows.length} selected table row(s) for Excel!`)) {
        flashVisualFeedback(selectedRows, 'copy-flash');
      }
    }
  });

  // Parse TSV (with RFC4180-style quoted cells from Excel/Sheets) into a 2D array
  function parseClipboardTsvGrid(text) {
    if (!text) return [];
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < normalized.length; i++) {
      const ch = normalized[i];
      if (inQuotes) {
        if (ch === '"') {
          if (normalized[i + 1] === '"') {
            currentCell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"' && currentCell === '') {
          inQuotes = true;
        } else if (ch === '\t') {
          currentRow.push(currentCell);
          currentCell = '';
        } else if (ch === '\n') {
          currentRow.push(currentCell);
          rows.push(currentRow);
          currentRow = [];
          currentCell = '';
        } else {
          currentCell += ch;
        }
      }
    }
    if (currentCell !== '' || currentRow.length > 0) {
      currentRow.push(currentCell);
      rows.push(currentRow);
    }

    // Trim trailing completely empty rows
    while (rows.length > 0 && rows[rows.length - 1].every(c => c.trim() === '')) {
      rows.pop();
    }
    return rows;
  }

  function resolveSubTabPasteTarget(tabId, targetEl) {
    const allTrs = subTabTableBody ? Array.from(subTabTableBody.querySelectorAll('tr')) : [];

    // 1. Direct input/textarea focus
    if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA') && subTabTableBody && subTabTableBody.contains(targetEl)) {
      const tr = targetEl.closest('tr');
      const rowIdx = tr ? allTrs.indexOf(tr) : -1;
      if (rowIdx !== -1) {
        let colIdx = 0;
        if (targetEl.classList.contains('subtab-col-2')) colIdx = 1;
        else if (targetEl.classList.contains('subtab-col-3')) colIdx = 2;
        else if (targetEl.classList.contains('subtab-col-4')) colIdx = 3;
        return { rowIdx, colIdx };
      }
    }

    // 2. Active cell-range selection in subTabTable
    if (activeRangeSelection && activeRangeSelection.tableId === 'subTabTable' && activeRangeSelection.cells.length > 0) {
      const firstRowIdx = Math.min(activeRangeSelection.minRow, Math.max(0, allTrs.length - 1));
      const colIdx = Math.max(0, Math.min(3, activeRangeSelection.minCol - 1));
      return { rowIdx: firstRowIdx, colIdx };
    }

    // 3. Row selection (.row-selected) in subTabTableBody
    if (subTabTableBody) {
      const selectedRow = subTabTableBody.querySelector('tr.row-selected');
      if (selectedRow) {
        const rowIdx = allTrs.indexOf(selectedRow);
        if (rowIdx !== -1) return { rowIdx, colIdx: 0 };
      }
    }

    // 4. Last focused cell in this tab (for visual Paste button click)
    if (lastFocusedSubTabCell && lastFocusedSubTabCell.tabId === tabId) {
      return { rowIdx: lastFocusedSubTabCell.rowIdx, colIdx: lastFocusedSubTabCell.colIdx };
    }

    // 5. Fallback: first completely empty row, or append at end
    const existing = state.tabsData[tabId] || [];
    const firstEmptyIdx = existing.findIndex(r =>
      !(r.col1 || '').trim() &&
      (r.col2 === '' || r.col2 === undefined || r.col2 === null) &&
      (r.col3 === '' || r.col3 === undefined || r.col3 === null) &&
      (r.col4 === '' || r.col4 === undefined || r.col4 === null) &&
      !r.photoId
    );
    return { rowIdx: firstEmptyIdx !== -1 ? firstEmptyIdx : existing.length, colIdx: 0 };
  }

  function applySubTabPasteText(text, targetEl = null) {
    const parsedRows = parseClipboardTsvGrid(text);
    if (parsedRows.length === 0) return false;

    const tabId = currentView.startsWith('tab') ? currentView : (tabsConfig[0]?.id || 'tab1');
    const cfg = tabsConfig.find(t => t.id === tabId) || { group: 'A' };
    const { rowIdx: startRowIdx, colIdx: startColIdx } = resolveSubTabPasteTarget(tabId, targetEl);

    recordTabUndoState(tabId);

    if (!getSafeProp(state.tabsData, tabId)) {
      setSafeProp(state.tabsData, tabId, []);
    }

    const colKeys = ['col1', 'col2', 'col3', 'col4'];
    const maxCols = Math.max(...parsedRows.map(r => r.length));

    // In Group A, the Photo column sits between Item Name (col1) and Col 2.
    // When pasting from Excel starting at col1, detect if column index 1 is the empty Photo column.
    const isGroupAPhotoPresent = (
      cfg.group === 'A' &&
      startColIdx === 0 &&
      (maxCols >= 5 || (maxCols >= 3 && parsedRows.every(r => (r[1] || '').trim() === '')))
    );

    const touchedRowIndices = [];

    parsedRows.forEach((parts, i) => {
      const rowIdx = startRowIdx + i;
      while (rowIdx >= state.tabsData[tabId].length) {
        state.tabsData[tabId].push({ col1: '', col2: '', col3: '', col4: '' });
      }
      touchedRowIndices.push(rowIdx);

      parts.forEach((part, pIdx) => {
        let targetKeyIdx = startColIdx + pIdx;

        if (isGroupAPhotoPresent) {
          if (pIdx === 1) {
            // Photo cell position: always skip without affecting existing photoId
            return;
          }
          if (pIdx >= 2) {
            targetKeyIdx = startColIdx + pIdx - 1;
          }
        }

        const colKey = colKeys[targetKeyIdx];
        if (!colKey) return;
        // Group C col4 is computed (Difference)
        if (cfg.group === 'C' && colKey === 'col4') return;

        const isNumCol = (colKey !== 'col1');
        const val = isNumCol ? part.replace(/,/g, '').trim() : part.trim();
        const targetRow = state.tabsData[tabId][rowIdx];
        switch (colKey) {
          case 'col1': targetRow.col1 = val; break;
          case 'col2': targetRow.col2 = val; break;
          case 'col3': targetRow.col3 = val; break;
          case 'col4': targetRow.col4 = val; break;
        }
      });
    });

    invalidateSubTab(tabId);
    renderActiveSubTabView();
    calculateReconciliation(true);
    flushPendingSync();
    adjustAllTextareaHeights();

    if (subTabTableBody) {
      const newTrs = Array.from(subTabTableBody.querySelectorAll('tr'));
      const pastedTrs = touchedRowIndices.map(idx => newTrs[idx]).filter(Boolean);
      flashVisualFeedback(pastedTrs, 'paste-flash');
    }

    showToast(`Pasted ${parsedRows.length} row(s) in exact format.`);
    return true;
  }

  // --- SPECIAL PASTE & MULTI-LINE / MULTI-COLUMN ENGINE (Excel / WhatsApp / TSV / Multi-Row Paste) ---
  document.addEventListener('paste', (e) => {
    const target = e.target;
    const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    const isSubTabActive = currentView.startsWith('tab');
    const table = isInput ? target.closest('.ledger-table') : null;

    // Allow Ctrl+V paste in Sub-Tab view even when a cell range or row is selected (focus on body)
    const canPasteToSubTab = isSubTabActive && (
      (table && table.id === 'subTabTable') ||
      (!isInput && (
        (activeRangeSelection && activeRangeSelection.tableId === 'subTabTable') ||
        (subTabTableBody && subTabTableBody.querySelector('tr.row-selected'))
      ))
    );

    if (!table && !canPasteToSubTab) return;

    const clipboardData = e.clipboardData || window.clipboardData;
    if (!clipboardData) return;
    const text = clipboardData.getData('text');
    if (!text) return;

    const hasNewlines = text.includes('\n') || text.includes('\r');
    const hasTabs = text.includes('\t');

    // If inside an input with NEITHER newlines NOR tabs, proceed normally with standard single-cell paste
    if (isInput && !hasNewlines && !hasTabs) {
      return;
    }

    e.preventDefault();

    if (table && table.id === 'differenceTable') {
      applyDifferencePasteText(text, target);
      return;
    }

    if (canPasteToSubTab || (table && table.id === 'subTabTable')) {
      applySubTabPasteText(text, isInput ? target : null);
      return;
    }

    // Clean lines without stripping leading column tabs
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    while (rawLines.length > 0 && rawLines[rawLines.length - 1].trim() === '') {
      rawLines.pop();
    }
    if (rawLines.length === 0) return;

    {
      // NARRATION TABLE MULTI-LINE & HORIZONTAL SPREAD PASTE
      const targetTr = target.closest('tr');
      if (!targetTr || !tableBody) return;

      let allTrs = Array.from(tableBody.querySelectorAll('tr'));
      const startRowIdx = allTrs.indexOf(targetTr);
      if (startRowIdx === -1) return;

      recordNarrationUndoState();

      let startColIdx = 0;
      if (target.classList.contains('col-1')) startColIdx = 1;
      else if (target.classList.contains('col-2')) startColIdx = 2;
      else if (target.classList.contains('col-3')) startColIdx = 3;

      let anyTabRenamed = false;

      rawLines.forEach((line, i) => {
        const rowIdx = startRowIdx + i;
        while (rowIdx >= allTrs.length) {
          const newTr = createManualRowElement({ narration: '', c1: '', c2: '', c3: '' });
          allTrs.push(newTr || tableBody.lastElementChild);
        }

        const tr = allTrs[rowIdx];
        if (!tr) return;

        const narrInput = tr.querySelector('.col-narration');
        const c1Input = tr.querySelector('.col-1');
        const c2Input = tr.querySelector('.col-2');
        const c3Input = tr.querySelector('.col-3');
        const colInputs = [narrInput, c1Input, c2Input, c3Input];

        if (line.includes('\t')) {
          const parts = line.split('\t');
          parts.forEach((part, pIdx) => {
            const inp = colInputs[startColIdx + pIdx];
            if (!inp) return;
            if (inp.classList.contains('col-narration')) {
              const val = part.trim();
              inp.value = val;
              const reservedIdx = parseInt(tr.getAttribute('data-reserved-row'), 10);
              if (!isNaN(reservedIdx) && tabsConfig[reservedIdx - 1]) {
                const tabId = tabsConfig[reservedIdx - 1].id;
                const meta = getSafeProp(state.tabsMeta, tabId);
                if (meta) {
                  meta.name = val;
                  anyTabRenamed = true;
                }
              }
            } else if (!inp.readOnly) {
              inp.value = part.replace(/,/g, '').trim();
            }
          });
        } else {
          const inp = colInputs[startColIdx];
          if (inp) {
            if (inp.classList.contains('col-narration')) {
              const val = line.trim();
              inp.value = val;
              const reservedIdx = parseInt(tr.getAttribute('data-reserved-row'), 10);
              if (!isNaN(reservedIdx) && tabsConfig[reservedIdx - 1]) {
                const tabId = tabsConfig[reservedIdx - 1].id;
                const meta = getSafeProp(state.tabsMeta, tabId);
                if (meta) {
                  meta.name = val;
                  anyTabRenamed = true;
                }
              }
            } else if (!inp.readOnly) {
              inp.value = line.replace(/,/g, '').trim();
            }
          }
        }
      });

      if (anyTabRenamed) {
        updateSidebarTabNames();
      }

      updateRowIndices();
      calculateReconciliation(true);
      saveStateAndSync();
      flushPendingSync();
      adjustAllTextareaHeights();
      showToast(`Pasted ${rawLines.length} row(s) accurately across columns.`);
    }
  });

  // ==========================================================================
  // GROUP A MONTHLY BACKUPS & SUMMARY SYSTEM
  // ==========================================================================

  const groupABackupsMap = new Map(); // Map<tabId, Array<{ id, date, tabName, totalCol3, netLoss, isManual, updatedAt }>>
  let activeBackupTabId = null;
  let selectedBackupMonth = new Date().toISOString().slice(0, 7); // Default YYYY-MM, 'ALL', or 'CUSTOM'
  let customBackupFromDate = new Date().toISOString().slice(0, 7) + '-01';
  let customBackupToDate = new Date().toISOString().split('T')[0];
  let editingBackupEntryId = null;
  let isBackupsLocalUpdate = false;
  let lastAppliedBackupsTimestamp = 0;

  function isSafeBackupTabKey(key) {
    return typeof key === 'string' && /^tab[a-zA-Z0-9_-]{1,40}$/.test(key);
  }

  function sanitizeBackupEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const photos = Array.isArray(raw.photos)
      ? raw.photos
          .filter(p => p && typeof p.photoId === 'string' && p.photoId)
          .map(p => ({
            photoId: p.photoId,
            itemName: typeof p.itemName === 'string' ? p.itemName : ''
          }))
      : [];
    return {
      id: typeof raw.id === 'string' ? raw.id : ('bkp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
      date: typeof raw.date === 'string' ? raw.date : '',
      tabName: typeof raw.tabName === 'string' ? raw.tabName : '',
      note: typeof raw.note === 'string' ? raw.note : '',
      totalCol3: cleanFloat(raw.totalCol3),
      netLoss: cleanFloat(raw.netLoss),
      isManual: Boolean(raw.isManual),
      photos,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now()
    };
  }

  function hydrateGroupABackupsMap(rawObj) {
    if (!rawObj || typeof rawObj !== 'object') return;
    groupABackupsMap.clear();
    for (const [key, list] of Object.entries(rawObj)) {
      if (!isSafeBackupTabKey(key) || !Array.isArray(list)) continue;
      const sanitizedList = [];
      for (let i = 0; i < list.length; i++) {
        const clean = sanitizeBackupEntry(list[i]);
        if (clean) sanitizedList.push(clean);
      }
      groupABackupsMap.set(key, sanitizedList);
    }
  }

  function serializeGroupABackups() {
    const entries = [];
    for (const [key, list] of groupABackupsMap.entries()) {
      if (isSafeBackupTabKey(key) && Array.isArray(list)) {
        entries.push([key, list.slice()]);
      }
    }
    return Object.fromEntries(entries);
  }

  function getBackupListForTab(tabId) {
    if (!isSafeBackupTabKey(tabId)) return [];
    return groupABackupsMap.get(tabId) || [];
  }

  function loadGroupABackupsFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.GROUP_A_BACKUPS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          hydrateGroupABackupsMap(parsed);
        }
      }
    } catch (e) {
      console.warn('Failed to load Group A backups:', e);
    }
  }

  function setButtonLoading(btn, isLoading, loadingText) {
    if (!btn) return;
    if (isLoading) {
      if (!buttonOrigNodesMap.has(btn)) {
        buttonOrigNodesMap.set(btn, Array.from(btn.childNodes));
      }
      btn.disabled = true;
      btn.classList.add('is-loading');
      btn.textContent = '';
      const icon = document.createElement('i');
      icon.setAttribute('data-lucide', 'loader-2');
      icon.className = 'spin-icon';
      btn.appendChild(icon);
      if (loadingText) {
        const span = document.createElement('span');
        span.textContent = loadingText;
        btn.appendChild(span);
      }
      refreshIcons(btn);
    } else {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      const savedNodes = buttonOrigNodesMap.get(btn);
      if (savedNodes) {
        btn.replaceChildren(...savedNodes);
        buttonOrigNodesMap.delete(btn);
        refreshIcons(btn);
      }
    }
  }

  function saveGroupABackupsAndSync() {
    const serialized = serializeGroupABackups();
    const payload = {
      backups: serialized,
      lastUpdated: Date.now(),
      deviceId: syncDeviceId
    };

    try {
      localStorage.setItem(STORAGE_KEYS.GROUP_A_BACKUPS, JSON.stringify(serialized));
    } catch (e) {
      console.warn('LocalStorage backup save warning:', e);
    }

    if (localBroadcastChannel) {
      try {
        localBroadcastChannel.postMessage({
          type: 'NAR_BACKUPS_SYNC',
          payload
        });
      } catch (e) {}
    }

    // Run backend synchronization asynchronously so UI updates optimistically
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      // Safety timeout so button loading state never hangs if network/Firebase stalls
      setTimeout(done, 2000);

      setTimeout(() => {
        try {
          const tasks = [];

          if (firebaseBackupsRef) {
            isBackupsLocalUpdate = true;
            tasks.push(
              Promise.resolve(firebaseBackupsRef.set(payload)).catch((err) => {
                console.warn('Firebase backups node save warning:', err);
              }).finally(() => {
                isBackupsLocalUpdate = false;
              })
            );
          }

          if (firebaseDbRef) {
            const fullPayload = getSerializedState();
            isLocalUpdate = true;
            tasks.push(
              Promise.resolve(firebaseDbRef.set(fullPayload)).catch((err) => {
                console.warn('Firebase main node backup sync warning:', err);
              }).finally(() => {
                isLocalUpdate = false;
              })
            );
          }

          if (supabaseRealtimeChannel) {
            try {
              const res = supabaseRealtimeChannel.send({
                type: 'broadcast',
                event: 'backups_update',
                payload
              });
              if (res && typeof res.then === 'function') {
                tasks.push(res.catch(() => {}));
              }
            } catch (e) {}
          }

          Promise.all(tasks).finally(done);
        } catch (err) {
          console.warn('Backup sync dispatch error:', err);
          done();
        }
      }, 0);
    });
  }

  function applyIncomingBackups(data) {
    if (!data || !data.backups || typeof data.backups !== 'object') return;
    if (data.deviceId === syncDeviceId) return;
    if (data.lastUpdated && data.lastUpdated < lastAppliedBackupsTimestamp) return;

    lastAppliedBackupsTimestamp = data.lastUpdated || Date.now();
    hydrateGroupABackupsMap(data.backups);

    try {
      localStorage.setItem(STORAGE_KEYS.GROUP_A_BACKUPS, JSON.stringify(serializeGroupABackups()));
    } catch (e) {}

    if (currentView === 'backups') {
      renderBackupsView();
    }
  }

  function getGroupATabs() {
    return tabsConfig.filter(t => t.group === 'A');
  }

  function formatBackupMonthLabel(ym) {
    if (ym === 'ALL') return 'All Months';
    if (ym === 'CUSTOM') {
      const from = customBackupFromDate || 'Start';
      const to = customBackupToDate || 'End';
      return `${from} to ${to}`;
    }
    const parts = ym.split('-');
    if (parts.length !== 2) return ym;
    const year = parseInt(parts[0], 10);
    const monthIdx = parseInt(parts[1], 10) - 1;
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    if (monthIdx >= 0 && monthIdx < 12 && !isNaN(year)) {
      return `${monthNames[monthIdx]} ${year}`;
    }
    return ym;
  }

  function addBackupRecord(tabId, { date, tabName, note, totalCol3, netLoss, isManual, photos }) {
    if (!isSafeBackupTabKey(tabId)) return { entry: null, syncPromise: Promise.resolve() };
    const list = groupABackupsMap.get(tabId) || [];
    const cleanPhotos = Array.isArray(photos)
      ? photos
          .filter(p => p && typeof p.photoId === 'string' && p.photoId)
          .map(p => ({ photoId: p.photoId, itemName: String(p.itemName || '') }))
      : [];
    const entry = {
      id: 'bkp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      date: String(date || ''),
      tabName: String(tabName || ''),
      note: String(note || ''),
      totalCol3: cleanFloat(totalCol3),
      netLoss: cleanFloat(netLoss),
      isManual: Boolean(isManual),
      photos: cleanPhotos,
      updatedAt: Date.now()
    };
    list.push(entry);
    groupABackupsMap.set(tabId, list);
    const syncPromise = saveGroupABackupsAndSync();
    return { entry, syncPromise };
  }

  function updateBackupRecord(tabId, entryId, { date, totalCol3, netLoss, isManual, photos }) {
    if (!isSafeBackupTabKey(tabId)) return { updated: false, syncPromise: Promise.resolve() };
    const list = groupABackupsMap.get(tabId);
    if (!Array.isArray(list)) return { updated: false, syncPromise: Promise.resolve() };
    const item = list.find(e => e.id === entryId);
    if (!item) return { updated: false, syncPromise: Promise.resolve() };

    const oldPhotos = Array.isArray(item.photos) ? item.photos.slice() : [];

    item.date = String(date || '');
    item.totalCol3 = cleanFloat(totalCol3);
    item.netLoss = cleanFloat(netLoss);
    if (typeof isManual === 'boolean') {
      item.isManual = isManual;
    }
    if (Array.isArray(photos)) {
      item.photos = photos
        .filter(p => p && typeof p.photoId === 'string' && p.photoId)
        .map(p => ({ photoId: p.photoId, itemName: String(p.itemName || '') }));
    }
    item.updatedAt = Date.now();

    oldPhotos.forEach(p => {
      if (p && p.photoId) deleteItemPhotoIfUnused(p.photoId);
    });

    const syncPromise = saveGroupABackupsAndSync();
    return { updated: true, syncPromise };
  }

  function deleteBackupRecord(tabId, entryId) {
    if (!isSafeBackupTabKey(tabId)) return Promise.resolve();
    const list = groupABackupsMap.get(tabId);
    if (!Array.isArray(list)) return Promise.resolve();
    const targetEntry = list.find(e => e.id === entryId);
    const targetPhotos = (targetEntry && Array.isArray(targetEntry.photos)) ? targetEntry.photos.slice() : [];

    groupABackupsMap.set(tabId, list.filter(e => e.id !== entryId));

    targetPhotos.forEach(p => {
      if (p && p.photoId) {
        deleteItemPhotoIfUnused(p.photoId);
      }
    });

    return saveGroupABackupsAndSync();
  }

  function handleSaveSubTabToBackup() {
    if (!currentView.startsWith('tab')) return;
    if (subTabSaveBackupBtn && subTabSaveBackupBtn.disabled) return;

    const cfg = tabsConfig.find(t => t.id === currentView);
    if (!cfg || cfg.group !== 'A') return;

    const meta = state.tabsMeta[currentView] || {};
    const tabName = meta.name || cfg.defaultName;
    const dateVal = (subTabDateInput && subTabDateInput.value) || meta.date || new Date().toISOString().split('T')[0];

    invalidateSubTab(currentView);
    const subResult = calculateSubTab(currentView);
    const col3Total = subResult.hasData ? cleanFloat(subResult.totalCol3) : 0;
    const netLossVal = subResult.hasData ? cleanFloat(subResult.netLoss) : 0;

    const existingForDate = getBackupListForTab(currentView).filter(e => e.date === dateVal);
    const emptyNote = !subResult.hasData
      ? '\n\nWarning: No numeric entries found in this tab (values will be saved as 0).'
      : '';

    const executeBackupAction = (mode, targetEntryId = null) => {
      setButtonLoading(subTabSaveBackupBtn, true, 'Saving...');

      const tabPhotos = (state.tabsData[currentView] || [])
        .filter(r => r && r.photoId && itemPhotosCache[r.photoId])
        .map(r => ({
          photoId: r.photoId,
          itemName: (r.col1 || '').trim()
        }));

      let syncPromise;
      if (mode === 'update' && targetEntryId) {
        const res = updateBackupRecord(currentView, targetEntryId, {
          date: dateVal,
          totalCol3: col3Total,
          netLoss: netLossVal,
          isManual: false,
          photos: tabPhotos
        });
        syncPromise = res.syncPromise;
        showToast(`Existing backup updated for "${tabName}" (${dateVal}).`);
      } else {
        const res = addBackupRecord(currentView, {
          date: dateVal,
          tabName,
          totalCol3: col3Total,
          netLoss: netLossVal,
          isManual: false,
          photos: tabPhotos
        });
        syncPromise = res.syncPromise;
        showToast(
          mode === 'append'
            ? `New backup entry appended for "${tabName}" (${dateVal}).`
            : `Backup saved for "${tabName}" (${dateVal}).`
        );
      }

      if (currentView === 'backups') {
        renderBackupsView();
      }

      syncPromise.finally(() => {
        setButtonLoading(subTabSaveBackupBtn, false);
      });
    };

    if (existingForDate.length > 0) {
      const latestExisting = existingForDate[existingForDate.length - 1];
      showConfirmModal(
        `Duplicate Date — ${tabName}`,
        `A backup record already exists for ${dateVal} (Col 3: ${formatExact(latestExisting.totalCol3)}, Net Loss: ${formatExact(latestExisting.netLoss)}).\n\nNew values — Column 3 Total: ${formatExact(col3Total)} | Net Loss: ${formatExact(netLossVal)}${emptyNote}\n\nWould you like to update the existing entry or append a new one?`,
        () => executeBackupAction('update', latestExisting.id),
        {
          confirmText: 'Update Existing',
          confirmClass: 'btn-primary',
          altText: 'Append New',
          altClass: 'btn-secondary',
          onAlt: () => executeBackupAction('append')
        }
      );
    } else {
      showConfirmModal(
        `Save Backup — ${tabName}`,
        `Date: ${dateVal} | Column 3 Total: ${formatExact(col3Total)} | Net Loss: ${formatExact(netLossVal)}${emptyNote}`,
        () => executeBackupAction('create'),
        { confirmText: 'Save Backup', confirmClass: 'btn-primary' }
      );
    }
  }

  function renderBackupsView() {
    if (!backupsView) return;
    const groupATabs = getGroupATabs();

    if (groupATabs.length === 0) {
      if (backupSubTabsBar) {
        backupSubTabsBar.innerHTML = '<span style="color: var(--text-muted); font-size: 0.85rem;">No Group A tabs found.</span>';
      }
      if (backupLogTableBody) {
        backupLogTableBody.innerHTML = '<tr><td colspan="7" class="backup-empty-state">Create a Group A tab to start recording monthly backups.</td></tr>';
      }
      return;
    }

    if (!activeBackupTabId || !groupATabs.some(t => t.id === activeBackupTabId)) {
      activeBackupTabId = groupATabs[0].id;
    }

    const activeCfg = groupATabs.find(t => t.id === activeBackupTabId);
    const activeTabName = state.tabsMeta[activeBackupTabId]?.name || activeCfg.defaultName;

    // 1. Render mirrored Group A sub-tab pills (XSS-safe textContent)
    if (backupSubTabsBar) {
      backupSubTabsBar.innerHTML = '';
      groupATabs.forEach(cfg => {
        const name = state.tabsMeta[cfg.id]?.name || cfg.defaultName;
        const count = getBackupListForTab(cfg.id).length;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `backup-subtab-pill ${cfg.id === activeBackupTabId ? 'active' : ''}`;

        const nameSpan = document.createElement('span');
        nameSpan.textContent = name;
        const countSpan = document.createElement('span');
        countSpan.className = 'backup-subtab-count';
        countSpan.textContent = String(count);

        pill.appendChild(nameSpan);
        pill.appendChild(countSpan);
        pill.addEventListener('click', () => {
          activeBackupTabId = cfg.id;
          renderBackupsView();
        });
        backupSubTabsBar.appendChild(pill);
      });
    }

    const allEntries = getBackupListForTab(activeBackupTabId);

    // 2. Populate Month Filter Dropdown
    const currentYM = new Date().toISOString().slice(0, 7);
    const monthsSet = new Set([currentYM]);
    allEntries.forEach(e => {
      if (e.date && e.date.length >= 7) {
        monthsSet.add(e.date.slice(0, 7));
      }
    });
    const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

    if (backupMonthSelect) {
      if (selectedBackupMonth !== 'ALL' && selectedBackupMonth !== 'CUSTOM' && !monthsSet.has(selectedBackupMonth)) {
        selectedBackupMonth = currentYM;
      }
      backupMonthSelect.innerHTML = '';
      sortedMonths.forEach(ym => {
        const opt = document.createElement('option');
        opt.value = ym;
        opt.textContent = formatBackupMonthLabel(ym);
        if (ym === selectedBackupMonth) opt.selected = true;
        backupMonthSelect.appendChild(opt);
      });
      const allOpt = document.createElement('option');
      allOpt.value = 'ALL';
      allOpt.textContent = 'All Months';
      if (selectedBackupMonth === 'ALL') allOpt.selected = true;
      backupMonthSelect.appendChild(allOpt);

      const customOpt = document.createElement('option');
      customOpt.value = 'CUSTOM';
      customOpt.textContent = 'Custom Date Range';
      if (selectedBackupMonth === 'CUSTOM') customOpt.selected = true;
      backupMonthSelect.appendChild(customOpt);
    }

    if (backupCustomDateRange) {
      if (selectedBackupMonth === 'CUSTOM') {
        backupCustomDateRange.classList.remove('hidden');
        if (backupFromDateInput && backupFromDateInput.value !== customBackupFromDate) {
          backupFromDateInput.value = customBackupFromDate;
        }
        if (backupToDateInput && backupToDateInput.value !== customBackupToDate) {
          backupToDateInput.value = customBackupToDate;
        }
      } else {
        backupCustomDateRange.classList.add('hidden');
      }
    }

    // 3. Filter and Sort Chronologically
    const filtered = allEntries
      .filter(e => {
        if (selectedBackupMonth === 'ALL') return true;
        if (selectedBackupMonth === 'CUSTOM') {
          if (!e.date) return false;
          if (customBackupFromDate && e.date < customBackupFromDate) return false;
          if (customBackupToDate && e.date > customBackupToDate) return false;
          return true;
        }
        return e.date && e.date.startsWith(selectedBackupMonth);
      })
      .slice()
      .sort((a, b) => {
        const cmp = (a.date || '').localeCompare(b.date || '');
        if (cmp !== 0) return cmp;
        return (a.updatedAt || 0) - (b.updatedAt || 0);
      });

    // 4. Calculate Exact Monthly Grand Totals
    let grandCol3 = 0;
    let grandLoss = 0;
    filtered.forEach(e => {
      grandCol3 = cleanFloat(grandCol3 + cleanFloat(e.totalCol3));
      grandLoss = cleanFloat(grandLoss + cleanFloat(e.netLoss));
    });

    if (backupActiveTabNameVal) backupActiveTabNameVal.textContent = activeTabName;
    if (backupEntryCountVal) backupEntryCountVal.textContent = String(filtered.length);
    if (backupGrandCol3Val) backupGrandCol3Val.textContent = formatExact(grandCol3);
    if (backupGrandLossVal) backupGrandLossVal.textContent = formatExact(grandLoss);
    if (backupFootCol3Total) backupFootCol3Total.textContent = formatExact(grandCol3);
    if (backupFootNetLossTotal) backupFootNetLossTotal.textContent = formatExact(grandLoss);

    // 5. Render Log Rows (XSS-safe DOM creation)
    if (backupLogTableBody) {
      backupLogTableBody.innerHTML = '';
      if (filtered.length === 0) {
        const emptyTr = document.createElement('tr');
        const emptyTd = document.createElement('td');
        emptyTd.colSpan = 7;
        emptyTd.className = 'backup-empty-state';

        const tabStrong1 = document.createElement('strong');
        tabStrong1.textContent = activeTabName;
        const saveStrong = document.createElement('strong');
        saveStrong.textContent = 'Save to Backup';
        const tabStrong2 = document.createElement('strong');
        tabStrong2.textContent = activeTabName;
        const manualStrong = document.createElement('strong');
        manualStrong.textContent = 'Manual Entry';

        emptyTd.appendChild(document.createTextNode('No backup entries for '));
        emptyTd.appendChild(tabStrong1);
        emptyTd.appendChild(document.createTextNode(` in ${formatBackupMonthLabel(selectedBackupMonth)}. Use `));
        emptyTd.appendChild(saveStrong);
        emptyTd.appendChild(document.createTextNode(' inside '));
        emptyTd.appendChild(tabStrong2);
        emptyTd.appendChild(document.createTextNode(' or click '));
        emptyTd.appendChild(manualStrong);
        emptyTd.appendChild(document.createTextNode(' above.'));

        emptyTr.appendChild(emptyTd);
        backupLogTableBody.appendChild(emptyTr);
      } else {
        filtered.forEach((entry, idx) => {
          const tr = document.createElement('tr');
          tr.className = 'backup-row';
          tr.setAttribute('data-backup-id', entry.id);

          const numTd = document.createElement('td');
          numTd.className = 'row-num-cell';
          numTd.innerHTML = `<div class="row-num-wrapper"><span class="row-num-text">${idx + 1}</span></div>`;

          const dateTd = document.createElement('td');
          dateTd.className = 'backup-date-cell';
          const dateMainSpan = document.createElement('div');
          dateMainSpan.textContent = entry.date || '—';
          dateTd.appendChild(dateMainSpan);
          if (entry.note) {
            const noteSub = document.createElement('div');
            noteSub.className = 'backup-item-note';
            noteSub.textContent = entry.note;
            dateTd.appendChild(noteSub);
          }

          const photosTd = document.createElement('td');
          photosTd.className = 'backup-photos-cell';
          const validPhotos = (Array.isArray(entry.photos) ? entry.photos : []).filter(p => p && p.photoId && itemPhotosCache[p.photoId]);
          if (validPhotos.length > 0) {
            const listDiv = document.createElement('div');
            listDiv.className = 'backup-photos-list';
            validPhotos.forEach(p => {
              const thumbDiv = document.createElement('div');
              thumbDiv.className = 'backup-photo-thumb';
              thumbDiv.setAttribute('data-photo-id', p.photoId);
              const img = document.createElement('img');
              const safeUrl = sanitizeImageDataUrl(getSafeProp(itemPhotosCache, p.photoId));
              if (safeUrl) img.src = safeUrl;
              img.alt = p.itemName || 'Backup item photo';
              thumbDiv.appendChild(img);

              const caption = p.itemName || entry.date || '';
              thumbDiv.addEventListener('mouseenter', (e) => {
                showPhotoHoverPreview(p.photoId, caption, e.clientX, e.clientY);
              });
              thumbDiv.addEventListener('mousemove', (e) => {
                positionPhotoHoverPreview(e.clientX, e.clientY);
              });
              thumbDiv.addEventListener('mouseleave', () => {
                hidePhotoHoverPreview();
              });

              listDiv.appendChild(thumbDiv);
            });
            photosTd.appendChild(listDiv);
          } else {
            const dash = document.createElement('span');
            dash.className = 'backup-no-photo';
            dash.textContent = '—';
            photosTd.appendChild(dash);
          }

          const col3Td = document.createElement('td');
          col3Td.className = 'backup-num-cell';
          col3Td.textContent = formatExact(entry.totalCol3);

          const lossTd = document.createElement('td');
          lossTd.className = 'backup-num-cell backup-loss-cell';
          lossTd.textContent = formatExact(entry.netLoss);

          const sourceTd = document.createElement('td');
          sourceTd.style.textAlign = 'center';
          const sourceBadge = document.createElement('span');
          sourceBadge.className = entry.isManual ? 'backup-source-badge manual' : 'backup-source-badge auto';
          sourceBadge.textContent = entry.isManual ? 'Manual' : 'Saved';
          sourceTd.appendChild(sourceBadge);

          const actionTd = document.createElement('td');
          actionTd.className = 'action-cell no-capture-cell';
          actionTd.setAttribute('data-html2canvas-ignore', 'true');
          actionTd.innerHTML = `
            <div class="backup-row-actions">
              <button type="button" class="btn-icon edit-backup-btn" title="Edit Entry">
                <i data-lucide="edit-3"></i>
              </button>
              <button type="button" class="btn-icon delete-backup-btn" title="Delete Entry">
                <i data-lucide="trash-2"></i>
              </button>
              <button type="button" class="btn-icon row-transfer-btn backup-transfer-btn" title="Transfer Entry to Group / Sub-tab">
                <i data-lucide="arrow-right-left"></i>
              </button>
            </div>
          `;
          actionTd.querySelector('.backup-transfer-btn').setAttribute('data-backup-id', String(entry.id || ''));

          tr.appendChild(numTd);
          tr.appendChild(dateTd);
          tr.appendChild(photosTd);
          tr.appendChild(col3Td);
          tr.appendChild(lossTd);
          tr.appendChild(sourceTd);
          tr.appendChild(actionTd);

          actionTd.querySelector('.edit-backup-btn').addEventListener('click', () => {
            openManualBackupModal(entry);
          });

          const deleteBtn = actionTd.querySelector('.delete-backup-btn');
          deleteBtn.addEventListener('click', () => {
            if (deleteBtn.disabled) return;
            showConfirmModal(
              'Delete Backup Entry?',
              `Remove the backup record for ${entry.date} (Col 3: ${formatExact(entry.totalCol3)}, Net Loss: ${formatExact(entry.netLoss)}) from ${activeTabName}?`,
              () => {
                setButtonLoading(deleteBtn, true);
                const syncPromise = deleteBackupRecord(activeBackupTabId, entry.id);
                renderBackupsView();
                showToast('Backup entry deleted.');
                syncPromise.finally(() => {
                  setButtonLoading(deleteBtn, false);
                });
              }
            );
          });

          backupLogTableBody.appendChild(tr);
        });
      }
    }

    refreshIcons(backupsView);
  }

  function openManualBackupModal(entryToEdit = null) {
    if (!manualBackupModal) return;
    editingBackupEntryId = entryToEdit ? entryToEdit.id : null;

    if (manualBackupModalTitle) {
      const cfg = getGroupATabs().find(t => t.id === activeBackupTabId);
      const tabName = state.tabsMeta[activeBackupTabId]?.name || cfg?.defaultName || 'Group A';
      manualBackupModalTitle.textContent = entryToEdit
        ? `Edit Backup Entry — ${tabName}`
        : `Manual Backup Entry — ${tabName}`;
    }

    if (manualBackupDateInput) {
      manualBackupDateInput.value = entryToEdit
        ? entryToEdit.date
        : new Date().toISOString().split('T')[0];
    }
    if (manualBackupCol3Input) {
      manualBackupCol3Input.value = entryToEdit ? formatExact(entryToEdit.totalCol3) : '';
    }
    if (manualBackupLossInput) {
      manualBackupLossInput.value = entryToEdit ? formatExact(entryToEdit.netLoss) : '';
    }

    manualBackupModal.classList.remove('hidden');
    refreshIcons(manualBackupModal);
    if (manualBackupCol3Input && !entryToEdit) {
      setTimeout(() => manualBackupCol3Input.focus(), 50);
    }
  }

  function closeManualBackupModal() {
    if (!manualBackupModal) return;
    manualBackupModal.classList.add('hidden');
    editingBackupEntryId = null;
  }

  if (subTabSaveBackupBtn) {
    subTabSaveBackupBtn.addEventListener('click', handleSaveSubTabToBackup);
  }

  if (backupsBackBtn) {
    backupsBackBtn.addEventListener('click', () => switchView('narration'));
  }

  if (backupMonthSelect) {
    backupMonthSelect.addEventListener('change', () => {
      selectedBackupMonth = backupMonthSelect.value;
      renderBackupsView();
    });
  }

  if (backupFromDateInput) {
    backupFromDateInput.addEventListener('change', () => {
      customBackupFromDate = backupFromDateInput.value;
      renderBackupsView();
    });
  }

  if (backupToDateInput) {
    backupToDateInput.addEventListener('change', () => {
      customBackupToDate = backupToDateInput.value;
      renderBackupsView();
    });
  }

  if (openManualBackupModalBtn) {
    openManualBackupModalBtn.addEventListener('click', () => openManualBackupModal(null));
  }

  if (cancelManualBackupBtn) {
    cancelManualBackupBtn.addEventListener('click', closeManualBackupModal);
  }

  if (manualBackupModal) {
    manualBackupModal.addEventListener('click', (e) => {
      if (e.target === manualBackupModal) closeManualBackupModal();
    });
  }

  [manualBackupCol3Input, manualBackupLossInput].forEach(inp => {
    if (!inp) return;
    inp.addEventListener('input', () => {
      inp.value = inp.value.replace(/[^0-9.-]/g, '');
    });
  });

  if (manualBackupForm) {
    manualBackupForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!activeBackupTabId) return;

      const dateVal = manualBackupDateInput?.value;
      const col3Raw = manualBackupCol3Input?.value?.trim();
      const lossRaw = manualBackupLossInput?.value?.trim();

      if (!dateVal) {
        showToast('Please select a date.');
        return;
      }
      if (col3Raw === '' || isNaN(col3Raw) || lossRaw === '' || isNaN(lossRaw)) {
        showToast('Please enter valid numeric values for Column 3 Total and Net Loss.');
        return;
      }

      const saveManualBtn = document.getElementById('saveManualBackupBtn');
      if (saveManualBtn && saveManualBtn.disabled) return;

      const cfg = getGroupATabs().find(t => t.id === activeBackupTabId);
      const tabName = state.tabsMeta[activeBackupTabId]?.name || cfg?.defaultName || 'Tab';

      setButtonLoading(saveManualBtn, true, 'Saving...');

      let syncPromise;
      if (editingBackupEntryId) {
        const res = updateBackupRecord(activeBackupTabId, editingBackupEntryId, {
          date: dateVal,
          totalCol3: col3Raw,
          netLoss: lossRaw
        });
        syncPromise = res.syncPromise;
        showToast('Backup entry updated.');
      } else {
        const res = addBackupRecord(activeBackupTabId, {
          date: dateVal,
          tabName,
          totalCol3: col3Raw,
          netLoss: lossRaw,
          isManual: true
        });
        syncPromise = res.syncPromise;
        if (selectedBackupMonth !== 'ALL' && selectedBackupMonth !== 'CUSTOM' && dateVal.slice(0, 7) !== selectedBackupMonth) {
          selectedBackupMonth = dateVal.slice(0, 7);
        }
        showToast(`Manual entry added for "${tabName}" (${dateVal}).`);
      }

      closeManualBackupModal();
      renderBackupsView();

      syncPromise.finally(() => {
        setButtonLoading(saveManualBtn, false);
      });
    });
  }

  // ==========================================================================
  // STANDALONE DIFFERENCE SHEET (100% ISOLATED FROM RECONCILIATION & EXISTING DATA)
  // ==========================================================================

  const DIFF_ALLOWED_SHADES = new Set(['', 'peach', 'mint', 'periwinkle', 'rose']);
  let differenceRows = [];
  let isDifferenceLocalUpdate = false;
  let differenceSyncDebounceTimer = null;
  let lastAppliedDifferenceTimestamp = 0;

  function createEmptyDifferenceRow() {
    return {
      id: 'diff_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      date: '',
      itemName: '',
      val1: '',
      val2: '',
      shade: ''
    };
  }

  function sanitizeDifferenceRow(raw) {
    if (!raw || typeof raw !== 'object') return createEmptyDifferenceRow();
    const shadeRaw = typeof raw.shade === 'string' ? raw.shade : '';
    return {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id : ('diff_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)),
      date: typeof raw.date === 'string' ? raw.date : '',
      itemName: typeof raw.itemName === 'string' ? raw.itemName : '',
      val1: (raw.val1 !== undefined && raw.val1 !== null) ? String(raw.val1) : '',
      val2: (raw.val2 !== undefined && raw.val2 !== null) ? String(raw.val2) : '',
      shade: DIFF_ALLOWED_SHADES.has(shadeRaw) ? shadeRaw : ''
    };
  }

  function loadDifferenceSheetFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DIFFERENCE_SHEET);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          differenceRows = parsed.map(sanitizeDifferenceRow);
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to load Difference Sheet:', e);
    }
    differenceRows = [
      createEmptyDifferenceRow(),
      createEmptyDifferenceRow(),
      createEmptyDifferenceRow()
    ];
  }

  function getDifferenceSnapshot() {
    return JSON.parse(JSON.stringify(differenceRows));
  }

  function areDifferenceSnapshotsEqual(snapA, snapB) {
    if (!snapA || !snapB) return false;
    return JSON.stringify(snapA) === JSON.stringify(snapB);
  }

  function recordDifferenceUndoState() {
    if (!tabUndoStacks['difference']) {
      tabUndoStacks['difference'] = [];
    }
    const snap = getDifferenceSnapshot();
    const stack = tabUndoStacks['difference'];
    if (stack.length > 0 && areDifferenceSnapshotsEqual(stack[stack.length - 1], snap)) {
      return;
    }
    stack.push(snap);
    if (stack.length > MAX_UNDO_STACK_SIZE) {
      stack.shift();
    }
    updateUndoButtonsUI();
  }

  function undoDifferenceAction() {
    const stack = tabUndoStacks['difference'];
    if (!stack || stack.length === 0) return false;

    activeEditSnapshot = null;
    activeEditTabId = null;
    clearTimeout(editDebounceTimer);

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const previousRows = stack.pop();
    if (!Array.isArray(previousRows)) return false;

    differenceRows = previousRows.map(sanitizeDifferenceRow);
    if (differenceRows.length === 0) {
      differenceRows.push(createEmptyDifferenceRow());
    }

    renderDifferenceView();
    saveDifferenceSheetAndSync(true);
    showToast(`Undid action in Difference (${stack.length} action${stack.length === 1 ? '' : 's'} remaining)`);
    updateUndoButtonsUI();
    return true;
  }

  function calculateDifferenceTotals() {
    let totalVal1 = 0;
    let totalVal2 = 0;
    let totalVal3 = 0;
    let hasData = false;

    for (let i = 0; i < differenceRows.length; i++) {
      const r = differenceRows[i];
      if (!r) continue;
      const v1Raw = r.val1 !== undefined && r.val1 !== null ? String(r.val1).trim() : '';
      const v2Raw = r.val2 !== undefined && r.val2 !== null ? String(r.val2).trim() : '';
      const v1Valid = v1Raw !== '' && !isNaN(v1Raw);
      const v2Valid = v2Raw !== '' && !isNaN(v2Raw);

      if (v1Valid || v2Valid) {
        hasData = true;
        const n1 = v1Valid ? cleanFloat(v1Raw) : 0;
        const n2 = v2Valid ? cleanFloat(v2Raw) : 0;
        totalVal1 = cleanFloat(totalVal1 + n1);
        totalVal2 = cleanFloat(totalVal2 + n2);
        totalVal3 = cleanFloat(totalVal3 + cleanFloat(n1 - n2));
      }
    }

    return { hasData, totalVal1, totalVal2, totalVal3 };
  }

  function updateDifferenceRowValue3Cell(diffCell, val1Raw, val2Raw) {
    if (!diffCell) return;
    const v1Str = val1Raw !== undefined && val1Raw !== null ? String(val1Raw).trim() : '';
    const v2Str = val2Raw !== undefined && val2Raw !== null ? String(val2Raw).trim() : '';
    const v1Valid = v1Str !== '' && !isNaN(v1Str);
    const v2Valid = v2Str !== '' && !isNaN(v2Str);

    diffCell.classList.remove('positive', 'negative');
    if (v1Valid || v2Valid) {
      const n1 = v1Valid ? cleanFloat(v1Str) : 0;
      const n2 = v2Valid ? cleanFloat(v2Str) : 0;
      const diff = cleanFloat(n1 - n2);
      diffCell.textContent = formatExact(diff);
      if (diff > 0) diffCell.classList.add('positive');
      else if (diff < 0) diffCell.classList.add('negative');
    } else {
      diffCell.textContent = '';
    }
  }

  function updateDifferenceSummaryUI(totals) {
    const t = totals || calculateDifferenceTotals();
    if (diffMetricTotalVal1) diffMetricTotalVal1.textContent = t.hasData ? formatExact(t.totalVal1) : '—';
    if (diffMetricTotalVal2) diffMetricTotalVal2.textContent = t.hasData ? formatExact(t.totalVal2) : '—';
    if (diffMetricTotalVal3) diffMetricTotalVal3.textContent = t.hasData ? formatExact(t.totalVal3) : '—';

    if (diffFootTotalVal1) diffFootTotalVal1.textContent = t.hasData ? formatExact(t.totalVal1) : '';
    if (diffFootTotalVal2) diffFootTotalVal2.textContent = t.hasData ? formatExact(t.totalVal2) : '';
    if (diffFootTotalVal3) {
      diffFootTotalVal3.textContent = t.hasData ? formatExact(t.totalVal3) : '';
      diffFootTotalVal3.classList.remove('positive', 'negative');
      if (t.hasData) {
        if (t.totalVal3 > 0) diffFootTotalVal3.classList.add('positive');
        else if (t.totalVal3 < 0) diffFootTotalVal3.classList.add('negative');
      }
    }
  }

  function buildDifferenceSyncPayload() {
    return {
      rows: differenceRows.map(sanitizeDifferenceRow),
      lastUpdated: Date.now(),
      deviceId: syncDeviceId
    };
  }

  function pushDifferencePayloadRemote(payload) {
    if (firebaseDifferenceRef) {
      isDifferenceLocalUpdate = true;
      firebaseDifferenceRef.set(payload).catch((err) => {
        console.warn('Firebase difference sheet save warning:', err);
      }).finally(() => {
        isDifferenceLocalUpdate = false;
      });
    }

    if (supabaseRealtimeChannel) {
      try {
        supabaseRealtimeChannel.send({
          type: 'broadcast',
          event: 'difference_update',
          payload
        });
      } catch (err) {
        console.warn('Supabase difference broadcast warning:', err);
      }
    }
  }

  function saveDifferenceSheetAndSync(immediate = false) {
    const payload = buildDifferenceSyncPayload();

    try {
      localStorage.setItem(STORAGE_KEYS.DIFFERENCE_SHEET, JSON.stringify(payload.rows));
    } catch (e) {
      console.warn('LocalStorage difference sheet save warning:', e);
    }

    if (localBroadcastChannel) {
      try {
        localBroadcastChannel.postMessage({
          type: 'NAR_DIFFERENCE_SYNC',
          payload
        });
      } catch (e) {}
    }

    clearTimeout(differenceSyncDebounceTimer);
    if (immediate) {
      differenceSyncDebounceTimer = null;
      pushDifferencePayloadRemote(payload);
    } else {
      differenceSyncDebounceTimer = setTimeout(() => {
        differenceSyncDebounceTimer = null;
        pushDifferencePayloadRemote(buildDifferenceSyncPayload());
      }, 150);
    }
  }

  function applyIncomingDifferenceSheet(data) {
    if (!data || !Array.isArray(data.rows)) return;
    if (data.deviceId === syncDeviceId) return;
    if (data.lastUpdated && data.lastUpdated < lastAppliedDifferenceTimestamp) return;

    lastAppliedDifferenceTimestamp = data.lastUpdated || Date.now();
    const incomingRows = data.rows.length > 0
      ? data.rows.map(sanitizeDifferenceRow)
      : [createEmptyDifferenceRow()];

    const activeEl = document.activeElement;
    const isEditingDiff = (currentView === 'difference' && activeEl && differenceTableBody && differenceTableBody.contains(activeEl));

    if (isEditingDiff && incomingRows.length === differenceRows.length) {
      const trs = Array.from(differenceTableBody.querySelectorAll('tr'));
      const activeTr = activeEl.closest('tr');
      const activeIdx = activeTr ? trs.indexOf(activeTr) : -1;

      incomingRows.forEach((r, idx) => {
        if (idx === activeIdx) return;
        differenceRows[idx] = r;
        const tr = trs[idx];
        if (!tr) return;
        if (r.shade) tr.setAttribute('data-row-shade', r.shade);
        else tr.removeAttribute('data-row-shade');

        const dateInp = tr.querySelector('.diff-col-date');
        const itemInp = tr.querySelector('.diff-col-item');
        const val1Inp = tr.querySelector('.diff-col-val1');
        const val2Inp = tr.querySelector('.diff-col-val2');
        const val3Cell = tr.querySelector('.diff-col-val3');

        if (dateInp && activeEl !== dateInp) dateInp.value = r.date || '';
        if (itemInp && activeEl !== itemInp) itemInp.value = r.itemName || '';
        if (val1Inp && activeEl !== val1Inp) val1Inp.value = r.val1 || '';
        if (val2Inp && activeEl !== val2Inp) val2Inp.value = r.val2 || '';
        updateDifferenceRowValue3Cell(val3Cell, r.val1, r.val2);
      });

      try {
        localStorage.setItem(STORAGE_KEYS.DIFFERENCE_SHEET, JSON.stringify(differenceRows));
      } catch (e) {}
      updateDifferenceSummaryUI();
      adjustAllTextareaHeights();
      return;
    }

    differenceRows = incomingRows;
    try {
      localStorage.setItem(STORAGE_KEYS.DIFFERENCE_SHEET, JSON.stringify(differenceRows));
    } catch (e) {}

    if (currentView === 'difference') {
      renderDifferenceView();
    }
  }

  function renderDifferenceView() {
    if (!differenceTableBody) return;
    differenceTableBody.innerHTML = '';

    if (differenceRows.length === 0) {
      differenceRows.push(createEmptyDifferenceRow());
    }

    differenceRows.forEach((row, idx) => {
      const tr = document.createElement('tr');
      tr.className = 'diff-row';
      tr.setAttribute('data-row-idx', String(idx));
      if (row.shade) tr.setAttribute('data-row-shade', row.shade);

      tr.innerHTML = `
        <td data-col-idx="1">
          <input type="date" class="cell-input diff-col-date" aria-label="Date">
        </td>
        <td data-col-idx="2">
          <textarea class="cell-textarea diff-col-item" rows="1" placeholder="Item name..." aria-label="Item Name"></textarea>
        </td>
        <td data-col-idx="3">
          <input type="text" inputmode="decimal" class="cell-input diff-col-val1" placeholder="" aria-label="Value 1">
        </td>
        <td data-col-idx="4">
          <input type="text" inputmode="decimal" class="cell-input diff-col-val2" placeholder="" aria-label="Value 2">
        </td>
        <td class="computed-cell diff-col-val3" data-col-idx="5"></td>
        <td class="no-capture-cell" style="text-align: center;" data-html2canvas-ignore="true">
          <div class="row-actions-cell">
            <button type="button" class="row-palette-btn diff-palette-btn" title="Change row color" aria-label="Change row color">
              <i data-lucide="palette"></i>
            </button>
            <button type="button" class="delete-row-btn diff-delete-row-btn" title="Delete Row" aria-label="Delete Row">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </td>
      `;

      const dateInp = tr.querySelector('.diff-col-date');
      const itemInp = tr.querySelector('.diff-col-item');
      const val1Inp = tr.querySelector('.diff-col-val1');
      const val2Inp = tr.querySelector('.diff-col-val2');
      const val3Cell = tr.querySelector('.diff-col-val3');
      const deleteBtn = tr.querySelector('.diff-delete-row-btn');

      dateInp.value = row.date || '';
      itemInp.value = row.itemName || '';
      val1Inp.value = row.val1 || '';
      val2Inp.value = row.val2 || '';
      updateDifferenceRowValue3Cell(val3Cell, row.val1, row.val2);

      const syncRowFromDom = (immediate = false) => {
        if (!differenceRows[idx]) return;
        differenceRows[idx].date = dateInp.value;
        differenceRows[idx].itemName = itemInp.value;
        differenceRows[idx].val1 = val1Inp.value;
        differenceRows[idx].val2 = val2Inp.value;
        differenceRows[idx].shade = tr.getAttribute('data-row-shade') || '';
        updateDifferenceRowValue3Cell(val3Cell, val1Inp.value, val2Inp.value);
        updateDifferenceSummaryUI();
        saveDifferenceSheetAndSync(immediate);
      };

      dateInp.addEventListener('change', () => {
        handleCellEditingActivity();
        syncRowFromDom(true);
      });
      dateInp.addEventListener('blur', () => syncRowFromDom(true));

      itemInp.addEventListener('input', () => {
        itemInp.style.height = 'auto';
        itemInp.style.height = (itemInp.scrollHeight + 2) + 'px';
        handleCellEditingActivity();
        syncRowFromDom(false);
      });
      itemInp.addEventListener('blur', () => syncRowFromDom(true));

      [val1Inp, val2Inp].forEach(inp => {
        inp.addEventListener('input', () => {
          inp.value = inp.value.replace(/[^0-9.-]/g, '');
          handleCellEditingActivity();
          syncRowFromDom(false);
        });
        inp.addEventListener('blur', () => syncRowFromDom(true));
      });

      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        recordDifferenceUndoState();
        differenceRows.splice(idx, 1);
        if (differenceRows.length === 0) {
          differenceRows.push(createEmptyDifferenceRow());
        }
        renderDifferenceView();
        saveDifferenceSheetAndSync(true);
        showToast('Row deleted.');
      });

      differenceTableBody.appendChild(tr);
    });

    updateDifferenceSummaryUI();
    refreshIcons(differenceTableBody);
    adjustAllTextareaHeights();
  }

  function handleAddDifferenceRow() {
    recordDifferenceUndoState();
    differenceRows.push(createEmptyDifferenceRow());
    renderDifferenceView();
    saveDifferenceSheetAndSync(true);
    showToast('New row added.');

    setTimeout(() => {
      if (!differenceTableBody) return;
      const rows = differenceTableBody.querySelectorAll('tr');
      if (rows.length > 0) {
        const lastRow = rows[rows.length - 1];
        const itemInp = lastRow.querySelector('.diff-col-item');
        if (itemInp) {
          itemInp.focus();
          itemInp.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }, 50);
  }

  function applyDifferencePasteText(text, targetEl = null) {
    const parsedRows = parseClipboardTsvGrid(text);
    if (parsedRows.length === 0 || !differenceTableBody) return false;

    const allTrs = Array.from(differenceTableBody.querySelectorAll('tr'));
    let startRowIdx = differenceRows.length;
    let startColIdx = 0; // 0: date, 1: itemName, 2: val1, 3: val2

    if (targetEl && differenceTableBody.contains(targetEl)) {
      const tr = targetEl.closest('tr');
      const idx = tr ? allTrs.indexOf(tr) : -1;
      if (idx !== -1) startRowIdx = idx;
      if (targetEl.classList.contains('diff-col-item')) startColIdx = 1;
      else if (targetEl.classList.contains('diff-col-val1')) startColIdx = 2;
      else if (targetEl.classList.contains('diff-col-val2')) startColIdx = 3;
    }

    recordDifferenceUndoState();

    const colKeys = ['date', 'itemName', 'val1', 'val2'];
    const touchedIndices = [];

    parsedRows.forEach((parts, i) => {
      const rowIdx = startRowIdx + i;
      while (rowIdx >= differenceRows.length) {
        differenceRows.push(createEmptyDifferenceRow());
      }
      touchedIndices.push(rowIdx);

      parts.forEach((part, pIdx) => {
        const keyIdx = startColIdx + pIdx;
        if (keyIdx >= colKeys.length) return; // Skip computed Value 3 and beyond
        const key = colKeys[keyIdx];
        const targetRow = differenceRows[rowIdx];
        if (!targetRow) return;

        const val = (key === 'val1' || key === 'val2')
          ? part.replace(/,/g, '').replace(/[^0-9.-]/g, '').trim()
          : part.trim();
        switch (key) {
          case 'date': targetRow.date = val; break;
          case 'itemName': targetRow.itemName = val; break;
          case 'val1': targetRow.val1 = val; break;
          case 'val2': targetRow.val2 = val; break;
        }
      });
    });

    renderDifferenceView();
    saveDifferenceSheetAndSync(true);

    const newTrs = Array.from(differenceTableBody.querySelectorAll('tr'));
    flashVisualFeedback(touchedIndices.map(i => newTrs[i]).filter(Boolean), 'paste-flash');
    showToast(`Pasted ${parsedRows.length} row(s) into Difference sheet.`);
    return true;
  }

  if (diffBackBtn) {
    diffBackBtn.addEventListener('click', () => switchView('narration'));
  }
  if (diffAddRowBtn) {
    diffAddRowBtn.addEventListener('click', handleAddDifferenceRow);
  }
  if (diffBottomAddRowBtn) {
    diffBottomAddRowBtn.addEventListener('click', handleAddDifferenceRow);
  }

  // ==========================================================================
  // UNIVERSAL ROW TRANSFER ENGINE (Narration <-> Groups A/B/C <-> Backups)
  // ==========================================================================

  const transferModal = document.getElementById('transferModal');
  const transferModalTitle = document.getElementById('transferModalTitle');
  const transferModalSourceBadge = document.getElementById('transferModalSourceBadge');
  const transferModalDestBadge = document.getElementById('transferModalDestBadge');
  const transferDestinationsContainer = document.getElementById('transferDestinationsContainer');
  const transferBackupOptionsBox = document.getElementById('transferBackupOptionsBox');
  const transferBackupDateInput = document.getElementById('transferBackupDateInput');
  const transferBackupCombineWrap = document.getElementById('transferBackupCombineWrap');
  const transferBackupSaveStyle = document.getElementById('transferBackupSaveStyle');
  const transferBackupPreviewText = document.getElementById('transferBackupPreviewText');
  const cancelTransferModalBtn = document.getElementById('cancelTransferModalBtn');
  const confirmTransferModalBtn = document.getElementById('confirmTransferModalBtn');
  const confirmTransferBtnLabel = document.getElementById('confirmTransferBtnLabel');

  let activeTransferCtx = null; // { sourceView, sourceLabel, sourceBackupTabId, canMove, items, selectedDest, mode, userToggledMode }

  function isSubTabRowBlank(r) {
    if (!r) return true;
    const c1 = (r.col1 || '').trim();
    const c2 = r.col2 !== undefined && r.col2 !== null ? String(r.col2).trim() : '';
    const c3 = r.col3 !== undefined && r.col3 !== null ? String(r.col3).trim() : '';
    const c4 = r.col4 !== undefined && r.col4 !== null ? String(r.col4).trim() : '';
    return !c1 && !c2 && !c3 && !c4 && !r.photoId;
  }

  function insertRowsIntoSubTab(destTabId, rowsToInsert) {
    if (!getSafeProp(state.tabsData, destTabId) || !Array.isArray(getSafeProp(state.tabsData, destTabId))) {
      setSafeProp(state.tabsData, destTabId, []);
    }
    const existing = getSafeProp(state.tabsData, destTabId);
    if (existing.every(isSubTabRowBlank)) {
      setSafeProp(state.tabsData, destTabId, rowsToInsert);
      return;
    }
    // Trim trailing completely blank placeholder rows before appending
    while (existing.length > 0 && isSubTabRowBlank(existing[existing.length - 1])) {
      existing.pop();
    }
    rowsToInsert.forEach(r => existing.push(r));
  }

  function extractTransferContext(targetTrs) {
    if (!Array.isArray(targetTrs) || targetTrs.length === 0) return null;

    const items = [];
    let sourceLabel = 'Reconciliation Ledger';
    let canMove = true;
    let defaultDate = new Date().toISOString().split('T')[0];

    if (currentView === 'narration') {
      sourceLabel = 'Reconciliation Ledger';
      defaultDate = (docDateInput && docDateInput.value) || defaultDate;
      let hasMovableManual = false;

      targetTrs.forEach(tr => {
        if (tr.classList.contains('manual-row')) {
          hasMovableManual = true;
          const narr = (tr.querySelector('.col-narration')?.value || '').trim();
          const v1 = tr.querySelector('.col-1')?.value ?? '';
          const v2 = tr.querySelector('.col-2')?.value ?? '';
          const v3 = tr.querySelector('.col-3')?.value ?? '';
          const hasNum = (v1 !== '' || v2 !== '' || v3 !== '');
          const netVal = hasNum ? cleanFloat(cleanFloat(v3) - cleanFloat(v1) - cleanFloat(v2)) : 0;
          items.push({
            sourceGroup: 'NARR_MANUAL',
            label: narr,
            shade: tr.getAttribute('data-row-shade') || '',
            photoId: '',
            photos: [],
            hasNum,
            backupCol3: cleanFloat(v3),
            netVal,
            raw: { v1, v2, v3 },
            trRef: tr
          });
        } else if (tr.hasAttribute('data-reserved-row')) {
          const tId = tr.getAttribute('data-tab-id');
          const tCfg = tabsConfig.find(t => t.id === tId);
          if (!tCfg) return;
          const tName = state.tabsMeta[tId]?.name || tCfg.defaultName;
          const subRes = calculateSubTab(tId);
          const tabRows = state.tabsData[tId] || [];
          const tabPhotos = tabRows
            .filter(r => r && r.photoId && itemPhotosCache[r.photoId])
            .map(r => ({ photoId: r.photoId, itemName: (r.col1 || '').trim() || tName }));
          const bCol3 = tCfg.group === 'A'
            ? cleanFloat(subRes.totalCol3)
            : (tCfg.group === 'C' ? cleanFloat(subRes.totalCol3) : cleanFloat(subRes.totalCol2));
          const netVal = subRes.hasData ? cleanFloat(subRes.narrationOutput) : 0;

          items.push({
            sourceGroup: 'NARR_RESERVED',
            reservedTabId: tId,
            label: tName,
            shade: tr.getAttribute('data-row-shade') || '',
            photoId: tabPhotos[0]?.photoId || '',
            photos: tabPhotos,
            hasNum: Boolean(subRes.hasData),
            backupCol3: bCol3,
            netVal,
            raw: {}
          });
        }
      });

      canMove = hasMovableManual;

    } else if (currentView === 'backups') {
      const bkpCfg = getGroupATabs().find(t => t.id === activeBackupTabId);
      const bkpTabName = state.tabsMeta[activeBackupTabId]?.name || bkpCfg?.defaultName || 'Group A';
      sourceLabel = `Monthly Backups · ${bkpTabName}`;
      const list = getBackupListForTab(activeBackupTabId);

      targetTrs.forEach(tr => {
        const bId = tr.getAttribute('data-backup-id');
        const entry = list.find(e => e.id === bId);
        if (!entry) return;
        const validPhotos = (Array.isArray(entry.photos) ? entry.photos : [])
          .filter(p => p && p.photoId && itemPhotosCache[p.photoId]);
        const fallbackLabel = validPhotos[0]?.itemName
          || (entry.date ? `${entry.tabName || bkpTabName} (${entry.date})` : (entry.tabName || bkpTabName));

        items.push({
          sourceGroup: 'BACKUP',
          backupId: entry.id,
          label: (entry.note || '').trim() || fallbackLabel,
          date: entry.date || defaultDate,
          shade: '',
          photoId: validPhotos[0]?.photoId || '',
          photos: validPhotos,
          hasNum: true,
          backupCol3: cleanFloat(entry.totalCol3),
          netVal: cleanFloat(entry.netLoss),
          raw: {}
        });
      });

      if (items[0]?.date) defaultDate = items[0].date;
      canMove = true;

    } else if (currentView.startsWith('tab')) {
      const cfg = tabsConfig.find(t => t.id === currentView);
      if (!cfg) return null;
      const tName = state.tabsMeta[currentView]?.name || cfg.defaultName;
      sourceLabel = `${tName} (Group ${cfg.group})`;
      defaultDate = (subTabDateInput && subTabDateInput.value) || state.tabsMeta[currentView]?.date || defaultDate;
      const tabRows = state.tabsData[currentView] || [];

      targetTrs.forEach(tr => {
        const rIdx = parseInt(tr.getAttribute('data-row-idx'), 10);
        if (isNaN(rIdx) || !tabRows[rIdx]) return;
        const r = tabRows[rIdx];
        const c1Str = (r.col1 || '').trim();
        const c2Str = r.col2 !== undefined && r.col2 !== null ? String(r.col2) : '';
        const c3Str = r.col3 !== undefined && r.col3 !== null ? String(r.col3) : '';
        const c4Str = r.col4 !== undefined && r.col4 !== null ? String(r.col4) : '';

        const c2 = cleanFloat(c2Str);
        const c3 = cleanFloat(c3Str);
        const c4 = cleanFloat(c4Str);

        let hasNum = false;
        let bCol3 = 0;
        let netVal = 0;

        if (cfg.group === 'A') {
          hasNum = (c2Str !== '' || c3Str !== '' || c4Str !== '');
          bCol3 = c3;
          netVal = hasNum ? cleanFloat((c2 + c3) - c4) : 0;
        } else if (cfg.group === 'B') {
          hasNum = (c2Str !== '' || c3Str !== '' || c4Str !== '');
          bCol3 = c3Str !== '' ? c3 : c2;
          netVal = c2;
        } else if (cfg.group === 'C') {
          hasNum = (c2Str !== '' || c3Str !== '');
          bCol3 = c3;
          netVal = hasNum ? cleanFloat(c2 - c3) : 0;
        }

        const pId = (r.photoId && itemPhotosCache[r.photoId]) ? r.photoId : '';

        items.push({
          sourceGroup: cfg.group,
          sourceRowIdx: rIdx,
          label: c1Str,
          shade: r.shade || '',
          photoId: pId,
          photos: pId ? [{ photoId: pId, itemName: c1Str || tName }] : [],
          hasNum,
          backupCol3: bCol3,
          netVal,
          raw: { col1: r.col1 || '', col2: c2Str, col3: c3Str, col4: c4Str }
        });
      });

      canMove = true;
    }

    if (items.length === 0) return null;

    return {
      sourceView: currentView,
      sourceBackupTabId: currentView === 'backups' ? activeBackupTabId : null,
      sourceLabel,
      defaultDate,
      canMove,
      items,
      selectedDest: null, // { type: 'backup' | 'subtab' | 'narration', id: string, group?: string, name: string }
      mode: (canMove && currentView !== 'backups') ? 'move' : 'copy',
      userToggledMode: false
    };
  }

  function convertItemForSubTab(item, destGroup) {
    const shade = item.shade || '';

    // Same-group 1:1 preservation
    if (item.sourceGroup === destGroup) {
      const cloned = {
        col1: item.raw.col1 || '',
        col2: item.raw.col2 || '',
        col3: item.raw.col3 || '',
        col4: item.raw.col4 || '',
        shade
      };
      if (destGroup === 'A' && item.photoId && itemPhotosCache[item.photoId]) {
        cloned.photoId = item.photoId;
      }
      return cloned;
    }

    if (destGroup === 'A') {
      let row;
      if (item.sourceGroup === 'B') {
        row = {
          col1: item.raw.col1 || '',
          col2: item.raw.col2 || '',
          col3: item.raw.col3 || '',
          col4: item.raw.col4 || '',
          shade
        };
      } else if (item.sourceGroup === 'C') {
        row = {
          col1: item.raw.col1 || '',
          col2: item.raw.col2 || '',
          col3: '',
          col4: item.raw.col3 || '',
          shade
        };
      } else if (item.sourceGroup === 'NARR_MANUAL') {
        const ded = (item.raw.v1 !== '' || item.raw.v2 !== '')
          ? formatExact(cleanFloat(item.raw.v1) + cleanFloat(item.raw.v2))
          : '';
        row = {
          col1: item.label || '',
          col2: item.raw.v3 || '',
          col3: '',
          col4: ded,
          shade
        };
      } else {
        // BACKUP or NARR_RESERVED: preserve both Col 3 and Net Loss ((0 + col3) - col4 = netVal)
        const c3Str = item.backupCol3 !== 0 ? formatExact(item.backupCol3) : '';
        const c4Num = cleanFloat(item.backupCol3 - item.netVal);
        const c4Str = (item.hasNum && (item.backupCol3 !== 0 || item.netVal !== 0)) ? formatExact(c4Num) : '';
        row = {
          col1: item.label || '',
          col2: '',
          col3: c3Str,
          col4: c4Str,
          shade
        };
      }
      if (item.photoId && itemPhotosCache[item.photoId]) {
        row.photoId = item.photoId;
      }
      return row;
    }

    if (destGroup === 'B') {
      if (item.sourceGroup === 'A') {
        if (!item.raw.col3 && !item.raw.col4) {
          return { col1: item.raw.col1 || '', col2: item.raw.col2 || '', col3: '', col4: '', shade };
        }
        return {
          col1: item.raw.col1 || '',
          col2: item.hasNum ? formatExact(item.netVal) : '',
          col3: item.raw.col3 || '',
          col4: item.raw.col4 || '',
          shade
        };
      }
      if (item.sourceGroup === 'C') {
        return {
          col1: item.raw.col1 || '',
          col2: item.hasNum ? formatExact(item.netVal) : '',
          col3: item.raw.col2 || '',
          col4: item.raw.col3 || '',
          shade
        };
      }
      if (item.sourceGroup === 'NARR_MANUAL') {
        return {
          col1: item.label || '',
          col2: item.hasNum ? formatExact(item.netVal) : '',
          col3: item.raw.v1 || '',
          col4: item.raw.v2 || '',
          shade
        };
      }
      return {
        col1: item.label || '',
        col2: item.hasNum ? formatExact(item.netVal) : '',
        col3: item.backupCol3 !== 0 ? formatExact(item.backupCol3) : '',
        col4: '',
        shade
      };
    }

    // destGroup === 'C'
    if (item.sourceGroup === 'A') {
      const recdStr = (item.raw.col2 !== '' || item.raw.col3 !== '')
        ? formatExact(cleanFloat(item.raw.col2) + cleanFloat(item.raw.col3))
        : '';
      return {
        col1: item.raw.col1 || '',
        col2: recdStr,
        col3: item.raw.col4 || '',
        col4: '',
        shade
      };
    }
    if (item.sourceGroup === 'B') {
      return {
        col1: item.raw.col1 || '',
        col2: item.raw.col2 || '',
        col3: item.raw.col3 || '',
        col4: '',
        shade
      };
    }
    if (item.sourceGroup === 'NARR_MANUAL') {
      const ded = (item.raw.v1 !== '' || item.raw.v2 !== '')
        ? formatExact(cleanFloat(item.raw.v1) + cleanFloat(item.raw.v2))
        : '';
      return {
        col1: item.label || '',
        col2: item.raw.v3 || '',
        col3: ded,
        col4: '',
        shade
      };
    }
    // BACKUP or NARR_RESERVED
    const hasC3 = item.backupCol3 !== 0;
    return {
      col1: item.label || '',
      col2: hasC3 ? formatExact(item.backupCol3) : (item.hasNum ? formatExact(item.netVal) : ''),
      col3: hasC3 ? formatExact(cleanFloat(item.backupCol3 - item.netVal)) : '',
      col4: '',
      shade
    };
  }

  function convertItemForNarrationManual(item) {
    const shade = item.shade || '';
    if (item.sourceGroup === 'NARR_MANUAL') {
      return {
        narration: item.label || '',
        c1: item.raw.v1 || '',
        c2: item.raw.v2 || '',
        c3: item.raw.v3 || '',
        shade
      };
    }
    if (item.sourceGroup === 'A') {
      const recdStr = (item.raw.col2 !== '' || item.raw.col3 !== '')
        ? formatExact(cleanFloat(item.raw.col2) + cleanFloat(item.raw.col3))
        : '';
      return {
        narration: item.label || '',
        c1: item.raw.col4 || '',
        c2: '',
        c3: recdStr,
        shade
      };
    }
    if (item.sourceGroup === 'B') {
      return {
        narration: item.label || '',
        c1: '',
        c2: '',
        c3: item.raw.col2 || '',
        shade
      };
    }
    if (item.sourceGroup === 'C') {
      return {
        narration: item.label || '',
        c1: item.raw.col3 || '',
        c2: '',
        c3: item.raw.col2 || '',
        shade
      };
    }
    // BACKUP or NARR_RESERVED
    const hasC3 = item.backupCol3 !== 0;
    return {
      narration: item.label || '',
      c1: hasC3 ? formatExact(cleanFloat(item.backupCol3 - item.netVal)) : '',
      c2: '',
      c3: hasC3 ? formatExact(item.backupCol3) : (item.hasNum ? formatExact(item.netVal) : ''),
      shade
    };
  }

  function updateTransferConfirmUI() {
    if (!activeTransferCtx) return;
    const dest = activeTransferCtx.selectedDest;
    const isMove = activeTransferCtx.mode === 'move' && activeTransferCtx.canMove;

    if (transferModalDestBadge) {
      if (dest) {
        const destText = dest.type === 'backup'
          ? `Monthly Backups (${dest.name})`
          : (dest.group ? `${dest.name} (Group ${dest.group})` : dest.name);
        transferModalDestBadge.textContent = destText;
        transferModalDestBadge.classList.remove('is-pending');
        transferModalDestBadge.classList.add('is-ready');
      } else {
        transferModalDestBadge.textContent = 'Choose below';
        transferModalDestBadge.classList.add('is-pending');
        transferModalDestBadge.classList.remove('is-ready');
      }
    }

    if (confirmTransferBtnLabel) {
      if (!dest) {
        confirmTransferBtnLabel.textContent = 'Select a destination';
      } else if (dest.type === 'backup') {
        confirmTransferBtnLabel.textContent = `Save to ${dest.name} Backup`;
      } else {
        confirmTransferBtnLabel.textContent = `Transfer to ${dest.name}`;
      }
    }
  }

  function updateTransferModeUI() {
    if (!activeTransferCtx) return;
    if (!activeTransferCtx.canMove) {
      activeTransferCtx.mode = 'copy';
    }
    updateTransferConfirmUI();
  }

  function updateTransferBackupPreview() {
    if (!activeTransferCtx || !transferBackupOptionsBox) return;
    const dest = activeTransferCtx.selectedDest;
    if (!dest || dest.type !== 'backup') {
      transferBackupOptionsBox.classList.add('hidden');
      return;
    }

    transferBackupOptionsBox.classList.remove('hidden');
    const count = activeTransferCtx.items.length;
    if (transferBackupCombineWrap) {
      transferBackupCombineWrap.classList.toggle('hidden', count <= 1);
    }

    let sumCol3 = 0;
    let sumLoss = 0;
    let photoCount = 0;
    activeTransferCtx.items.forEach(it => {
      sumCol3 = cleanFloat(sumCol3 + cleanFloat(it.backupCol3));
      sumLoss = cleanFloat(sumLoss + cleanFloat(it.netVal));
      photoCount += (it.photos ? it.photos.length : 0);
    });

    const style = (count > 1 && transferBackupSaveStyle) ? transferBackupSaveStyle.value : 'combined';
    if (transferBackupPreviewText) {
      const modeDesc = (count > 1 && style === 'separate')
        ? `${count} individual backup records`
        : `1 backup record`;
      const photoDesc = photoCount > 0 ? ` · ${photoCount} photo(s)` : '';
      transferBackupPreviewText.textContent =
        `Saving ${modeDesc} to ${dest.name} — Col 3 Total: ${formatExact(sumCol3)} · Net Loss: ${formatExact(sumLoss)}${photoDesc}`;
    }
  }

  function selectTransferDestination(dest, pillEl) {
    if (!activeTransferCtx) return;
    activeTransferCtx.selectedDest = dest;

    if (transferDestinationsContainer) {
      transferDestinationsContainer.querySelectorAll('.transfer-dest-btn').forEach(b => {
        b.classList.toggle('selected', b === pillEl);
      });
    }

    // Smart mode defaults unless user manually clicked Move/Copy
    if (!activeTransferCtx.userToggledMode) {
      if (dest.type === 'backup' || activeTransferCtx.sourceView === 'backups' || !activeTransferCtx.canMove) {
        activeTransferCtx.mode = 'copy';
      } else {
        activeTransferCtx.mode = 'move';
      }
      updateTransferModeUI();
    }

    updateTransferBackupPreview();
    updateTransferConfirmUI();

    if (confirmTransferModalBtn) {
      confirmTransferModalBtn.disabled = false;
    }
  }

  function buildTransferDestinationsUI() {
    if (!transferDestinationsContainer || !activeTransferCtx) return;
    transferDestinationsContainer.innerHTML = '';

    const groupATabs = tabsConfig.filter(t => t.group === 'A');
    const groupBTabs = tabsConfig.filter(t => t.group === 'B');
    const groupCTabs = tabsConfig.filter(t => t.group === 'C');

    const appendGroupBlock = (title, badgeClass, options, extraBlockClass = '', extraBtnClass = '') => {
      if (!options || options.length === 0) return;
      const block = document.createElement('div');
      block.className = `transfer-dest-group ${extraBlockClass}`.trim();

      const heading = document.createElement('div');
      heading.className = 'transfer-dest-group-title';
      heading.innerHTML = `<span class="transfer-group-dot ${badgeClass}"></span><span>${escapeHtml(title)}</span>`;
      block.appendChild(heading);

      const pillsWrap = document.createElement('div');
      pillsWrap.className = 'transfer-dest-pills';

      options.forEach(opt => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `transfer-dest-btn ${extraBtnClass}`.trim();
        btn.textContent = opt.label;
        btn.addEventListener('click', () => selectTransferDestination(opt, btn));
        pillsWrap.appendChild(btn);
      });

      block.appendChild(pillsWrap);
      transferDestinationsContainer.appendChild(block);
    };

    const backupOptions = groupATabs
      .filter(t => !(activeTransferCtx.sourceView === 'backups' && t.id === activeTransferCtx.sourceBackupTabId))
      .map(t => {
        const name = state.tabsMeta[t.id]?.name || t.defaultName;
        return { type: 'backup', id: t.id, name, label: name };
      });

    const grpAOptions = groupATabs
      .filter(t => t.id !== activeTransferCtx.sourceView)
      .map(t => {
        const name = state.tabsMeta[t.id]?.name || t.defaultName;
        return { type: 'subtab', group: 'A', id: t.id, name, label: name };
      });

    const grpBOptions = groupBTabs
      .filter(t => t.id !== activeTransferCtx.sourceView)
      .map(t => {
        const name = state.tabsMeta[t.id]?.name || t.defaultName;
        return { type: 'subtab', group: 'B', id: t.id, name, label: name };
      });

    const grpCOptions = groupCTabs
      .filter(t => t.id !== activeTransferCtx.sourceView)
      .map(t => {
        const name = state.tabsMeta[t.id]?.name || t.defaultName;
        return { type: 'subtab', group: 'C', id: t.id, name, label: name };
      });

    const narrationOptions = (activeTransferCtx.sourceView !== 'narration')
      ? [{ type: 'narration', id: 'narration', name: 'Reconciliation Ledger', label: 'Main · Reconciliation Ledger' }]
      : [];

    if (activeTransferCtx.sourceView !== 'backups') {
      appendGroupBlock('Save to Monthly Backups?', 'dot-bkp', backupOptions, 'is-backup-group', 'is-backup-btn');
    }
    appendGroupBlock('Group A', 'dot-a', grpAOptions);
    appendGroupBlock('Group B', 'dot-b', grpBOptions);
    appendGroupBlock('Group C', 'dot-c', grpCOptions);
    appendGroupBlock('Main / Reconciliation', 'dot-main', narrationOptions, 'is-main-group');
    if (activeTransferCtx.sourceView === 'backups') {
      appendGroupBlock('Other Monthly Backups', 'dot-bkp', backupOptions, 'is-backup-group', 'is-backup-btn');
    }
  }

  function openTransferModal(targetTrs) {
    if (!transferModal) return;
    const ctx = extractTransferContext(targetTrs);
    if (!ctx) {
      showToast('Select at least one valid row to transfer.');
      return;
    }

    activeTransferCtx = ctx;
    const count = ctx.items.length;

    if (transferModalTitle) {
      transferModalTitle.textContent = count === 1 ? 'Transfer 1 Row' : `Transfer ${count} Selected Rows`;
    }
    if (transferModalSourceBadge) {
      transferModalSourceBadge.textContent = ctx.sourceLabel;
    }
    if (transferBackupDateInput) {
      transferBackupDateInput.value = ctx.defaultDate;
    }
    if (transferBackupSaveStyle) {
      transferBackupSaveStyle.value = 'combined';
    }
    if (confirmTransferModalBtn) {
      confirmTransferModalBtn.disabled = true;
    }

    updateTransferModeUI();
    buildTransferDestinationsUI();
    updateTransferBackupPreview();
    updateTransferConfirmUI();

    transferModal.classList.remove('hidden');
    refreshIcons(transferModal);
  }

  function closeTransferModal() {
    if (!transferModal) return;
    transferModal.classList.add('hidden');
    activeTransferCtx = null;
  }

  function executeTransfer() {
    if (!activeTransferCtx || !activeTransferCtx.selectedDest) return;

    const ctx = activeTransferCtx;
    const dest = ctx.selectedDest;
    const isMove = ctx.mode === 'move' && ctx.canMove;
    const items = ctx.items;

    // 1. Record Undo State on Source & Destination before mutating
    if (ctx.sourceView === 'narration' && isMove) {
      recordNarrationUndoState();
    } else if (ctx.sourceView.startsWith('tab') && isMove) {
      recordTabUndoState(ctx.sourceView);
    }

    if (dest.type === 'narration') {
      recordNarrationUndoState();
    } else if (dest.type === 'subtab') {
      recordTabUndoState(dest.id);
    }

    // 2. Write to Destination
    if (dest.type === 'subtab') {
      const convertedRows = items.map(it => convertItemForSubTab(it, dest.group));
      insertRowsIntoSubTab(dest.id, convertedRows);
      invalidateSubTab(dest.id);
    } else if (dest.type === 'narration') {
      items.forEach(it => {
        const manualData = convertItemForNarrationManual(it);
        createManualRowElement(manualData);
      });
      updateRowIndices();
    } else if (dest.type === 'backup') {
      const bkpDate = (transferBackupDateInput && transferBackupDateInput.value) || ctx.defaultDate;
      const style = (items.length > 1 && transferBackupSaveStyle) ? transferBackupSaveStyle.value : 'combined';

      if (items.length === 1 || style === 'combined') {
        let sumCol3 = 0;
        let sumLoss = 0;
        const allPhotos = [];
        const labels = [];

        items.forEach(it => {
          sumCol3 = cleanFloat(sumCol3 + cleanFloat(it.backupCol3));
          sumLoss = cleanFloat(sumLoss + cleanFloat(it.netVal));
          if (it.label) labels.push(it.label);
          if (Array.isArray(it.photos)) {
            it.photos.forEach(p => {
              if (p && p.photoId && itemPhotosCache[p.photoId]) {
                allPhotos.push({ photoId: p.photoId, itemName: p.itemName || it.label || '' });
              }
            });
          }
        });

        addBackupRecord(dest.id, {
          date: bkpDate,
          tabName: dest.name,
          note: labels.join(', ').slice(0, 120),
          totalCol3: sumCol3,
          netLoss: sumLoss,
          isManual: false,
          photos: allPhotos
        });
      } else {
        items.forEach(it => {
          addBackupRecord(dest.id, {
            date: bkpDate,
            tabName: dest.name,
            note: (it.label || '').slice(0, 120),
            totalCol3: cleanFloat(it.backupCol3),
            netLoss: cleanFloat(it.netVal),
            isManual: false,
            photos: Array.isArray(it.photos) ? it.photos : []
          });
        });
      }

      activeBackupTabId = dest.id;
      if (selectedBackupMonth !== 'ALL' && selectedBackupMonth !== 'CUSTOM' && bkpDate.slice(0, 7) !== selectedBackupMonth) {
        selectedBackupMonth = bkpDate.slice(0, 7);
      }
    }

    // 3. Remove from Source if Mode === 'move'
    if (isMove) {
      if (ctx.sourceView.startsWith('tab')) {
        const srcRows = state.tabsData[ctx.sourceView];
        if (Array.isArray(srcRows)) {
          const indicesDesc = items
            .map(it => it.sourceRowIdx)
            .filter(idx => typeof idx === 'number' && !isNaN(idx))
            .sort((a, b) => b - a);

          const potentiallyFreedPhotos = [];
          indicesDesc.forEach(idx => {
            if (srcRows[idx]) {
              if (srcRows[idx].photoId) potentiallyFreedPhotos.push(srcRows[idx].photoId);
              srcRows.splice(idx, 1);
            }
          });

          if (srcRows.length === 0) {
            srcRows.push({ col1: '', col2: '', col3: '', col4: '', shade: '' });
          }

          potentiallyFreedPhotos.forEach(pid => deleteItemPhotoIfUnused(pid));
          invalidateSubTab(ctx.sourceView);
        }
      } else if (ctx.sourceView === 'narration') {
        items.forEach(it => {
          if (it.sourceGroup === 'NARR_MANUAL' && it.trRef && it.trRef.parentNode) {
            it.trRef.remove();
          }
        });
        updateRowIndices();
      } else if (ctx.sourceView === 'backups' && ctx.sourceBackupTabId) {
        const idsToRemove = new Set(items.map(it => it.backupId).filter(Boolean));
        const list = getBackupListForTab(ctx.sourceBackupTabId);
        const removedPhotos = [];
        list.forEach(entry => {
          if (idsToRemove.has(entry.id) && Array.isArray(entry.photos)) {
            entry.photos.forEach(p => { if (p?.photoId) removedPhotos.push(p.photoId); });
          }
        });
        groupABackupsMap.set(ctx.sourceBackupTabId, list.filter(e => !idsToRemove.has(e.id)));
        removedPhotos.forEach(pid => deleteItemPhotoIfUnused(pid));
        saveGroupABackupsAndSync();
      }
    }

    // 4. Refresh Views, Clear Selection & Sync
    clearRowSelection();

    if (currentView.startsWith('tab')) {
      renderActiveSubTabView();
    } else if (currentView === 'backups') {
      renderBackupsView();
    } else {
      adjustAllTextareaHeights();
    }

    calculateReconciliation(true);
    flushPendingSync();

    const verb = isMove ? 'Moved' : 'Copied';
    const destDisplay = dest.type === 'backup' ? `Monthly Backups (${dest.name})` : dest.name;
    closeTransferModal();
    showToast(`${verb} ${items.length} row(s) to ${destDisplay}.`);
  }

  if (transferBackupSaveStyle) {
    transferBackupSaveStyle.addEventListener('change', updateTransferBackupPreview);
  }

  if (cancelTransferModalBtn) {
    cancelTransferModalBtn.addEventListener('click', closeTransferModal);
  }

  if (confirmTransferModalBtn) {
    confirmTransferModalBtn.addEventListener('click', executeTransfer);
  }

  if (transferModal) {
    transferModal.addEventListener('click', (e) => {
      if (e.target === transferModal) closeTransferModal();
    });
  }

  const stickyCopySelectedBtn = document.getElementById('stickyCopySelectedBtn');
  if (stickyCopySelectedBtn) {
    stickyCopySelectedBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const selected = getSelectedRows();
      if (selected.length === 0) {
        showToast('Click or drag row numbers (#) to select rows first.');
        return;
      }
      const tableId = selected[0].closest('.ledger-table')?.id || '';
      const cleanRows = selected
        .map(tr => extractRowCellsForExcel(tr, tableId))
        .filter(r => r && r.length > 0);
      if (cleanRows.length > 0) {
        const ok = await copyGridToClipboardAsync(cleanRows, `Copied ${cleanRows.length} selected row(s) for Excel!`);
        if (ok) flashVisualFeedback(selected, 'copy-flash');
      }
    });
  }

  if (subTabCopyBtn) {
    subTabCopyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!subTabTableBody) return;

      // 1. If a cell range is selected in subTabTable, copy that range
      if (activeRangeSelection && activeRangeSelection.tableId === 'subTabTable' && activeRangeSelection.cells.length > 0) {
        const allRows = activeRangeSelection.allRows || getTableDataRows(subTabTable);
        const isSubTabGroupA = (getActiveSubTabGroup() === 'A');
        const extractedRows = [];

        for (let r = activeRangeSelection.minRow; r <= activeRangeSelection.maxRow; r++) {
          const tr = allRows[r];
          if (!tr) continue;
          if (tr.classList.contains('summary-tr')) {
            const fullSummary = extractRowCellsForExcel(tr, 'subTabTable');
            const summaryRow = [];
            for (let c = activeRangeSelection.minCol; c <= activeRangeSelection.maxCol; c++) {
              summaryRow.push(isSubTabGroupA ? (c === 1 ? (fullSummary[0] || '') : (fullSummary[c] || '')) : (fullSummary[c - 1] || ''));
              if (c === 1 && isSubTabGroupA && activeRangeSelection.maxCol >= 2) summaryRow.push('');
            }
            extractedRows.push(summaryRow);
          } else {
            const rowData = [];
            for (let c = activeRangeSelection.minCol; c <= activeRangeSelection.maxCol; c++) {
              const td = tr.querySelector(`td[data-col-idx="${c}"]`);
              const input = td ? td.querySelector('input, textarea') : null;
              rowData.push(td ? (input ? input.value : td.innerText.replace(/\s+/g, ' ').trim()) : '');
              if (c === 1 && isSubTabGroupA && activeRangeSelection.maxCol >= 2) rowData.push('');
            }
            extractedRows.push(rowData);
          }
        }

        if (extractedRows.length > 0) {
          const ok = await copyGridToClipboardAsync(extractedRows, `Copied ${extractedRows.length} row(s) [${extractedRows[0].length} col(s)] for Excel!`);
          if (ok) flashVisualFeedback(activeRangeSelection.cells, 'copy-flash');
          return;
        }
      }

      // 2. If rows are selected via # column, copy those rows
      const selectedTrs = Array.from(subTabTableBody.querySelectorAll('tr.row-selected'));
      if (selectedTrs.length > 0) {
        const cleanRows = selectedTrs.map(tr => extractRowCellsForExcel(tr, 'subTabTable')).filter(r => r && r.length > 0);
        if (cleanRows.length > 0) {
          const ok = await copyGridToClipboardAsync(cleanRows, `Copied ${cleanRows.length} selected row(s) for Excel!`);
          if (ok) flashVisualFeedback(selectedTrs, 'copy-flash');
          return;
        }
      }

      // 3. Otherwise, copy all data rows in the active sub-tab
      const allDataTrs = Array.from(subTabTableBody.querySelectorAll('tr'));
      const cleanRows = allDataTrs.map(tr => extractRowCellsForExcel(tr, 'subTabTable')).filter(r => r && r.length > 0);
      const hasAnyValue = cleanRows.some(r => r.some(cell => String(cell).trim() !== ''));
      if (!hasAnyValue) {
        showToast('No data rows to copy.');
        return;
      }
      const ok = await copyGridToClipboardAsync(cleanRows, `Copied all ${cleanRows.length} row(s) for Excel!`);
      if (ok) flashVisualFeedback(allDataTrs, 'copy-flash');
    });
  }

  if (subTabPasteBtn) {
    subTabPasteBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!currentView.startsWith('tab')) return;
      try {
        if (!navigator.clipboard || !navigator.clipboard.readText) {
          showToast('Click a cell and press Ctrl+V to paste from Excel.');
          return;
        }
        const text = await navigator.clipboard.readText();
        if (!text || !text.trim()) {
          showToast('Clipboard is empty.');
          return;
        }
        applySubTabPasteText(text, null);
      } catch (err) {
        showToast('Clipboard permission needed — click a cell and press Ctrl+V.');
      }
    });
  }

  const stickyTransferSelectedBtn = document.getElementById('stickyTransferSelectedBtn');
  if (stickyTransferSelectedBtn) {
    stickyTransferSelectedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const selected = getSelectedRows();
      if (selected.length === 0) {
        showToast('Click or drag row numbers (#) to select rows first.');
        return;
      }
      openTransferModal(selected);
    });
  }

  document.addEventListener('click', (e) => {
    const transferBtn = e.target.closest('.row-transfer-btn');
    if (!transferBtn) return;
    e.stopPropagation();
    const tr = transferBtn.closest('tr');
    if (!tr) return;
    const selected = getSelectedRows();
    const targetTrs = (selected.length > 0 && selected.includes(tr)) ? selected : [tr];
    openTransferModal(targetTrs);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (transferModal && !transferModal.classList.contains('hidden')) {
      closeTransferModal();
    }
    if (photoSourceModal && !photoSourceModal.classList.contains('hidden')) {
      closePhotoSourceModal(true);
    }
    if (cameraCaptureModal && !cameraCaptureModal.classList.contains('hidden')) {
      closeCameraCaptureModal(true);
    }
    if (photoCropModal && !photoCropModal.classList.contains('hidden')) {
      closePhotoCropModal();
    }
  });

  // Start Application
  init();

});
