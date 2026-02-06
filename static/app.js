const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const fileInfo = document.getElementById("file-info");
const fileName = document.getElementById("file-name");
const fileSize = document.getElementById("file-size");
const clearFileBtn = document.getElementById("clear-file");
const analyzeBtn = document.getElementById("analyze-btn");
const uploadSection = document.getElementById("upload-section");
const loadingSection = document.getElementById("loading-section");
const resultsSection = document.getElementById("results-section");
const errorMessage = document.getElementById("error-message");
const resetBtn = document.getElementById("reset-btn");
const canvas = document.getElementById("result-canvas");
const ctx = canvas.getContext("2d");
const tooltip = document.getElementById("tooltip");

let selectedFile = null;
let analysisData = null;
let imageObj = null;
let canvasScale = 1;
let issueRegions = []; // pixel-coordinate regions for hit testing
let selectedIssueIndex = -1;

const SEVERITY_COLORS = {
  high: { fill: "rgba(255, 59, 48, 0.18)", stroke: "rgba(255, 59, 48, 0.8)" },
  medium: {
    fill: "rgba(255, 149, 0, 0.18)",
    stroke: "rgba(255, 149, 0, 0.8)",
  },
  low: { fill: "rgba(0, 122, 255, 0.18)", stroke: "rgba(0, 122, 255, 0.8)" },
};

const MAX_CANVAS_WIDTH = 600;

// --- File Handling ---

dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    handleFile(files[0]);
  }
});

fileInput.addEventListener("change", () => {
  if (fileInput.files.length > 0) {
    handleFile(fileInput.files[0]);
  }
});

clearFileBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  clearFile();
});

function handleFile(file) {
  if (!file.type.match(/^image\/(jpeg|png|webp|gif)$/)) {
    showError("Please select a JPEG, PNG, WebP, or GIF image.");
    return;
  }
  selectedFile = file;
  fileName.textContent = file.name;
  fileSize.textContent = formatSize(file.size);
  fileInfo.classList.remove("hidden");
  analyzeBtn.classList.remove("hidden");
  hideError();
}

function clearFile() {
  selectedFile = null;
  fileInput.value = "";
  fileInfo.classList.add("hidden");
  analyzeBtn.classList.add("hidden");
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// --- Analysis ---

analyzeBtn.addEventListener("click", runAnalysis);

async function runAnalysis() {
  if (!selectedFile) return;

  showSection("loading");
  hideError();

  const formData = new FormData();
  formData.append("file", selectedFile);

  try {
    const response = await fetch("/analyze", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.detail || `Server error (${response.status})`);
    }

    analysisData = await response.json();
    renderResults();
    showSection("results");
  } catch (err) {
    showSection("upload");
    showError(err.message || "Analysis failed. Please try again.");
  }
}

// --- Section Visibility ---

function showSection(name) {
  uploadSection.classList.add("hidden");
  loadingSection.classList.add("hidden");
  resultsSection.classList.add("hidden");

  if (name === "upload") uploadSection.classList.remove("hidden");
  if (name === "loading") loadingSection.classList.remove("hidden");
  if (name === "results") resultsSection.classList.remove("hidden");
}

function showError(msg) {
  errorMessage.textContent = msg;
  errorMessage.classList.remove("hidden");
}

function hideError() {
  errorMessage.classList.add("hidden");
}

// --- Results Rendering ---

function renderResults() {
  if (!analysisData) return;

  // Badges
  const badgeAngle = document.getElementById("badge-angle");
  const badgeSkill = document.getElementById("badge-skill");
  badgeAngle.textContent = formatAngle(analysisData.viewing_angle);
  badgeAngle.className = "badge badge-angle";
  badgeSkill.textContent = analysisData.skill_level_estimate;
  badgeSkill.className = "badge badge-skill";

  // Overall assessment
  const assessmentEl = document.getElementById("overall-assessment");
  assessmentEl.innerHTML = "";
  const paragraphs = analysisData.overall_assessment.split("\n\n");
  paragraphs.forEach((p) => {
    if (p.trim()) {
      const pEl = document.createElement("p");
      pEl.textContent = p.trim();
      assessmentEl.appendChild(pEl);
    }
  });

  // Proportion summary
  const summaryEl = document.getElementById("proportion-summary");
  summaryEl.innerHTML = "";
  const summaryItems = [
    { label: "Eye Placement", key: "eye_placement" },
    { label: "Facial Thirds", key: "facial_thirds" },
    { label: "Horizontal Spacing", key: "horizontal_spacing" },
    { label: "Symmetry", key: "symmetry" },
  ];
  summaryItems.forEach((item) => {
    const div = document.createElement("div");
    div.className = "summary-item";
    div.innerHTML = `<h3>${item.label}</h3><p>${escapeHtml(analysisData.proportion_summary[item.key])}</p>`;
    summaryEl.appendChild(div);
  });

  // Issues
  const issuesList = document.getElementById("issues-list");
  const issueCount = document.getElementById("issue-count");
  issuesList.innerHTML = "";
  const issues = analysisData.issues || [];
  issueCount.textContent = issues.length
    ? `(${issues.length})`
    : "(No issues found)";

  issues.forEach((issue, idx) => {
    const card = document.createElement("div");
    card.className = `issue-card severity-${issue.severity}`;
    card.dataset.index = idx;
    card.innerHTML = `
            <div class="issue-card-header">
                <span class="issue-number severity-${issue.severity}">${idx + 1}</span>
                <span class="issue-feature">${escapeHtml(issue.feature)}</span>
                <span class="severity-badge ${issue.severity}">${issue.severity}</span>
            </div>
            <div class="issue-description">${escapeHtml(issue.description)}</div>
            <div class="issue-suggestion">${escapeHtml(issue.suggestion)}</div>
        `;
    card.addEventListener("click", () => selectIssue(idx));
    issuesList.appendChild(card);
  });

  // Render canvas
  renderCanvas();
}

function formatAngle(angle) {
  const labels = {
    front: "Front View",
    "three-quarter": "Three-Quarter View",
    profile: "Profile View",
    other: "Other Angle",
  };
  return labels[angle] || angle;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// --- Canvas Rendering ---

function renderCanvas() {
  const img = new Image();
  img.onload = () => {
    imageObj = img;

    // Scale image to fit max width
    let drawWidth = img.naturalWidth;
    let drawHeight = img.naturalHeight;
    if (drawWidth > MAX_CANVAS_WIDTH) {
      canvasScale = MAX_CANVAS_WIDTH / drawWidth;
      drawWidth = MAX_CANVAS_WIDTH;
      drawHeight = Math.round(img.naturalHeight * canvasScale);
    } else {
      canvasScale = 1;
    }

    canvas.width = drawWidth;
    canvas.height = drawHeight;
    ctx.drawImage(img, 0, 0, drawWidth, drawHeight);

    // Compute pixel regions and draw overlays
    issueRegions = [];
    const issues = analysisData.issues || [];
    issues.forEach((issue, idx) => {
      const r = issue.region;
      const px = (r.x / 100) * drawWidth;
      const py = (r.y / 100) * drawHeight;
      const pw = (r.width / 100) * drawWidth;
      const ph = (r.height / 100) * drawHeight;

      issueRegions.push({ x: px, y: py, w: pw, h: ph, index: idx });
      drawOverlay(px, py, pw, ph, issue.severity, idx, idx === selectedIssueIndex);
    });
  };

  // Use the uploaded file for display
  img.src = URL.createObjectURL(selectedFile);
}

function drawOverlay(x, y, w, h, severity, index, selected) {
  const colors = SEVERITY_COLORS[severity] || SEVERITY_COLORS.low;

  // Fill
  ctx.fillStyle = colors.fill;
  ctx.fillRect(x, y, w, h);

  // Border
  ctx.strokeStyle = colors.stroke;
  ctx.lineWidth = selected ? 3 : 2;
  if (selected) {
    ctx.setLineDash([]);
  } else {
    ctx.setLineDash([6, 4]);
  }
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  // Number label
  const labelSize = 20;
  const labelX = x + 3;
  const labelY = y + 3;
  ctx.fillStyle = colors.stroke;
  ctx.beginPath();
  ctx.arc(labelX + labelSize / 2, labelY + labelSize / 2, labelSize / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 11px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index + 1), labelX + labelSize / 2, labelY + labelSize / 2);
}

function redrawCanvas() {
  if (!imageObj) return;
  const drawWidth = canvas.width;
  const drawHeight = canvas.height;
  ctx.clearRect(0, 0, drawWidth, drawHeight);
  ctx.drawImage(imageObj, 0, 0, drawWidth, drawHeight);

  issueRegions.forEach((region) => {
    const issue = analysisData.issues[region.index];
    drawOverlay(
      region.x,
      region.y,
      region.w,
      region.h,
      issue.severity,
      region.index,
      region.index === selectedIssueIndex
    );
  });
}

// --- Canvas Interactivity ---

canvas.addEventListener("mousemove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const mx = (e.clientX - rect.left) * scaleX;
  const my = (e.clientY - rect.top) * scaleY;

  const hit = findHitRegion(mx, my);
  if (hit !== null) {
    const issue = analysisData.issues[hit];
    tooltip.innerHTML = `<div class="tooltip-feature">${escapeHtml(issue.feature)}</div><div class="tooltip-desc">${escapeHtml(issue.description)}</div>`;
    tooltip.classList.remove("hidden");

    // Position tooltip relative to canvas container
    const containerRect = canvas.parentElement.getBoundingClientRect();
    let tipX = e.clientX - containerRect.left + 12;
    let tipY = e.clientY - containerRect.top + 12;

    // Keep tooltip within container bounds
    const tipWidth = tooltip.offsetWidth;
    const tipHeight = tooltip.offsetHeight;
    if (tipX + tipWidth > containerRect.width) {
      tipX = e.clientX - containerRect.left - tipWidth - 8;
    }
    if (tipY + tipHeight > containerRect.height) {
      tipY = e.clientY - containerRect.top - tipHeight - 8;
    }

    tooltip.style.left = tipX + "px";
    tooltip.style.top = tipY + "px";
    canvas.style.cursor = "pointer";
  } else {
    tooltip.classList.add("hidden");
    canvas.style.cursor = "default";
  }
});

canvas.addEventListener("mouseleave", () => {
  tooltip.classList.add("hidden");
  canvas.style.cursor = "default";
});

canvas.addEventListener("click", (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const mx = (e.clientX - rect.left) * scaleX;
  const my = (e.clientY - rect.top) * scaleY;

  const hit = findHitRegion(mx, my);
  if (hit !== null) {
    selectIssue(hit);
  } else {
    deselectIssue();
  }
});

function findHitRegion(mx, my) {
  // Check in reverse order so topmost drawn region wins
  for (let i = issueRegions.length - 1; i >= 0; i--) {
    const r = issueRegions[i];
    if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
      return r.index;
    }
  }
  return null;
}

// --- Issue Selection (bidirectional) ---

function selectIssue(index) {
  selectedIssueIndex = index;
  redrawCanvas();

  // Highlight card
  document.querySelectorAll(".issue-card").forEach((card) => {
    card.classList.toggle("selected", parseInt(card.dataset.index) === index);
  });

  // Scroll card into view
  const card = document.querySelector(`.issue-card[data-index="${index}"]`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function deselectIssue() {
  selectedIssueIndex = -1;
  redrawCanvas();
  document
    .querySelectorAll(".issue-card")
    .forEach((card) => card.classList.remove("selected"));
}

// --- Reset ---

resetBtn.addEventListener("click", () => {
  selectedFile = null;
  fileInput.value = "";
  analysisData = null;
  imageObj = null;
  issueRegions = [];
  selectedIssueIndex = -1;
  fileInfo.classList.add("hidden");
  analyzeBtn.classList.add("hidden");
  hideError();
  showSection("upload");
});
