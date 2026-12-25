"use strict";
/* 254 Face Detection Lab - skin-tone region heuristic. Not ML, not recognition. */

/* Pure logic: classic RGB + YCbCr skin-color rules. sensitivity 0..1, higher is looser. */
function isSkinTone(r, g, b, sensitivity) {
  var s = sensitivity === undefined ? 0.5 : Math.max(0, Math.min(1, sensitivity));
  var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  var rgbRule = r > (112 - 55 * s) && g > (52 - 32 * s) && b > (26 - 16 * s) &&
    (mx - mn) > (22 - 14 * s) && Math.abs(r - g) > (16 - 10 * s) &&
    r > g && r > b;
  var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  var y = 0.299 * r + 0.587 * g + 0.114 * b;
  var ycbcrRule = y > (46 - 26 * s) &&
    cb > (86 - 22 * s) && cb < (118 + 16 * s) &&
    cr > (141 - 16 * s) && cr < (164 + 16 * s) && r > b;
  return rgbRule || ycbcrRule;
}

/* Pure logic: data RGBA array-like. Returns face-like boxes in original pixel coords. */
function detectRegions(data, width, height, options) {
  var opts = options || {};
  var sensitivity = opts.sensitivity === undefined ? 0.5 : opts.sensitivity;
  var minCells = opts.minCells === undefined ? 40 : opts.minCells;
  if (!data || width <= 0 || height <= 0 || data.length < width * height * 4) {
    return { boxes: [], skinPercent: 0, gridWidth: 0, gridHeight: 0, step: 1, mask: [] };
  }
  var step = Math.max(1, Math.ceil(Math.max(width, height) / 160));
  var gw = Math.ceil(width / step), gh = Math.ceil(height / step);
  var mask = new Uint8Array(gw * gh);
  var skinCells = 0;
  for (var gy = 0; gy < gh; gy++) {
    for (var gx = 0; gx < gw; gx++) {
      var px = Math.min(width - 1, gx * step + Math.floor(step / 2));
      var py = Math.min(height - 1, gy * step + Math.floor(step / 2));
      var i = (py * width + px) * 4;
      if (isSkinTone(data[i], data[i + 1], data[i + 2], sensitivity)) {
        mask[gy * gw + gx] = 1;
        skinCells++;
      }
    }
  }
  var seen = new Uint8Array(gw * gh);
  var boxes = [];
  var rejected = 0;
  for (var start = 0; start < gw * gh; start++) {
    if (!mask[start] || seen[start]) { continue; }
    var stack = [start];
    seen[start] = 1;
    var cells = 0, minX = gw, maxX = 0, minY = gh, maxY = 0;
    while (stack.length) {
      var cur = stack.pop();
      var cx = cur % gw, cy = Math.floor(cur / gw);
      cells++;
      if (cx < minX) { minX = cx; }
      if (cx > maxX) { maxX = cx; }
      if (cy < minY) { minY = cy; }
      if (cy > maxY) { maxY = cy; }
      var neighbors = [cur - 1, cur + 1, cur - gw, cur + gw];
      var valid = [cx > 0, cx < gw - 1, cy > 0, cy < gh - 1];
      for (var n = 0; n < 4; n++) {
        var nb = neighbors[n];
        if (valid[n] && mask[nb] && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
      }
    }
    var bw = maxX - minX + 1, bh = maxY - minY + 1;
    var fill = cells / (bw * bh);
    var aspect = bw / bh;
    if (cells >= minCells && fill >= 0.35 && aspect >= 0.4 && aspect <= 1.9) {
      boxes.push({
        x: minX * step, y: minY * step,
        width: Math.min(width - minX * step, bw * step),
        height: Math.min(height - minY * step, bh * step),
        cells: cells, fill: Math.round(fill * 100) / 100,
        aspect: Math.round(aspect * 100) / 100
      });
    } else if (cells >= Math.max(5, minCells / 4)) {
      rejected++;
    }
  }
  boxes.sort(function (a, b) { return b.cells - a.cells; });
  return {
    boxes: boxes.slice(0, 12),
    rejectedRegions: rejected,
    skinPercent: Math.round(skinCells / (gw * gh) * 1000) / 10,
    gridWidth: gw, gridHeight: gh, step: step, mask: mask
  };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

var HISTORY_KEY = "faceLab254History";
var memoryHistory = null;
function loadHistory() {
  try {
    var raw = localStorage.getItem(HISTORY_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr) && arr.length) { memoryHistory = arr; return arr; }
    return memoryHistory || (Array.isArray(arr) ? arr : []);
  } catch (e) { return memoryHistory || []; }
}
function saveHistory(arr) {
  memoryHistory = arr.slice(0, 20);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(memoryHistory)); } catch (e) { /* in-memory only */ }
}

function $(id) { return document.getElementById(id); }
var hasImage = false;
var imageSource = "";
var drawing = false;
var lastPos = null;
var cameraStream = null;
var SKIN_SWATCHES = ["#f6d7b8", "#eec39e", "#e0ac7e", "#c98a5a", "#a96a42", "#7d4a2b"];

function getCtx(id) {
  try {
    var c = $(id);
    return c && c.getContext ? c.getContext("2d") : null;
  } catch (e) { return null; }
}
function showError(msg) {
  var e = $("errorMsg");
  e.textContent = msg;
  e.hidden = !msg;
}
function setCanvasState(ready, source) {
  hasImage = ready;
  imageSource = source || "";
  $("canvasHint").textContent = ready
    ? "Ready: " + imageSource + ". Tune the sliders, then run detection."
    : "Pick a sample scene to begin.";
}
function clearOverlay() {
  var ctx = getCtx("overlay");
  if (ctx) { ctx.clearRect(0, 0, $("overlay").width, $("overlay").height); }
}

function drawFace(ctx, cx, cy, w, skin, hair, shirt) {
  var h = w * 1.25;
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.85, cy + h * 0.95);
  ctx.quadraticCurveTo(cx, cy + h * 0.38, cx + w * 0.85, cy + h * 0.95);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = skin;
  ctx.fillRect(cx - w * 0.14, cy + h * 0.3, w * 0.28, h * 0.24);
  ctx.beginPath();
  ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.ellipse(cx, cy - h * 0.34, w * 0.52, h * 0.26, 0, Math.PI, 7);
  ctx.fill();
  ctx.fillStyle = "#26221f";
  ctx.beginPath(); ctx.arc(cx - w * 0.18, cy - h * 0.04, Math.max(2.4, w * 0.045), 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + w * 0.18, cy - h * 0.04, Math.max(2.4, w * 0.045), 0, 7); ctx.fill();
  ctx.strokeStyle = "#8a4b38";
  ctx.lineWidth = Math.max(2, w * 0.035);
  ctx.beginPath();
  ctx.arc(cx, cy + h * 0.18, w * 0.17, 0.25, Math.PI - 0.25);
  ctx.stroke();
}

var SCENES = {
  "One face": function (ctx, W, H) {
    ctx.fillStyle = "#bcd3e8"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#9dbfdd"; ctx.fillRect(0, H * 0.72, W, H * 0.28);
    drawFace(ctx, W / 2, H * 0.42, 130, "#eec39e", "#3a2a1c", "#2e6da4");
  },
  "Two faces": function (ctx, W, H) {
    ctx.fillStyle = "#cfe3d2"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#a9cbb0"; ctx.fillRect(0, H * 0.74, W, H * 0.26);
    drawFace(ctx, W * 0.3, H * 0.44, 108, "#c98a5a", "#171310", "#2f5d50");
    drawFace(ctx, W * 0.72, H * 0.44, 108, "#f6d7b8", "#5a3d1e", "#1e7a5a");
  },
  "Three faces": function (ctx, W, H) {
    ctx.fillStyle = "#d7e3ee"; ctx.fillRect(0, 0, W, H);
    drawFace(ctx, W * 0.2, H * 0.48, 84, "#7d4a2b", "#100d0b", "#33526e");
    drawFace(ctx, W * 0.5, H * 0.4, 96, "#e0ac7e", "#241a12", "#4a6741");
    drawFace(ctx, W * 0.8, H * 0.48, 84, "#eec39e", "#4a3220", "#38618c");
  },
  "No face: landscape": function (ctx, W, H) {
    ctx.fillStyle = "#8fc3ec"; ctx.fillRect(0, 0, W, H * 0.62);
    ctx.fillStyle = "#4e9a4e"; ctx.fillRect(0, H * 0.62, W, H * 0.38);
    ctx.fillStyle = "#f5d90a"; ctx.beginPath(); ctx.arc(64, 58, 30, 0, 7); ctx.fill();
    ctx.fillStyle = "#f2ede2"; ctx.fillRect(300, 168, 118, 86);
    ctx.fillStyle = "#54677c";
    ctx.beginPath(); ctx.moveTo(288, 170); ctx.lineTo(359, 116); ctx.lineTo(430, 170); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#5a3d1e"; ctx.fillRect(104, 196, 14, 58);
    ctx.fillStyle = "#2e7a2e"; ctx.beginPath(); ctx.arc(111, 168, 46, 0, 7); ctx.fill();
  },
  "Tricky: wood and orange": function (ctx, W, H) {
    ctx.fillStyle = "#33526e"; ctx.fillRect(0, 0, W, H * 0.55);
    ctx.fillStyle = "#b06a34"; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    ctx.strokeStyle = "#8a4f22"; ctx.lineWidth = 5;
    for (var i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(0, H * 0.6 + i * 30); ctx.lineTo(W, H * 0.6 + i * 30); ctx.stroke();
    }
    ctx.fillStyle = "#e8a05c";
    ctx.beginPath(); ctx.ellipse(140, 120, 58, 72, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(340, 110, 52, 66, 0, 0, 7); ctx.fill();
  }
};

function loadScene(name) {
  var ctx = getCtx("stage");
  if (!ctx) { showError("Canvas is not available in this browser, so scenes cannot be drawn."); return; }
  var c = $("stage");
  ctx.clearRect(0, 0, c.width, c.height);
  SCENES[name](ctx, c.width, c.height);
  clearOverlay();
  setCanvasState(true, "sample scene: " + name);
  showError("");
}

function drawOverlay(result) {
  var ctx = getCtx("overlay");
  if (!ctx) { return; }
  var c = $("overlay");
  ctx.clearRect(0, 0, c.width, c.height);
  if ($("showMask").checked && result.mask && result.mask.length) {
    ctx.fillStyle = "rgba(255, 107, 87, 0.45)";
    for (var gy = 0; gy < result.gridHeight; gy++) {
      for (var gx = 0; gx < result.gridWidth; gx++) {
        if (result.mask[gy * result.gridWidth + gx]) {
          ctx.fillRect(gx * result.step, gy * result.step, result.step, result.step);
        }
      }
    }
  }
  result.boxes.forEach(function (b, i) {
    ctx.strokeStyle = "#ff6b57";
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x, b.y, b.width, b.height);
    ctx.fillStyle = "#ff6b57";
    ctx.fillRect(b.x, Math.max(0, b.y - 22), 74, 22);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 13px Verdana, sans-serif";
    ctx.fillText("Face " + (i + 1) + "?", b.x + 7, Math.max(15, b.y - 7));
  });
}

function renderResult(result, sensitivity, minCells) {
  $("resultEmpty").hidden = true;
  $("resultBody").hidden = false;
  $("verdict").textContent = result.boxes.length;
  $("statsLine").textContent = "Source: " + imageSource + ". Skin-colored cells: " +
    result.skinPercent + "% of the " + result.gridWidth + " x " + result.gridHeight +
    " grid. Sensitivity " + Math.round(sensitivity * 100) + ", minimum region " + minCells +
    " cells. Regions rejected by the shape or size filter: " + result.rejectedRegions + ".";
  var body = $("boxBody");
  body.innerHTML = "";
  if (!result.boxes.length) {
    body.innerHTML = '<tr><td colspan="4">No face-like regions passed the filters. Try higher sensitivity or a smaller minimum size.</td></tr>';
  }
  result.boxes.forEach(function (b, i) {
    var tr = document.createElement("tr");
    tr.innerHTML = "<td>Face " + (i + 1) + "?</td><td>" + b.x + ", " + b.y + "</td><td>" +
      b.width + " x " + b.height + "</td><td>" + Math.round(b.fill * 100) + "%</td>";
    body.appendChild(tr);
  });
}

function renderHistory() {
  var history = loadHistory();
  var list = $("historyList");
  list.innerHTML = "";
  $("historyEmpty").hidden = history.length > 0;
  history.forEach(function (h) {
    var li = document.createElement("li");
    var when = "";
    try { when = new Date(h.at).toLocaleString(); } catch (e) { when = ""; }
    li.innerHTML = '<span class="hTag">' + h.count + ' face-like region' + (h.count === 1 ? "" : "s") + "</span>" +
      '<span class="hMeta">from ' + escapeHtml(h.source) + " - sensitivity " + h.sensitivity +
      " - skin cells " + h.skinPercent + "% - " + escapeHtml(when) + "</span>";
    list.appendChild(li);
  });
}

function runDetection() {
  if (!hasImage) {
    showError("Load a scene first: pick a sample, upload a photo, draw, or take a camera snapshot.");
    return null;
  }
  var ctx = getCtx("stage");
  if (!ctx) { showError("Canvas is not available in this browser."); return null; }
  var c = $("stage"), img;
  try { img = ctx.getImageData(0, 0, c.width, c.height); }
  catch (e) { showError("Could not read the canvas pixels. Try a sample scene instead."); return null; }
  var sensitivity = Number($("sensitivity").value) / 100;
  var minCells = Number($("minSize").value);
  var result = detectRegions(img.data, img.width, img.height,
    { sensitivity: sensitivity, minCells: minCells });
  showError("");
  drawOverlay(result);
  renderResult(result, sensitivity, minCells);
  var history = loadHistory();
  history.unshift({ count: result.boxes.length, source: imageSource,
    sensitivity: Math.round(sensitivity * 100), skinPercent: result.skinPercent, at: Date.now() });
  saveHistory(history);
  renderHistory();
  return result;
}

function canvasPos(ev) {
  var c = $("stage");
  var rect = c.getBoundingClientRect();
  var clientX = ev.touches && ev.touches[0] ? ev.touches[0].clientX : ev.clientX;
  var clientY = ev.touches && ev.touches[0] ? ev.touches[0].clientY : ev.clientY;
  return {
    x: (clientX - rect.left) * (c.width / rect.width),
    y: (clientY - rect.top) * (c.height / rect.height)
  };
}

function stopCamera(msg) {
  if (cameraStream) {
    try {
      cameraStream.getTracks().forEach(function (t) { t.stop(); });
    } catch (e) { /* ignore */ }
    cameraStream = null;
  }
  var video = $("camVideo");
  try { video.srcObject = null; } catch (e) { /* ignore */ }
  video.hidden = true;
  $("btnSnapshot").disabled = true;
  $("btnStopCamera").disabled = true;
  $("btnCamera").disabled = false;
  if (msg) { $("cameraMsg").textContent = msg; }
}

function init() {
  var wrap = $("sampleBtns");
  Object.keys(SCENES).forEach(function (name) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "sampleBtn";
    b.textContent = name;
    b.addEventListener("click", function () { loadScene(name); });
    wrap.appendChild(b);
  });
  var sw = $("swatches");
  SKIN_SWATCHES.forEach(function (color) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.style.background = color;
    b.title = "Skin tone " + color;
    b.setAttribute("aria-label", "Brush color " + color);
    b.addEventListener("click", function () { $("brushColor").value = color; });
    sw.appendChild(b);
  });
  var ctx = getCtx("stage");
  if (ctx) {
    ctx.fillStyle = "#dfe7ef";
    ctx.fillRect(0, 0, $("stage").width, $("stage").height);
    ctx.fillStyle = "#68798c";
    ctx.font = "16px Verdana, sans-serif";
    ctx.fillText("Pick a sample scene above", 138, 182);
  }

  $("fileInput").addEventListener("change", function () {
    var file = this.files && this.files[0];
    if (!file) { return; }
    if (file.type.indexOf("image/") !== 0) {
      showError("That file is not an image. Choose a PNG, JPG or similar image file.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showError("Image is larger than 8 MB. Choose a smaller file.");
      return;
    }
    $("fileName").textContent = file.name + " (" + Math.round(file.size / 1024) + " KB)";
    var url;
    try { url = URL.createObjectURL(file); }
    catch (e) { showError("This browser cannot open local files here."); return; }
    var img = new Image();
    img.onload = function () {
      var c = $("stage"), cx = getCtx("stage");
      if (!cx) { showError("Canvas is not available in this browser."); return; }
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, c.width, c.height);
      var scale = Math.max(c.width / img.width, c.height / img.height);
      var w = img.width * scale, h = img.height * scale;
      cx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
      clearOverlay();
      setCanvasState(true, "uploaded photo: " + file.name);
      showError("");
    };
    img.onerror = function () { showError("Could not load that image file. Try another one."); };
    img.src = url;
  });

  var stage = $("stage");
  function paintDot(pos) {
    var cx = getCtx("stage");
    if (!cx) { return; }
    if (!hasImage) { cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, stage.width, stage.height); }
    cx.fillStyle = $("brushColor").value;
    cx.beginPath();
    cx.arc(pos.x, pos.y, Number($("brushSize").value) / 2, 0, 7);
    cx.fill();
    clearOverlay();
    setCanvasState(true, "your drawing");
  }
  stage.addEventListener("mousedown", function (ev) {
    drawing = true; lastPos = canvasPos(ev); paintDot(lastPos);
  });
  stage.addEventListener("mousemove", function (ev) {
    if (!drawing) { return; }
    var pos = canvasPos(ev), cx = getCtx("stage");
    if (cx && lastPos) {
      cx.strokeStyle = $("brushColor").value;
      cx.lineWidth = Number($("brushSize").value);
      cx.lineCap = "round"; cx.lineJoin = "round";
      cx.beginPath(); cx.moveTo(lastPos.x, lastPos.y); cx.lineTo(pos.x, pos.y); cx.stroke();
      clearOverlay();
      setCanvasState(true, "your drawing");
    }
    lastPos = pos;
  });
  stage.addEventListener("mouseup", function () { drawing = false; });
  stage.addEventListener("mouseleave", function () { drawing = false; });
  stage.addEventListener("touchstart", function (ev) {
    drawing = true; lastPos = canvasPos(ev); paintDot(lastPos);
    if (ev.preventDefault) { ev.preventDefault(); }
  }, { passive: false });
  stage.addEventListener("touchmove", function (ev) {
    if (!drawing) { return; }
    var pos = canvasPos(ev), cx = getCtx("stage");
    if (cx && lastPos) {
      cx.strokeStyle = $("brushColor").value;
      cx.lineWidth = Number($("brushSize").value);
      cx.lineCap = "round";
      cx.beginPath(); cx.moveTo(lastPos.x, lastPos.y); cx.lineTo(pos.x, pos.y); cx.stroke();
      setCanvasState(true, "your drawing");
    }
    lastPos = pos;
    if (ev.preventDefault) { ev.preventDefault(); }
  }, { passive: false });
  stage.addEventListener("touchend", function () { drawing = false; });

  $("brushSize").addEventListener("input", function () { $("brushSizeVal").textContent = this.value; });
  $("sensitivity").addEventListener("input", function () { $("sensitivityVal").textContent = this.value; });
  $("minSize").addEventListener("input", function () { $("minSizeVal").textContent = this.value; });
  $("btnClear").addEventListener("click", function () {
    var cx = getCtx("stage");
    if (cx) { cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, stage.width, stage.height); }
    clearOverlay();
    setCanvasState(false, "");
    $("fileName").textContent = "No file chosen. PNG or JPG, up to 8 MB.";
  });
  $("btnDetect").addEventListener("click", runDetection);
  $("btnClearHistory").addEventListener("click", function () { saveHistory([]); renderHistory(); });

  $("btnCamera").addEventListener("click", function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("cameraMsg").textContent = "Camera is not available in this browser or on this page (it usually needs a secure context). Sample scenes, upload and drawing still work.";
      return;
    }
    $("cameraMsg").textContent = "Requesting camera permission...";
    navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(function (stream) {
      cameraStream = stream;
      var video = $("camVideo");
      video.srcObject = stream;
      video.hidden = false;
      $("btnSnapshot").disabled = false;
      $("btnStopCamera").disabled = false;
      $("btnCamera").disabled = true;
      $("cameraMsg").textContent = "Camera is on. Frames stay on this page. Take a snapshot, then run detection.";
    }).catch(function () {
      stopCamera("Camera permission was denied or no camera was found. That is fine: sample scenes, upload and drawing still work, and nothing was recorded.");
    });
  });
  $("btnSnapshot").addEventListener("click", function () {
    var video = $("camVideo"), cx = getCtx("stage"), c = $("stage");
    if (!cameraStream || !cx) {
      $("cameraMsg").textContent = "Start the camera first, then take a snapshot.";
      return;
    }
    try {
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, c.width, c.height);
      cx.drawImage(video, 0, 0, c.width, c.height);
      clearOverlay();
      setCanvasState(true, "camera snapshot (local only)");
      $("cameraMsg").textContent = "Snapshot placed on the canvas. It exists only on this page. Now run detection.";
    } catch (e) {
      $("cameraMsg").textContent = "Could not capture a frame from the camera. Try again or use a sample scene.";
    }
  });
  $("btnStopCamera").addEventListener("click", function () {
    stopCamera("Camera stopped. No frames were saved or sent anywhere.");
  });

  renderHistory();
}

if (typeof document !== "undefined" && document.getElementById("stage")) { init(); }

var api254 = { isSkinTone: isSkinTone, detectRegions: detectRegions, escapeHtml: escapeHtml, SCENES: SCENES };
if (typeof window !== "undefined") { window.FaceLab254 = api254; }
if (typeof module !== "undefined" && module.exports) { module.exports = api254; }
