// Prueba de punta a punta con un navegador real (Chromium headless).
// Si no hay navegador instalado, se saltea: `npx playwright install chromium`.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { chromium, type Browser } from "playwright";
import { createDevices } from "../src/devices/index.js";
import { Store } from "../src/db.js";
import { Auth } from "../src/security/auth.js";
import { createApp } from "../src/gateway.js";

let server: Server, base: string, browser: Browser | null = null, timer: NodeJS.Timeout;

before(async () => {
  const devices = createDevices("sim");
  timer = setInterval(() => devices.sim!.tick(0.2), 200);
  const auth = new Auth([Auth.makeUser("viewer", "viewer", "v"), Auth.makeUser("operator", "operator", "o")], "e2e");
  server = createApp({ devices, store: new Store(), auth }).listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try { browser = await chromium.launch(); } catch { browser = null; }
});
after(async () => { clearInterval(timer); server.close(); await browser?.close(); });

async function entrar(user: string, pass: string) {
  const page = await browser!.newPage({ viewport: { width: 1200, height: 900 } });
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  await page.goto(base);
  await page.fill("#user", user);
  await page.fill("#pass", pass);
  await page.click("#btnLogin");
  return { page, errores };
}

const textOf = async (page: import("playwright").Page, sel: string) => (await page.textContent(sel)) ?? "";

test("login incorrecto muestra el error y no entra", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page } = await entrar("operator", "mala");
  await page.waitForSelector("#err:not(:empty)");
  assert.equal(await page.isVisible("#app"), false);
  await page.close();
});

test("el operador arranca con el interruptor y ve KPIs, esquema y auditoría", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page, errores } = await entrar("operator", "o");
  await page.waitForSelector("#app:not([hidden])");
  await page.click('[data-nav=controles]');
  await page.fill("#hz", "30");
  await page.click("#btnSetpoint");
  await page.click("#tgRun");
  await page.click('[data-nav=dashboard]');
  await page.waitForFunction(() => document.querySelector("#kpiHz")!.textContent === "30.0 Hz", null, { timeout: 8000 });
  assert.equal(await textOf(page, "#kpiState"), "En marcha");
  assert.equal(await textOf(page, "#gRpm .val"), "850"); // 30 Hz, 4 polos, con deslizamiento
  assert.match((await page.getAttribute("#lampRun", "class")) ?? "", /run/);
  assert.match((await page.getAttribute("#wire2", "class")) ?? "", /on/);
  await page.click('[data-nav=auditoria]');
  assert.match(await textOf(page, "#auditFull"), /start/);
  assert.deepEqual(errores, []);
  await page.close();
});

test("500 Hz queda bloqueado y se muestra el motivo", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page } = await entrar("operator", "o");
  await page.waitForSelector("#app:not([hidden])");
  await page.click('[data-nav=controles]');
  await page.fill("#hz", "500");
  await page.click("#btnSetpoint");
  await page.waitForFunction(() => document.querySelector("#ctrlErr")!.textContent!.includes("fuera de rango"));
  await page.close();
});

test("la emergencia enciende la alarma y el reset la limpia", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page } = await entrar("operator", "o");
  await page.waitForSelector("#app:not([hidden])");
  await page.click('[data-nav=controles]');
  await page.click("#tgEmerg");
  await page.waitForFunction(() => document.querySelector("#kpiState")!.textContent === "Emergencia");
  assert.equal(await page.isVisible("#alarmBadge"), true);
  await page.click('[data-nav=alarmas]');
  assert.match(await textOf(page, "#alarmList"), /Emergencia enclavada/);
  await page.click('[data-nav=controles]');
  await page.click("#tgEmerg");
  await page.waitForFunction(() => document.querySelector("#kpiState")!.textContent === "Detenido");
  await page.close();
});

test("el viewer ve el estado pero no tiene controles ni auditoría", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page } = await entrar("viewer", "v");
  await page.waitForSelector("#app:not([hidden])");
  assert.equal(await page.isVisible("[data-nav=controles]"), false);
  assert.equal(await page.isVisible("[data-nav=auditoria]"), false);
  assert.equal(await page.isVisible("[data-nav=alarmas]"), true);
  assert.equal(await textOf(page, "#whoRole"), "viewer");
  await page.click("[data-nav=alarmas]");
  assert.equal(await page.isVisible("#alarmEventsCard"), false);
  await page.waitForFunction(() => document.querySelector("#kpiState")!.textContent !== "-");
  await page.close();
});

test("el tema claro/oscuro se puede cambiar", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const { page } = await entrar("operator", "o");
  await page.waitForSelector("#app:not([hidden])");
  const antes = await page.getAttribute("html", "data-theme");
  await page.click("#btnTheme");
  assert.notEqual(await page.getAttribute("html", "data-theme"), antes);
  await page.close();
});

test("se ve bien en celular: barra inferior y sin scroll horizontal", async (t) => {
  if (!browser) return t.skip("sin Chromium");
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.fill("#user", "operator"); await page.fill("#pass", "o"); await page.click("#btnLogin");
  await page.waitForSelector("#app:not([hidden])");
  const [scrollW, innerW] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(scrollW <= innerW, `scrollWidth ${scrollW} > ${innerW}`);
  const box = await page.locator(".sidebar").boundingBox();
  assert.ok(box && box.y > 400, "la barra de navegación va abajo");
  await ctx.close();
});
