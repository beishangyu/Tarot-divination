/* 截图工具：驱动 Chrome 走完流程并保存 PNG，用于人工核对视觉效果。 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8124;
const DEBUG_PORT = 9334;

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".webp": "image/webp" };

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]);
    const filePath = path.join(ROOT, rel === "/" ? "index.html" : rel.replace(/^\/+/, ""));
    if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

async function connect(url) {
  let targets = [];
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch("http://127.0.0.1:" + DEBUG_PORT + "/json/list");
      targets = await res.json();
      if (targets.some((t) => t.type === "page" && t.webSocketDebuggerUrl)) break;
    } catch (e) { /* wait */ }
    await sleep(250);
  }
  const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  let id = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    }
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const current = id++;
    pending.set(current, { resolve, reject });
    ws.send(JSON.stringify({ id: current, method, params: params || {} }));
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  await sleep(1200);
  return {
    send: send,
    async evaluate(expression) {
      const r = await send("Runtime.evaluate", { expression: "(function(){" + expression + "})()", returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
      return r.result.value;
    },
    async shot(file) {
      const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(file, Buffer.from(r.data, "base64"));
    },
    close: () => ws.close()
  };
}

(async function main() {
  const target = process.argv[2] || "liuyao";
  const server = await startServer();
  const profile = path.join(os.tmpdir(), "opencode", "chrome-shot-" + Date.now());
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox",
    "--remote-debugging-port=" + DEBUG_PORT, "--user-data-dir=" + profile,
    "--force-device-scale-factor=1", "about:blank"], { stdio: "ignore" });

  let page;
  const outDir = path.join(ROOT, "tools", "screenshots");
  fs.mkdirSync(outDir, { recursive: true });
  try {
    page = await connect("http://127.0.0.1:" + PORT + "/index.html");

    async function savePosterCanvas(name) {
      const dataUrl = await page.evaluate(
        "return document.getElementById('poster-canvas').toDataURL('image/png');");
      fs.writeFileSync(path.join(outDir, name), Buffer.from(dataUrl.split(",")[1], "base64"));
      console.log("已保存 tools/screenshots/" + name);
    }

    if (target === "hub") {
      await page.shot(path.join(outDir, "hub.png"));
      console.log("已保存 tools/screenshots/hub.png");
    }

    if (target === "hub-mobile") {
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(300);
      await page.shot(path.join(outDir, "hub-mobile.png"));
      console.log("已保存 tools/screenshots/hub-mobile.png");
    }

    if (target === "ritual-pause") {
      await page.evaluate("window.RitualPause.show(function () {}); return true;");
      await sleep(1500);
      await page.shot(path.join(outDir, "ritual-pause.png"));
      console.log("已保存 tools/screenshots/ritual-pause.png");
    }

    if (target === "error-guard") {
      await page.evaluate(`
        window.setTimeout(function () {
          throw new Error('截图用全局错误');
        }, 0);
        return true;`);
      await sleep(500);
      await page.shot(path.join(outDir, "error-guard.png"));
      console.log("已保存 tools/screenshots/error-guard.png");
    }

    if (target === "error-guard-mobile") {
      await page.send("Emulation.setDeviceMetricsOverride",
        { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await sleep(300);
      await page.evaluate(`
        window.setTimeout(function () {
          throw new Error('移动端截图用全局错误');
        }, 0);
        return true;`);
      await sleep(500);
      await page.shot(path.join(outDir, "error-guard-mobile.png"));
      console.log("已保存 tools/screenshots/error-guard-mobile.png");
    }

    if (target === "liuyao") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-auto').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(600);
      await page.evaluate(`
        var details = document.querySelector('#liuyao-result .liuyao-chart-details');
        if (details) { details.open = true; }
        var el = document.querySelector('#liuyao-result .chart-pair');
        if (el) { el.scrollIntoView({block:'start'}); }
        return true;`);
      await sleep(400);
      await page.shot(path.join(outDir, "liuyao-chart.png"));
      console.log("已保存 tools/screenshots/liuyao-chart.png");
    }

    if (target === "liuyao-mobile") {
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-auto').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(600);
      await page.evaluate(`
        var details = document.querySelector('#liuyao-result .liuyao-chart-details');
        if (details) { details.open = true; }
        var el = document.querySelector('#liuyao-result .chart-pair');
        if (el) { el.scrollIntoView({block:'start'}); }
        return true;`);
      await sleep(400);
      await page.shot(path.join(outDir, "liuyao-chart-mobile.png"));
      console.log("已保存 tools/screenshots/liuyao-chart-mobile.png");
    }

    if (target === "tarot-welcome" || target === "tarot-welcome-mobile") {
      if (target === "tarot-welcome-mobile") {
        await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      }
      await page.evaluate("document.querySelector('#view-hub .home-module-card[data-module=\"tarot\"]').click(); return true;");
      await sleep(300);
      const name = target === "tarot-welcome-mobile" ? "tarot-welcome-mobile.png" : "tarot-welcome.png";
      await page.shot(path.join(outDir, name));
      console.log("已保存 tools/screenshots/" + name);
    }

    if (target === "tarot-ritual") {
      await page.evaluate(`
        document.getElementById('start-reading').click();
        var input = document.getElementById('question-input');
        input.value = '我该如何调整接下来三个月的生活节奏？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('question-next').click();
        document.getElementById('spread-next').click();
        document.getElementById('ritual-skip').click();
        document.getElementById('shuffle-button').click();
        return true;`);
      await sleep(500);
      await page.shot(path.join(outDir, "tarot-ritual.png"));
      console.log("已保存 tools/screenshots/tarot-ritual.png");
    }

    if (target === "tarot-cut") {
      await page.evaluate(`
        document.getElementById('start-reading').click();
        var input = document.getElementById('question-input');
        input.value = '我该如何调整接下来三个月的生活节奏？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('question-next').click();
        document.getElementById('spread-next').click();
        document.getElementById('ritual-skip').click();
        document.getElementById('shuffle-button').click();
        return true;`);
      await sleep(500);
      await page.evaluate("document.getElementById('cut-button').click(); return true;");
      await sleep(700);
      await page.shot(path.join(outDir, "tarot-cut.png"));
      console.log("已保存 tools/screenshots/tarot-cut.png");
    }

    if (target === "tarot-draw" || target === "tarot-draw-mobile") {
      if (target === "tarot-draw-mobile") {
        await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      }
      await page.evaluate(`
        document.getElementById('start-reading').click();
        var input = document.getElementById('question-input');
        input.value = '我该如何调整接下来三个月的生活节奏？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('question-next').click();
        document.querySelector('[data-spread="timeline"]').click();
        document.getElementById('spread-next').click();
        document.getElementById('ritual-skip').click();
        document.getElementById('shuffle-button').click();
        return true;`);
      await sleep(700);
      await page.evaluate("document.getElementById('cut-button').click(); return true;");
      await sleep(700);
      await page.evaluate("document.querySelector('[data-pile=\"1\"]').click(); return true;");
      await sleep(300);
      await page.evaluate("document.getElementById('merge-deck-button').click(); return true;");
      await sleep(900);
      await page.evaluate("document.getElementById('to-draw-button').click(); return true;");
      await sleep(3400);
      await page.evaluate("document.getElementById('draw-skip').click(); return true;");
      const name = target === "tarot-draw-mobile" ? "tarot-draw-mobile.png" : "tarot-draw.png";
      await page.shot(path.join(outDir, name));
      console.log("已保存 tools/screenshots/" + name);
    }

    if (target === "tarot-summary") {
      await page.evaluate(`
        document.getElementById('start-reading').click();
        var input = document.getElementById('question-input');
        input.value = '我该如何理解当前的工作机会？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-question-type="career"]').click();
        document.getElementById('question-next').click();
        document.getElementById('spread-next').click();
        document.getElementById('shuffle-button').click();
        return true;`);
      await sleep(1300);
      await page.evaluate("document.getElementById('cut-button').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('merge-deck-button').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('to-draw-button').click(); return true;");
      await sleep(3400);
      await page.evaluate("document.querySelector('#fan-deck [data-fan-index]').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('start-reveal').click(); return true;");
      await sleep(350);
      await page.evaluate("document.querySelector('#draw-grid [data-card-index]').click(); return true;");
      await sleep(1700);
      await page.evaluate("document.getElementById('reading-cta').click(); return true;");
      await sleep(800);
      await page.shot(path.join(outDir, "tarot-summary.png"));
      console.log("已保存 tools/screenshots/tarot-summary.png");
    }

    if (target === "liuren") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuren');
        var q = document.getElementById('liuren-question');
        q.value = '这次工作变动是否值得推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuren-type="career"]').click();
        document.getElementById('liuren-question-next').click();
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value='8'; one.dispatchEvent(new Event('input',{bubbles:true}));
        two.value='17'; two.dispatchEvent(new Event('input',{bubbles:true}));
        three.value='26'; three.dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('liuren-calculate').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuren-skip').click(); return true;");
      await sleep(180);
      await page.evaluate("document.getElementById('liuren-result-button').click(); return true;");
      await sleep(900);
      await page.shot(path.join(outDir, "liuren-result.png"));
      console.log("已保存 tools/screenshots/liuren-result.png");
    }

    if (target === "liuren-wheel") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuren');
        var q = document.getElementById('liuren-question');
        q.value = '这次工作变动是否值得推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuren-question-next').click();
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value='8'; one.dispatchEvent(new Event('input',{bubbles:true}));
        two.value='17'; two.dispatchEvent(new Event('input',{bubbles:true}));
        three.value='26'; three.dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('liuren-calculate').click();
        return true;`);
      await sleep(4200);
      await page.shot(path.join(outDir, "liuren-wheel.png"));
      console.log("已保存 tools/screenshots/liuren-wheel.png");
    }

    if (target === "liuren-wheel-final") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuren');
        var q = document.getElementById('liuren-question');
        q.value = '这次工作变动是否值得推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuren-question-next').click();
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value='8'; one.dispatchEvent(new Event('input',{bubbles:true}));
        two.value='17'; two.dispatchEvent(new Event('input',{bubbles:true}));
        three.value='26'; three.dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('liuren-calculate').click();
        return true;`);
      await sleep(7700);
      await page.shot(path.join(outDir, "liuren-wheel-final.png"));
      console.log("已保存 tools/screenshots/liuren-wheel-final.png");
    }

    if (target === "liuyao-coins") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-cast-button').click();
        return true;`);
      await sleep(3800);
      await page.shot(path.join(outDir, "liuyao-coins.png"));
      console.log("已保存 tools/screenshots/liuyao-coins.png");
    }

    if (target === "liuyao-landed") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-cast-button').click();
        return true;`);
      await sleep(4800);
      await page.shot(path.join(outDir, "liuyao-landed.png"));
      console.log("已保存 tools/screenshots/liuyao-landed.png");
    }

    if (target === "liuren-wheel-mobile") {
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuren');
        var q = document.getElementById('liuren-question');
        q.value = '这次工作变动是否值得推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuren-question-next').click();
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value='8'; one.dispatchEvent(new Event('input',{bubbles:true}));
        two.value='17'; two.dispatchEvent(new Event('input',{bubbles:true}));
        three.value='26'; three.dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('liuren-calculate').click();
        return true;`);
      await sleep(4200);
      await page.shot(path.join(outDir, "liuren-wheel-mobile.png"));
      console.log("已保存 tools/screenshots/liuren-wheel-mobile.png");
    }

    if (target === "liuyao-coins-mobile") {
      await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-cast-button').click();
        return true;`);
      await sleep(3800);
      await page.shot(path.join(outDir, "liuyao-coins-mobile.png"));
      console.log("已保存 tools/screenshots/liuyao-coins-mobile.png");
    }

    if (target === "liuyao-all-char") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        Math.random = function () { return 0.9; };
        document.getElementById('liuyao-cast-button').click();
        return true;`);
      await sleep(4800);
      await page.shot(path.join(outDir, "liuyao-all-char.png"));
      console.log("已保存 tools/screenshots/liuyao-all-char.png");
    }

    if (target === "liuyao-all-back") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.getElementById('liuyao-question-next').click();
        Math.random = function () { return 0.1; };
        document.getElementById('liuyao-cast-button').click();
        return true;`);
      await sleep(4800);
      await page.shot(path.join(outDir, "liuyao-all-back.png"));
      console.log("已保存 tools/screenshots/liuyao-all-back.png");
    }

    if (target === "liuyao-summary") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuyao-type="career"]').click();
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-auto').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(700);
      await page.evaluate(`
        var el = document.querySelector('#liuyao-result .typewriter-section');
        if (el) { el.scrollIntoView({block:'start'}); }
        return true;`);
      await sleep(200);
      await page.shot(path.join(outDir, "liuyao-summary.png"));
      console.log("已保存 tools/screenshots/liuyao-summary.png");
    }

    if (target === "liuyao-detail") {
      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuyao-type="career"]').click();
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-auto').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(700);
      await page.shot(path.join(outDir, "liuyao-detail-closed.png"));
      console.log("已保存 tools/screenshots/liuyao-detail-closed.png");
      await page.evaluate(`
        var details = document.querySelector('#liuyao-result .liuyao-chart-details');
        if (details) { details.open = true; }
        return true;`);
      await sleep(300);
      await page.shot(path.join(outDir, "liuyao-detail-open.png"));
      console.log("已保存 tools/screenshots/liuyao-detail-open.png");
    }
    if (target === "poster") {
      await page.evaluate(`
        document.getElementById('start-reading').click();
        var input = document.getElementById('question-input');
        input.value = '我该如何理解当前的工作机会？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-question-type="career"]').click();
        document.getElementById('question-next').click();
        document.getElementById('spread-next').click();
        document.getElementById('shuffle-button').click();
        return true;`);
      await sleep(1300);
      await page.evaluate("document.getElementById('cut-button').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('merge-deck-button').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('to-draw-button').click(); return true;");
      await sleep(3400);
      await page.evaluate("document.querySelector('#fan-deck [data-fan-index]').click(); return true;");
      await sleep(1300);
      await page.evaluate("document.getElementById('start-reveal').click(); return true;");
      await sleep(350);
      await page.evaluate("document.querySelector('#draw-grid [data-card-index]').click(); return true;");
      await sleep(1700);
      await page.evaluate("document.getElementById('reading-cta').click(); return true;");
      await sleep(700);
      await page.evaluate("document.getElementById('tarot-poster').click(); return true;");
      await sleep(320);
      await page.shot(path.join(outDir, "poster-tarot.png"));
      console.log("已保存 tools/screenshots/poster-tarot.png");
      await savePosterCanvas("poster-tarot-canvas.png");
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(180);

      await page.evaluate(`
        window.ExtraDivination.activateModule('liuren');
        var q = document.getElementById('liuren-question');
        q.value = '这次工作变动是否值得推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuren-type="career"]').click();
        document.getElementById('liuren-question-next').click();
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value='8'; one.dispatchEvent(new Event('input',{bubbles:true}));
        two.value='17'; two.dispatchEvent(new Event('input',{bubbles:true}));
        three.value='26'; three.dispatchEvent(new Event('input',{bubbles:true}));
        document.getElementById('liuren-calculate').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuren-skip').click(); return true;");
      await sleep(180);
      await page.evaluate("document.getElementById('liuren-result-button').click(); return true;");
      await sleep(800);
      await page.evaluate("document.getElementById('liuren-poster').click(); return true;");
      await sleep(320);
      await page.shot(path.join(outDir, "poster-liuren.png"));
      console.log("已保存 tools/screenshots/poster-liuren.png");
      await savePosterCanvas("poster-liuren-canvas.png");
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(180);

      await page.evaluate(`
        window.ExtraDivination.activateModule('liuyao');
        var q = document.getElementById('liuyao-question');
        q.value = '这次合作能否顺利推进？';
        q.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuyao-type="career"]').click();
        document.getElementById('liuyao-question-next').click();
        document.getElementById('liuyao-auto').click();
        return true;`);
      await sleep(3400);
      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(700);
      await page.evaluate("document.getElementById('liuyao-poster').click(); return true;");
      await sleep(320);
      await page.shot(path.join(outDir, "poster-liuyao.png"));
      console.log("已保存 tools/screenshots/poster-liuyao.png");
      await savePosterCanvas("poster-liuyao-canvas.png");
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(180);

      await page.send("Emulation.setDeviceMetricsOverride",
        { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await page.evaluate("window.ExtraDivination.activateModule('tarot'); return true;");
      await sleep(300);
      await page.evaluate("document.getElementById('tarot-poster').click(); return true;");
      await sleep(320);
      await page.shot(path.join(outDir, "poster-mobile.png"));
      console.log("已保存 tools/screenshots/poster-mobile.png");
      const mobileMetrics = await page.evaluate("return window.PosterKit.getMetrics();");
      console.log("移动端画布：" + mobileMetrics.width + " × " + mobileMetrics.height +
        " @x" + mobileMetrics.dpr);
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(180);
    }
  } finally {
    if (page) page.close();
    chrome.kill();
    server.close();
  }
})();
