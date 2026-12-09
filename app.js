const KEY = "sky-track-j2000-v1";
const CUSTOM_VALUE = "__custom__";
const NEAR_DEG = 18;
const PRESETS = ["Saturn", "Jupiter", "Mars", "Venus", "Mercury", "Alderamin"];
const SEED = [{
  id: "seed-saturn-1",
  target: "Saturn",
  date: "2026-12-09",
  ra: { h: 0, m: 31, s: 46.2 },
  dec: { sign: 1, d: 0, m: 39, s: 5.0 }
}];

const $ = (id) => document.getElementById(id);
const raToHours = ({ h, m, s }) => h + m / 60 + s / 3600;
const decToDeg = ({ sign, d, m, s }) => sign * (d + m / 60 + s / 3600);
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const mod = (n, m) => ((n % m) + m) % m;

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
let customTargets = [];
let activeTarget = "Saturn";
let skyActive = false;
let coords = null;
let phoneAim = null;
let orientEvent = null;

const save = () => localStorage.setItem(KEY, JSON.stringify(items));

function allTargets() {
  return [...new Set([...PRESETS, ...customTargets, ...items.map((x) => x.target)])];
}

function targetRows() {
  return items
    .filter((x) => x.target === activeTarget)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({ ...x, raH: raToHours(x.ra), decD: decToDeg(x.dec) }));
}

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

// Convert latest logged RA/Dec into local Azimuth/Altitude for GPS + UTC time.
function raDecToAltAz(raH, decD, latDeg, lonDeg, now = new Date()) {
  const jd = now.getTime() / 86400000 + 2440587.5;
  const gmstDeg = mod(280.46061837 + 360.98564736629 * (jd - 2451545.0), 360);
  const lstDeg = mod(gmstDeg + lonDeg, 360);
  const ha = (lstDeg - raH * 15) * RAD;
  const dec = decD * RAD;
  const lat = latDeg * RAD;

  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const y = -Math.sin(ha) * Math.cos(dec);
  const x = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha);
  const az = mod(Math.atan2(y, x) * DEG, 360);
  return { az, alt: alt * DEG };
}

function angularGapDeg(az1, alt1, az2, alt2) {
  const a1 = alt1 * RAD, a2 = alt2 * RAD, dz = (az1 - az2) * RAD;
  const cosG = Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(dz);
  return Math.acos(Math.max(-1, Math.min(1, cosG))) * DEG;
}

function compassLabel(az) {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(mod(az, 360) / 45) % 8];
}

const fmtRa = ({ h, m, s }) =>
  `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${s.toFixed(1).padStart(4, "0")}s`;

const fmtDec = ({ sign, d, m, s }) =>
  `${sign < 0 ? "-" : "+"}${String(d).padStart(2, "0")}° ${String(m).padStart(2, "0")}' ${s.toFixed(1).padStart(4, "0")}"`;

const fmtRaTick = (h) => `${mod(h, 24).toFixed(2)}h`;

function el(tag, attrs = {}, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

function updateSkyPointer() {
  const panel = $("chartPanel");
  const banner = $("skyBanner");
  if (!skyActive) {
    panel.hidden = false;
    panel.classList.remove("locked");
    banner.hidden = true;
    return;
  }

  const rows = targetRows();
  if (!rows.length) {
    $("skyStatus").textContent = "No points";
    $("skyReadout").textContent = `Log at least one RA/Dec (J2000) point for ${activeTarget} first.`;
    panel.hidden = false;
    banner.hidden = true;
    return;
  }

  if (!coords) {
    $("skyStatus").textContent = "Waiting for GPS";
    return;
  }

  const latest = rows[rows.length - 1];
  const targetSky = raDecToAltAz(latest.raH, latest.decD, coords.latitude, coords.longitude);

  if (targetSky.alt < 0) {
    $("skyStatus").textContent = "Below horizon";
    $("skyReadout").textContent =
      `${activeTarget} is around Az ${targetSky.az.toFixed(0)}° (${compassLabel(targetSky.az)}), Alt ${targetSky.alt.toFixed(0)}° (below horizon).`;
    panel.hidden = true;
    panel.classList.remove("locked");
    banner.hidden = true;
    return;
  }

  if (!phoneAim) {
    $("skyStatus").textContent = "Waiting for compass";
    $("skyReadout").textContent =
      `${activeTarget} should be near Az ${targetSky.az.toFixed(0)}° (${compassLabel(targetSky.az)}), Alt ${targetSky.alt.toFixed(0)}°. Tilt phone up.`;
    panel.hidden = true;
    banner.hidden = true;
    return;
  }

  const gap = angularGapDeg(phoneAim.az, phoneAim.alt, targetSky.az, targetSky.alt);
  const near = gap <= NEAR_DEG;

  $("aimReadout").textContent = `Gap ${gap.toFixed(0)}°`;
  $("skyReadout").textContent =
    `Target: Az ${targetSky.az.toFixed(0)}° (${compassLabel(targetSky.az)}), Alt ${targetSky.alt.toFixed(0)}° | ` +
    `Phone: Az ${phoneAim.az.toFixed(0)}°, Alt ${phoneAim.alt.toFixed(0)}°`;

  if (near) {
    $("skyStatus").textContent = `Near ${activeTarget}`;
    panel.hidden = false;
    panel.classList.add("locked");
    banner.hidden = false;
    banner.textContent = `Within ${gap.toFixed(0)}° of ${activeTarget} — showing its logged track.`;
  } else {
    $("skyStatus").textContent = "Keep aiming";
    panel.hidden = true;
    panel.classList.remove("locked");
    banner.hidden = true;
  }
}

function handleOrientation(e) {
  if (!skyActive) return;
  const heading = typeof e.webkitCompassHeading === "number"
    ? e.webkitCompassHeading
    : (typeof e.alpha === "number" ? mod(360 - e.alpha, 360) : null);
  if (heading === null || typeof e.beta !== "number") return;

  // Upright phone held toward the sky: beta ~90° is near horizon, higher tilts up.
  const alt = Math.max(-90, Math.min(90, e.beta - 90));
  phoneAim = { az: heading, alt };
  updateSkyPointer();
}

function startSkyPointer() {
  if (!navigator.geolocation) {
    $("skyStatus").textContent = "No GPS";
    $("skyReadout").textContent = "This browser does not support geolocation.";
    return;
  }

  skyActive = true;
  $("skyBtn").textContent = "Stop Sky Pointer";
  $("skyStatus").textContent = "Starting...";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      coords = pos.coords;
      updateSkyPointer();
    },
    () => {
      $("skyStatus").textContent = "GPS blocked";
      $("skyReadout").textContent = "Allow location permission (requires HTTPS or localhost).";
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );

  orientEvent = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
  window.addEventListener(orientEvent, handleOrientation);
  updateSkyPointer();
}

function stopSkyPointer() {
  skyActive = false;
  if (orientEvent) window.removeEventListener(orientEvent, handleOrientation);
  $("skyBtn").textContent = "Start Sky Pointer";
  $("skyStatus").textContent = "Sensors off";
  $("aimReadout").textContent = "";
  $("skyReadout").textContent = "Uses GPS + current time + Android compass. Works without camera.";
  updateSkyPointer();
}

function renderTargets() {
  const sel = $("targetSelect");
  const names = allTargets();
  if (!names.includes(activeTarget)) activeTarget = names[0];
  sel.innerHTML = [
    ...names.map((n) => `<option value="${n}">${n}</option>`),
    `<option value="${CUSTOM_VALUE}">+ Custom target...</option>`
  ].join("");
  sel.value = activeTarget;
  $("addBtn").textContent = `Add to ${activeTarget}`;
}

function renderChart(rows) {
  const svg = $("chart");
  svg.innerHTML = "";
  const W = 640, H = 380, P = { l: 58, r: 24, t: 22, b: 44 };
  const pw = W - P.l - P.r, ph = H - P.t - P.b;

  svg.append(el("rect", { x: P.l, y: P.t, width: pw, height: ph, fill: "none", stroke: "#b8b0a0" }));
  svg.append(el("text", { x: P.l + pw / 2, y: H - 5, "text-anchor": "middle", "font-size": 11, fill: "#1e242b" }, "RA J2000 (higher -> lower)"));

  if (!rows.length) {
    svg.append(el("text", {
      x: P.l + pw / 2, y: P.t + ph / 2,
      "text-anchor": "middle", "font-size": 13, fill: "#5c6670"
    }, `No points logged for ${activeTarget} yet.`));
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
    const raVal = raMax - f * (raMax - raMin);
    const x = P.l + f * pw;
    svg.append(el("line", { x1: x, y1: P.t, x2: x, y2: P.t + ph, stroke: "#ece7dc" }));
    svg.append(el("text", { x, y: H - 22, "text-anchor": "middle", "font-size": 11, fill: "#5c6670" }, fmtRaTick(raVal)));

    const decVal = decMax - f * (decMax - decMin);
    const y = P.t + f * ph;
    svg.append(el("line", { x1: P.l, y1: y, x2: P.l + pw, y2: y, stroke: "#ece7dc" }));
    svg.append(el("text", { x: P.l - 8, y: y + 4, "text-anchor": "end", "font-size": 11, fill: "#5c6670" }, `${decVal.toFixed(2)}°`));
  }

  if (pts.length > 1) {
    const d = pts.map((p, i) => `${i ? "L" : "M"}${xOf(p.plotRa).toFixed(1)},${yOf(p.decD).toFixed(1)}`).join(" ");
    svg.append(el("path", { d, fill: "none", stroke: "#244c66", "stroke-width": 2 }));
  }

  pts.forEach((p, i) => {
    const cx = xOf(p.plotRa), cy = yOf(p.decD);
    const dot = el("circle", {
      cx, cy, r: i === pts.length - 1 ? 6 : 5,
      fill: i === pts.length - 1 ? "#b4532a" : "#244c66",
      stroke: "#fff", "stroke-width": 1.5, style: "cursor:pointer"
    });
    dot.addEventListener("click", () => {
      $("selected").textContent = `${p.date} | ${fmtRa(p.ra)} (${p.raH.toFixed(4)}h) | ${fmtDec(p.dec)} (${p.decD.toFixed(4)}°)`;
    });
    svg.append(dot);
    svg.append(el("text", { x: cx + 8, y: cy - 6, "font-size": 11, fill: "#1e242b" }, p.date.slice(5)));
  });
}

function render() {
  renderTargets();
  $("chartTitle").textContent = `${activeTarget} (J2000)`;
  const rows = targetRows();

  if (rows.length >= 2) {
    const a = rows[rows.length - 2], b = rows[rows.length - 1];
    let dRa = b.raH - a.raH;
    if (dRa > 12) dRa -= 24;
    if (dRa < -12) dRa += 24;
    const dDec = b.decD - a.decD;
    $("stepInfo").textContent = `Last step: ${dRa >= 0 ? "+" : ""}${dRa.toFixed(4)}h, ${dDec >= 0 ? "+" : ""}${dDec.toFixed(3)}°`;
  } else {
    $("stepInfo").textContent = `${rows.length} ${rows.length === 1 ? "point" : "points"}`;
  }

  renderChart(rows);
  $("selected").textContent = rows.length ? "Tap a dot to inspect it." : "";

  $("logBody").innerHTML = rows.map((r) => `
    <tr>
      <td>${r.date}</td>
      <td class="mono">${fmtRa(r.ra)}</td>
      <td class="mono">${fmtDec(r.dec)}</td>
      <td class="mono">${r.raH.toFixed(4)}h / ${r.decD.toFixed(4)}°</td>
      <td><button type="button" class="del" data-id="${r.id}">Del</button></td>
    </tr>
  `).join("");

  updateSkyPointer();
}

function addCustomTarget() {
  const name = $("customName").value.trim();
  if (!name) {
    $("msg").textContent = "Type a target name first.";
    return;
  }
  if (!customTargets.includes(name)) customTargets.push(name);
  activeTarget = name;
  $("customName").value = "";
  $("customRow").hidden = true;
  $("msg").textContent = `Switched to ${name}.`;
  render();
}

$("skyBtn").addEventListener("click", () => (skyActive ? stopSkyPointer() : startSkyPointer()));

$("targetSelect").addEventListener("change", (e) => {
  if (e.target.value === CUSTOM_VALUE) {
    $("customRow").hidden = false;
    $("customName").focus();
    return;
  }
  $("customRow").hidden = true;
  activeTarget = e.target.value;
  render();
});

$("useCustomBtn").addEventListener("click", addCustomTarget);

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
    target: activeTarget,
    date: $("date").value,
    ra: { h: Number($("raH").value), m: Number($("raM").value), s: Number($("raS").value) },
    dec: { sign: Number($("decSign").value), d: decD, m: decM, s: decS }
  });
  save();
  $("msg").textContent = `Saved ${activeTarget} for ${$("date").value}.`;
  render();
});

$("logBody").addEventListener("click", (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  items = items.filter((x) => x.id !== id);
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

$("date").value = "2026-12-09";
render();
