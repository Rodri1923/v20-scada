let token = null;
let me = null;
const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
// Motor 1LE1 de 4 polos. Placa: 1360 RPM a 50 Hz => deslizamiento nominal (1500-1360)/1500.
const POLES = 4, NOMINAL_RPM = 1360, NOMINAL_A = 0.45;
const SLIP_NOMINAL = (120 * 50 / POLES - NOMINAL_RPM) / (120 * 50 / POLES);
// RPM estimadas: sincrónica menos el deslizamiento, que crece con la carga (corriente).
const rpmOf = (hz, amps) => ((120 * hz) / POLES) * (1 - SLIP_NOMINAL * Math.min(amps / NOMINAL_A, 1));

// ---------- API ----------
async function api(path, body) {
  const r = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token) return location.reload(); // token vencido: volver al login
  if (!r.ok) throw new Error(data.error || r.status);
  return data;
}

async function login() {
  try {
    token = (await api("/api/login", { user: $("user").value, password: $("pass").value })).token;
  } catch (e) { $("err").textContent = e.message; return; }
  me = JSON.parse(atob(token.split(".")[1]));
  $("login").hidden = true; $("app").hidden = false;
  $("whoName").textContent = me.user; $("whoRole").textContent = me.role;
  $("avatar").textContent = me.user[0].toUpperCase();
  $("cfgUser").textContent = me.user; $("cfgRole").textContent = me.role;
  $("cfgExp").textContent = new Date(me.exp * 1000).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit" });
  // el viewer no ve controles ni auditoría
  document.querySelectorAll("[data-role=operator]").forEach((el) => (el.hidden = me.role !== "operator"));
  $("alarmEventsCard").hidden = me.role !== "operator";
  (await api("/api/history")).reverse().forEach((h) => trend.push({ hz: h.frequencyHz, a: h.currentA }));
  refresh(); setInterval(refresh, 1000);
  requestAnimationFrame(spin);
}

async function send(cmd, okMsg) {
  try { await api("/api/command", cmd); $("ctrlErr").textContent = ""; $("ctrlOk").textContent = okMsg ?? "Enviado"; }
  catch (e) { $("ctrlErr").textContent = e.message; $("ctrlOk").textContent = ""; }
  refresh();
}

// ---------- Navegación y tema ----------
const TITLES = { dashboard: "Dashboard", alarmas: "Alarmas", controles: "Controles", auditoria: "Auditoría", config: "Configuración" };
function setView(name) {
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.dataset.view !== name));
  document.querySelectorAll(".nav").forEach((n) => n.classList.toggle("active", n.dataset.nav === name));
  $("viewTitle").textContent = TITLES[name];
  if (name === "dashboard") drawTrend();
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("tgTheme").checked = theme === "dark";
  $("btnTheme").textContent = theme === "dark" ? "☀︎" : "☾";
  try { localStorage.setItem("theme", theme); } catch {}
  drawTrend();
}
const toggleTheme = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

// ---------- Medidor de arco (240°, de las 8 a las 4 en punto) ----------
function makeGauge(svg, { max, unit, decimals, tickEvery, labelEvery, fmt = (v) => v }) {
  const cx = 100, cy = 92, r = 70, START = 150, SWEEP = 240;
  const pt = (deg, rad = r) => [cx + rad * Math.cos((deg * Math.PI) / 180), cy + rad * Math.sin((deg * Math.PI) / 180)];
  const arc = (frac) => {
    const [x0, y0] = pt(START), [x1, y1] = pt(START + SWEEP * frac);
    return `M ${x0} ${y0} A ${r} ${r} 0 ${SWEEP * frac > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const mk = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    svg.appendChild(e); return e;
  };
  mk("path", { d: arc(1), class: "track", fill: "none", "stroke-width": 10, "stroke-linecap": "round" });
  const fill = mk("path", { d: arc(0.001), class: "fill", fill: "none", "stroke-width": 10, "stroke-linecap": "round" });
  for (let v = 0; v <= max + 1e-9; v += tickEvery) {
    const deg = START + SWEEP * (v / max), [x0, y0] = pt(deg, r + 9), [x1, y1] = pt(deg, r + 14);
    mk("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: "tick" });
    if (Math.abs(v / labelEvery - Math.round(v / labelEvery)) < 1e-6) {
      const [tx, ty] = pt(deg, r + 24);
      mk("text", { x: tx, y: ty + 3, class: "tlbl" }, fmt(v));
    }
  }
  const val = mk("text", { x: cx, y: cy + 8, class: "val" });
  mk("text", { x: cx, y: cy + 26, class: "unit" }, unit);
  return (v) => {
    fill.setAttribute("d", arc(Math.min(Math.max(v / max, 0.001), 1)));
    val.textContent = v.toFixed(decimals);
  };
}
const setRpm = makeGauge($("gRpm"), { max: 1500, unit: "RPM", decimals: 0, tickEvery: 250, labelEvery: 500 });
const setA = makeGauge($("gA"), { max: 0.6, unit: "A", decimals: 2, tickEvery: 0.1, labelEvery: 0.2, fmt: (v) => v.toFixed(1) });

// ---------- Barras finas y termómetros ----------
const BARS = [
  { key: "hz", label: "Frecuencia", max: 50, unit: "Hz", dec: 1 },
  { key: "sp", label: "Consigna", max: 50, unit: "Hz", dec: 0 },
  { key: "a", label: "Corriente", max: 0.6, unit: "A", dec: 2 },
  { key: "load", label: "Carga", max: 100, unit: "%", dec: 0 },
];
$("bars").innerHTML = BARS.map((b) => `<div class="bar"><span>${b.label}</span><div class="rail"><i id="bar-${b.key}"></i></div><b id="barv-${b.key}">-</b></div>`).join("");
const THERMOS = BARS.filter((b) => b.key !== "a");
$("thermos").innerHTML = THERMOS.map((b) => `<div class="thermo"><b id="thv-${b.key}">-</b><div class="tube"><i id="th-${b.key}"></i></div><span>${b.label}</span></div>`).join("");
function setLevels(v) {
  for (const b of BARS) {
    const pct = Math.min(100, (v[b.key] / b.max) * 100);
    $("bar-" + b.key).style.width = pct + "%";
    $("barv-" + b.key).textContent = `${v[b.key].toFixed(b.dec)} ${b.unit}`;
    if ($("th-" + b.key)) { $("th-" + b.key).style.height = pct + "%"; $("thv-" + b.key).textContent = v[b.key].toFixed(b.dec); }
  }
}

// ---------- Motor que gira según los Hz ----------
let hz = 0, angle = 0, last = performance.now();
function spin(now) {
  angle = (angle + hz * 7.2 * ((now - last) / 1000)) % 360;
  last = now;
  $("rotor").setAttribute("transform", `rotate(${angle})`);
  requestAnimationFrame(spin);
}

// ---------- Tendencia (colores tomados del tema) ----------
const trend = [];
const MAX_POINTS = 180;
function drawTrend() {
  const c = $("trend");
  if (!c.clientWidth) return; // vista oculta
  const css = getComputedStyle(document.documentElement), g = c.getContext("2d");
  c.width = c.clientWidth; c.height = c.clientHeight;
  const W = c.width, H = c.height, grid = css.getPropertyValue("--track"), muted = css.getPropertyValue("--muted");
  g.font = "11px -apple-system, system-ui, sans-serif"; g.fillStyle = muted; g.strokeStyle = grid; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = 10 + ((H - 28) * i) / 4;
    g.beginPath(); g.moveTo(34, y); g.lineTo(W - 6, y); g.stroke();
    g.fillText(String(50 - i * 12.5), 4, y + 4);
  }
  const line = (key, max, color) => {
    g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath();
    trend.forEach((p, i) => {
      const x = 34 + ((W - 40) * i) / (MAX_POINTS - 1), y = 10 + (H - 28) * (1 - Math.min(p[key] / max, 1));
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
  };
  line("hz", 50, css.getPropertyValue("--accent")); line("a", 0.6, css.getPropertyValue("--warn"));
}

// ---------- Refresco ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmtHours = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min ${s % 60} s`);
const auditRows = (rows) => rows.map((r) =>
  `<tr><td>${esc(r.ts.slice(0, 10))} ${esc(r.ts.slice(11, 19))}</td><td>${esc(r.user)}</td><td>${esc(r.role)}</td><td>${esc(r.action)}</td><td class="${esc(r.result)}">${esc(r.result)}</td><td>${esc(r.detail)}</td></tr>`).join("");

async function refresh() {
  try {
    const { logo, drive, runSeconds, limits } = await api("/api/status");
    hz = drive.frequencyHz;
    setRpm(rpmOf(hz, drive.currentA)); setA(drive.currentA);
    setLevels({ hz, sp: logo.setpointHz, a: drive.currentA, load: Math.min(100, (drive.currentA / 0.45) * 100) });
    const state = logo.emergency ? "Emergencia" : drive.fault ? "Falla" : hz > 0.1 ? "En marcha" : "Detenido";
    $("kpiHz").textContent = `${hz.toFixed(1)} Hz`; $("kpiA").textContent = `${drive.currentA.toFixed(2)} A`;
    $("kpiState").textContent = state; $("kpiHours").textContent = fmtHours(runSeconds);
    $("kpiState").style.color = logo.emergency || drive.fault ? "var(--bad)" : hz > 0.1 ? "var(--good)" : "";
    $("v20Txt").textContent = `${hz.toFixed(1)} Hz`;
    $("lampRun").setAttribute("class", "lamp" + (logo.lights.running ? " run" : ""));
    $("lampFault").setAttribute("class", "lamp" + (logo.lights.fault ? " fault" : ""));
    $("wire1").setAttribute("class", "wire" + (logo.run ? " on" : ""));
    $("wire2").setAttribute("class", "wire" + (hz > 0.1 ? " on" : ""));
    $("vfault").textContent = drive.fault ?? "ninguna";
    $("tgRun").checked = logo.run; $("tgEmerg").checked = logo.emergency;
    $("cfgLimits").textContent = `${limits.minHz}–${limits.maxHz} Hz`;
    trend.push({ hz, a: drive.currentA });
    while (trend.length > MAX_POINTS) trend.shift();
    drawTrend();

    const alarms = [];
    if (logo.emergency) alarms.push("Emergencia enclavada: hacer reset para volver a arrancar");
    if (drive.fault) alarms.push(`Falla del variador ${drive.fault}`);
    $("alarmList").innerHTML = alarms.length
      ? alarms.map((a) => `<div class="alarm"><i></i>${esc(a)}</div>`).join("")
      : '<div class="alarm none"><i></i>Sin alarmas activas</div>';
    $("alarmBadge").hidden = !alarms.length; $("alarmBadge").textContent = alarms.length;
    $("conn").textContent = "en vivo"; $("conn").className = "pill";

    if (me.role === "operator") {
      const rows = await api("/api/audit");
      $("auditFull").innerHTML = "<tr><td><b>Hora</b></td><td><b>Usuario</b></td><td><b>Rol</b></td><td><b>Acción</b></td><td><b>Resultado</b></td><td><b>Detalle</b></td></tr>" + auditRows(rows);
      $("alarmEvents").innerHTML = auditRows(rows.filter((r) => r.result !== "ok").slice(0, 8)) || "<tr><td>Sin eventos</td></tr>";
    }
  } catch (e) { $("conn").textContent = "sin conexión"; $("conn").className = "pill off"; }
}

// ---------- Eventos ----------
$("btnLogin").addEventListener("click", login);
$("pass").addEventListener("keydown", (e) => e.key === "Enter" && login());
$("btnLogout").addEventListener("click", () => location.reload());
document.querySelectorAll("[data-nav]").forEach((n) => n.addEventListener("click", () => setView(n.dataset.nav)));
$("btnTheme").addEventListener("click", toggleTheme);
$("tgTheme").addEventListener("change", toggleTheme);
$("tgRun").addEventListener("change", (e) => send({ type: e.target.checked ? "start" : "stop" }));
$("tgEmerg").addEventListener("change", (e) => send({ type: e.target.checked ? "emergency" : "reset" }));
$("btnReset").addEventListener("click", () => send({ type: "reset" }, "Falla reseteada"));
$("btnSetpoint").addEventListener("click", () => send({ type: "setpoint", hz: Number($("hz").value) }, "Velocidad fijada"));

let saved = null;
try { saved = localStorage.getItem("theme"); } catch {}
setTheme(saved ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
