const KEY = "sky-track-j2000-v1";
const PRESETS = ["Saturn", "Jupiter", "Mars", "Venus", "Mercury", "Alderamin"];
const SEED = [{
  id: "seed-saturn-1",
  target: "Saturn",
  date: "2026-12-09",
  ra: { h: 0, m: 31, s: 46.2 },
  dec: { sign: 1, d: 0, m: 39, s: 5.0 }
}];

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const FOV_X = 48;
const FOV_Y = 58;
const NEAR_DEG = 24;

const $ = (id) => document.getElementById(id);
const raToHours = ({ h, m, s }) => h + m / 60 + s / 3600;
const decToDeg = ({ sign, d, m, s }) => sign * (d + m / 60 + s / 3600);

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length ? parsed : [...SEED];
  } catch {
    return [...SEED];
  }
}

let items = load();
let currentTarget = items[0]?.target || "Saturn";
const save = () => localStorage.setItem(KEY, JSON.stringify(items));

function unwrapRa(points) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    let ra = points[i].raH;
    if (i > 0) {
      while (ra - out[i - 1] > 12) ra -= 24;
      while (ra - out[i - 1] < -12) ra += 24;
    }
    out.push(ra);
  }
  return out;
}

const fmtRa = ({ h, m, s }) =>
  `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${s.toFixed(1).padStart(4, "0")}s`;

const fmtDec = ({ sign, d, m, s }) =>
  `${sign < 0 ? "-" : "+"}${String(d).padStart(2, "0")}° ${String(m).padStart(2, "0")}' ${s.toFixed(1).padStart(4, "0")}"`;

const fmtRaTick = (h) => `${(((h % 24) + 24) % 24).toFixed(2)}h`;

function svgEl(tag, attrs = {}, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

function raDecToAltAz(raHours, decDeg, latDeg, lonDeg, dateObj = new Date()) {
  const jd = dateObj.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const gmst = (280.46061837 + 360.98564736629 * d) % 360;
  const lst = (((gmst + lonDeg) % 360) + 360) % 360;
  const ha = (((lst - raHours * 15) % 360) + 360) % 360 * DEG;

  const dec = decDeg * DEG;
  const lat = latDeg * DEG;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));

  const cosAz = (Math.sin(dec) - Math.sin(alt) * Math.sin(lat)) / (Math.cos(alt) * Math.cos(lat) + 1e-9);
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * RAD;
  if (Math.sin(ha) > 0) az = 360 - az;
  return { alt: alt * RAD, az };
}

function angularGap(az1, alt1, az2, alt2) {
  const a1 = alt1 * DEG, a2 = alt2 * DEG, dAz = (az1 - az2) * DEG;
  const c = Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(dAz);
  return Math.acos(Math.max(-1, Math.min(1, c))) * RAD;
}

function wrapDeltaDeg(targetAz, phoneAz) {
  return ((targetAz - phoneAz + 540) % 360) - 180;
}

function getRows(target) {
  return items
    .filter((x) => x.target === target)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({ ...x, raH: raToHours(x.ra), decD: decToDeg(x.dec) }));
}

function renderTargets() {
  const sel = $("targetFilter");
  const all = [...new Set([...PRESETS, ...items.map((x) => x.target)])];
  if (!all.includes(currentTarget)) all.unshift(currentTarget);
  sel.innerHTML = all.map((n) => `<option value="${n}">${n}</option>`).join("") +
    `<option value="__custom__">+ Custom target...</option>`;
  sel.value = currentTarget;
  $("formTitle").textContent = `Add to ${currentTarget}`;
  $("chartTitle").textContent = `${currentTarget} (J2000)`;
}

function renderChart(rows) {
  const svg = $("chart");
  svg.innerHTML = "";
  const W = 640, H = 360, P = { l: 58, r: 24, t: 22, b: 44 };
  const pw = W - P.l - P.r, ph = H - P.t - P.b;

  if (!rows.length) {
    svg.append(svgEl("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: "#5c6670" }, `No points logged for ${currentTarget} yet.`));
    return;
  }

  const unwrapped = unwrapRa(rows);
  const pts = rows.map((r, i) => ({ ...r, plotRa: unwrapped[i] }));
  const ras = pts.map((p) => p.plotRa);
  const decs = pts.map((p) => p.decD);
  const raSpan = Math.max(0.2, Math.max(...ras) - Math.min(...ras));
  const decSpan = Math.max(1.0, Math.max(...decs) - Math.min(...decs));

  const raMin = Math.min(...ras) - raSpan * 0.25;
  const raMax = Math.max(...ras) + raSpan * 0.25;
  const decMin = Math.min(...decs) - decSpan * 0.25;
  const decMax = Math.max(...decs) + decSpan * 0.25;

  const xOf = (ra) => P.l + ((raMax - ra) / (raMax - raMin)) * pw;
  const yOf = (dec) => P.t + ((decMax - dec) / (decMax - decMin)) * ph;

  for (let i = 0; i <= 4; i++) {
    const f = i / 4;
    const x = P.l + f * pw;
    svg.append(svgEl("line", { x1: x, y1: P.t, x2: x, y2: P.t + ph, stroke: "#ece7dc" }));
    svg.append(svgEl("text", { x, y: H - 22, "text-anchor": "middle", "font-size": 11, fill: "#5c6670" }, fmtRaTick(raMax - f * (raMax - raMin))));

    const y = P.t + f * ph;
    svg.append(svgEl("line", { x1: P.l, y1: y, x2: P.l + pw, y2: y, stroke: "#ece7dc" }));
    svg.append(svgEl("text", { x: P.l - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#5c6670" }, `${(decMax - f * (decMax - decMin)).toFixed(2)}°`));
  }

  svg.append(svgEl("rect", { x: P.l, y: P.t, width: pw, height: ph, fill: "none", stroke: "#b8b0a0" }));
  svg.append(svgEl("text", { x: P.l + pw / 2, y: H - 5, "text-anchor": "middle", "font-size": 11, fill: "#1e242b" }, "RA J2000 (higher -> lower)"));

  if (pts.length > 1) {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${xOf(p.plotRa).toFixed(1)},${yOf(p.decD).toFixed(1)}`).join(" ");
    svg.append(svgEl("path", { d, fill: "none", stroke: "#244c66", "stroke-width": 2 }));
  }

  pts.forEach((p, i) => {
    const cx = xOf(p.plotRa), cy = yOf(p.decD);
    const dot = svgEl("circle", {
      cx, cy, r: i === pts.length - 1 ? 6 : 5,
      fill: i === pts.length - 1 ? "#b4532a" : "#244c66",
      stroke: "#fff", "stroke-width": 1.5, style: "cursor:pointer"
    });
    dot.addEventListener("click", () => {
      $("selected").textContent = `${p.date} | ${fmtRa(p.ra)} (${p.raH.toFixed(4)}h) | ${fmtDec(p.dec)} (${p.decD.toFixed(4)}°)`;
    });
    svg.append(dot);
    svg.append(svgEl("text", { x: cx + 8, y: cy - 6, "font-size": 11, fill: "#1e242b" }, p.date.slice(5)));
  });
}

function render() {
  renderTargets();
  const rows = getRows(currentTarget);

  if (rows.length >= 2) {
    const a = rows[rows.length - 2], b = rows[rows.length - 1];
    let dRa = b.raH - a.raH;
    if (dRa > 12) dRa -= 24;
    if (dRa < -12) dRa += 24;
    const dDec = b.decD - a.decD;
    $("stepInfo").textContent = `Last step: ${dRa >= 0 ? "+" : ""}${dRa.toFixed(4)}h, ${dDec >= 0 ? "+" : ""}${dDec.toFixed(3)}°`;
  } else {
    $("stepInfo").textContent = `${rows.length} point`;
  }

  renderChart(rows);

  $("logBody").innerHTML = rows.map((r) => `
    <tr>
      <td>${r.date}</td>
      <td class="mono">${fmtRa(r.ra)}</td>
      <td class="mono">${fmtDec(r.dec)}</td>
      <td class="mono">${r.raH.toFixed(4)}h / ${r.decD.toFixed(4)}°</td>
      <td><button type="button" class="del" data-id="${r.id}">Del</button></td>
    </tr>
  `).join("");
}

const ar = {
  active: false,
  stream: null,
  rafId: null,
  lat: null,
  lon: null,
  phoneAz: null,
  phoneAlt: null,
  detectedNorm: null,
  lockedNorm: null
};

function handleOrientation(e) {
  let heading = null;
  if (typeof e.webkitCompassHeading === "number") {
    heading = e.webkitCompassHeading;
  } else if (typeof e.alpha === "number") {
    heading = (360 - e.alpha) % 360;
  }
  if (heading !== null && !Number.isNaN(heading)) ar.phoneAz = heading;

  if (typeof e.beta === "number" && !Number.isNaN(e.beta)) {
    ar.phoneAlt = Math.max(-90, Math.min(90, e.beta - 90));
  }
}

function detectBrightDot(video, canvas) {
  if (video.readyState < 2 || !video.videoWidth) return null;
  const cw = 96, ch = 120;
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, cw, ch);
  const { data } = ctx.getImageData(0, 0, cw, ch);

  const x0 = Math.floor(cw * 0.15), x1 = Math.floor(cw * 0.85);
  const y0 = Math.floor(ch * 0.12), y1 = Math.floor(ch * 0.85);

  let sum = 0, count = 0;
  let bestVal = 0, bestX = 0, bestY = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * cw + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      sum += lum;
      count++;
      if (lum > bestVal) {
        bestVal = lum;
        bestX = x;
        bestY = y;
      }
    }
  }

  const avg = sum / Math.max(1, count);
  if (bestVal < 150 || bestVal - avg < 75) return null;

  let wx = 0, wy = 0, wSum = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const px = bestX + dx, py = bestY + dy;
      if (px < 0 || px >= cw || py < 0 || py >= ch) continue;
      const idx = (py * cw + px) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const w = Math.max(0, lum - avg);
      wx += px * w;
      wy += py * w;
      wSum += w;
    }
  }

  return {
    x: (wSum ? wx / wSum : bestX) / cw,
    y: (wSum ? wy / wSum : bestY) / ch,
    contrast: Math.round(bestVal - avg)
  };
}

function renderArOverlay() {
  const svg = $("arOverlay");
  svg.innerHTML = "";
  const W = 360, H = 440;

  svg.append(svgEl("circle", { cx: W / 2, cy: H / 2, r: 16, fill: "none", stroke: "rgba(255,255,255,0.28)", "stroke-dasharray": "3 3" }));

  const rows = getRows(currentTarget);
  if (!rows.length) {
    $("targetReadout").textContent = `Target: log at least 1 point for ${currentTarget}`;
    return;
  }

  const latest = rows[rows.length - 1];
  let targetSky = null;
  if (ar.lat !== null && ar.lon !== null) {
    targetSky = raDecToAltAz(latest.raH, latest.decD, ar.lat, ar.lon, new Date());
    $("targetReadout").textContent = `${currentTarget} now: Az ${targetSky.az.toFixed(1)}° | Alt ${targetSky.alt.toFixed(1)}°`;
  } else {
    $("targetReadout").textContent = `${currentTarget}: waiting for GPS...`;
  }

  let gap = null;
  if (targetSky && ar.phoneAz !== null && ar.phoneAlt !== null) {
    gap = angularGap(targetSky.az, targetSky.alt, ar.phoneAz, ar.phoneAlt);
    $("phoneReadout").textContent = `Phone: Az ${ar.phoneAz.toFixed(0)}° | Alt ${ar.phoneAlt.toFixed(0)}° | Gap ${gap.toFixed(0)}°`;
  } else {
    $("phoneReadout").textContent = "Phone: move phone gently to wake compass...";
  }

  if (ar.detectedNorm && !ar.lockedNorm) {
    const dx = ar.detectedNorm.x * W;
    const dy = ar.detectedNorm.y * H;
    svg.append(svgEl("circle", { cx: dx, cy: dy, r: 14, fill: "none", stroke: "#f5c542", "stroke-width": 2 }));
    svg.append(svgEl("text", { x: dx, y: dy - 18, "text-anchor": "middle", "font-size": 11, fill: "#f5c542" }, "Bright dot detected"));
  }

  let anchorX = null, anchorY = null, modeLabel = "";

  if (ar.lockedNorm) {
    anchorX = ar.lockedNorm.x * W;
    anchorY = ar.lockedNorm.y * H;
    modeLabel = "Locked to dot";
  } else if (targetSky && ar.phoneAz !== null && ar.phoneAlt !== null && gap !== null && gap <= NEAR_DEG) {
    const dAz = wrapDeltaDeg(targetSky.az, ar.phoneAz);
    const dAlt = targetSky.alt - ar.phoneAlt;
    anchorX = W / 2 + (dAz / FOV_X) * W;
    anchorY = H / 2 - (dAlt / FOV_Y) * H;
    modeLabel = "Compass lock";
  }

  if (anchorX === null && targetSky && ar.phoneAz !== null && ar.phoneAlt !== null) {
    const dAz = wrapDeltaDeg(targetSky.az, ar.phoneAz);
    const dAlt = targetSky.alt - ar.phoneAlt;
    const turn = Math.abs(dAz) > 8 ? (dAz > 0 ? `Turn RIGHT ${Math.round(dAz)}°` : `Turn LEFT ${Math.round(-dAz)}°`) : "";
    const tilt = Math.abs(dAlt) > 8 ? (dAlt > 0 ? `Tilt UP ${Math.round(dAlt)}°` : `Tilt DOWN ${Math.round(-dAlt)}°`) : "";
    $("arHint").textContent = [turn, tilt].filter(Boolean).join(" • ") || "Almost on target...";
    return;
  }

  if (anchorX === null) return;

  $("arHint").textContent = ar.lockedNorm
    ? `${currentTarget} path anchored next to your star. Tap Reset Lock to release.`
    : ar.detectedNorm
      ? `Near ${currentTarget}! Tap "Snap Graph to Dot" to pin it onto the bright dot.`
      : `Near ${currentTarget} (${modeLabel}). Center the bright dot and tap Snap.`;

  const unwrapped = unwrapRa(rows);
  const latestRa = unwrapped[unwrapped.length - 1];
  const latestDec = latest.decD;
  const cosDec = Math.max(0.2, Math.cos(latestDec * DEG));

  const pxPerDeg = 26;
  const cardPts = rows.map((r, i) => {
    const dRaDeg = (unwrapped[i] - latestRa) * 15 * cosDec;
    const dDecDeg = r.decD - latestDec;
    return {
      ...r,
      sx: anchorX - dRaDeg * pxPerDeg,
      sy: anchorY - dDecDeg * pxPerDeg
    };
  });

  const xs = cardPts.map((p) => p.sx);
  const ys = cardPts.map((p) => p.sy);
  const pad = 26;
  const bx = Math.max(8, Math.min(...xs) - pad);
  const by = Math.max(54, Math.min(...ys) - pad);
  const bw = Math.min(W - bx - 8, Math.max(120, Math.max(...xs) - Math.min(...xs) + pad * 2));
  const bh = Math.min(H - by - 46, Math.max(78, Math.max(...ys) - Math.min(...ys) + pad * 2));

  svg.append(svgEl("rect", {
    x: bx, y: by, width: bw, height: bh, rx: 8,
    fill: "rgba(15, 22, 30, 0.72)", stroke: "rgba(245, 197, 66, 0.75)", "stroke-width": 1.2
  }));

  svg.append(svgEl("text", {
    x: bx + 8, y: by + 14, "font-size": 10, fill: "#f5c542", "font-weight": "600"
  }, `${currentTarget} J2000 Track (${modeLabel})`));

  if (cardPts.length > 1) {
    const pathD = cardPts.map((p, i) => `${i ? "L" : "M"}${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(" ");
    svg.append(svgEl("path", { d: pathD, fill: "none", stroke: "#6ec1ff", "stroke-width": 2.2 }));
  }

  cardPts.forEach((p, i) => {
    const isLast = i === cardPts.length - 1;
    svg.append(svgEl("circle", {
      cx: p.sx, cy: p.sy, r: isLast ? 5.5 : 4,
      fill: isLast ? "#ff7a45" : "#6ec1ff", stroke: "#fff", "stroke-width": 1.2
    }));
    svg.append(svgEl("text", {
      x: p.sx + 7, y: p.sy - 5, "font-size": 10, fill: "#f4f1ea"
    }, p.date.slice(5)));
  });
}

function arLoop() {
  if (!ar.active) return;
  if (ar.stream) {
    ar.detectedNorm = detectBrightDot($("camVideo"), $("detectCanvas"));
    $("snapBtn").disabled = !ar.detectedNorm;
  }
  renderArOverlay();
  ar.rafId = requestAnimationFrame(arLoop);
}

async function startAr() {
  ar.active = true;
  ar.lockedNorm = null;
  $("resetSnapBtn").hidden = true;
  $("arToggleBtn").textContent = "Stop Camera AR";
  $("sensorBadge").textContent = "Live";
  $("sensorBadge").classList.add("live");

  if ("geolocation" in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => { ar.lat = pos.coords.latitude; ar.lon = pos.coords.longitude; },
      () => { $("arHint").textContent = "Location blocked — enable GPS permission in Chrome."; },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  window.addEventListener("deviceorientationabsolute", handleOrientation, true);
  window.addEventListener("deviceorientation", handleOrientation, true);

  try {
    ar.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false
    });
    $("camVideo").srcObject = ar.stream;
    await $("camVideo").play();
    $("camVideo").classList.add("ready");
  } catch {
    $("camVideo").classList.remove("ready");
    $("arHint").textContent = "Camera unavailable — open via https:// in Chrome.";
  }

  arLoop();
}

function stopAr() {
  ar.active = false;
  if (ar.rafId) cancelAnimationFrame(ar.rafId);
  if (ar.stream) {
    ar.stream.getTracks().forEach((t) => t.stop());
    ar.stream = null;
  }
  $("camVideo").classList.remove("ready");
  $("camVideo").srcObject = null;
  window.removeEventListener("deviceorientationabsolute", handleOrientation, true);
  window.removeEventListener("deviceorientation", handleOrientation, true);

  $("arToggleBtn").textContent = "Start Camera AR";
  $("sensorBadge").textContent = "Off";
  $("sensorBadge").classList.remove("live");
  $("snapBtn").disabled = true;
  $("resetSnapBtn").hidden = true;
  $("arOverlay").innerHTML = "";
  $("arHint").textContent = "Tap Start Camera AR and aim toward the target.";
}

$("arToggleBtn").addEventListener("click", () => (ar.active ? stopAr() : startAr()));

$("snapBtn").addEventListener("click", () => {
  if (!ar.detectedNorm) return;
  ar.lockedNorm = { x: ar.detectedNorm.x, y: ar.detectedNorm.y };
  $("resetSnapBtn").hidden = false;
});

$("resetSnapBtn").addEventListener("click", () => {
  ar.lockedNorm = null;
  $("resetSnapBtn").hidden = true;
});

$("targetFilter").addEventListener("change", (e) => {
  if (e.target.value === "__custom__") {
    const name = prompt("Enter target name (e.g. Uranus, Comet):");
    if (name && name.trim()) currentTarget = name.trim();
  } else {
    currentTarget = e.target.value;
  }
  ar.lockedNorm = null;
  $("resetSnapBtn").hidden = true;
  render();
});

$("entryForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const decD = Number($("decD").value);
  const decM = Number($("decM").value);
  const decS = Number($("decS").value);
  if (decD === 90 && (decM > 0 || decS > 0)) {
    $("msg").textContent = "Declination cannot go past ±90°.";
    return;
  }

  items.push({
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    target: currentTarget,
    date: $("date").value,
    ra: { h: Number($("raH").value), m: Number($("raM").value), s: Number($("raS").value) },
    dec: { sign: Number($("decSign").value), d: decD, m: decM, s: decS }
  });
  save();
  $("msg").textContent = `Saved ${currentTarget} for ${$("date").value}.`;
  render();
});

$("logBody").addEventListener("click", (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  items = items.filter((x) => x.id !== id);
  if (!items.length) items = [...SEED];
  save();
  render();
});

$("exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(items, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "sky-track-j2000.json";
  a.click();
  URL.revokeObjectURL(a.href);
});

$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed) || !parsed.length) throw new Error();
    items = parsed;
    save();
    $("msg").textContent = `Imported ${items.length} entries.`;
    render();
  } catch {
    $("msg").textContent = "Could not read that JSON file.";
  }
  e.target.value = "";
});

$("date").value = "2026-12-12";
render();
