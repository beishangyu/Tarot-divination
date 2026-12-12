/* 交互式浏览器回归测试：用 CDP 驱动真实 Chrome，跑通三个模块的完整流程。 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8123;
const DEBUG_PORT = 9333;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8"
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ---------- 静态服务器 ---------- */

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    const rel = url === "/" ? "index.html" : url.replace(/^\/+/, "");
    const filePath = path.join(ROOT, rel);
    if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

/* ---------- CDP 客户端 ---------- */

async function connect(targetUrl) {
  let targets = [];
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch("http://127.0.0.1:" + DEBUG_PORT + "/json/list");
      targets = await res.json();
      if (targets.some((t) => t.type === "page" && t.webSocketDebuggerUrl)) {
        break;
      }
    } catch (error) {
      /* 等待 Chrome 启动 */
    }
    await sleep(250);
  }
  const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  if (!page) {
    throw new Error("未找到可用的 CDP 页面目标");
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        reject(new Error(msg.error.message));
      } else {
        resolve(msg.result);
      }
    }
  });

  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: targetUrl });
  await sleep(1200);

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression: "(function(){" + expression + "})()",
      returnByValue: true,
      awaitPromise: true
    });
    if (result.exceptionDetails) {
      throw new Error("页面异常：" + (result.exceptionDetails.exception
        ? result.exceptionDetails.exception.description
        : result.exceptionDetails.text));
    }
    return result.result.value;
  }

  return { evaluate, close: () => ws.close() };
}

/* ---------- 断言 ---------- */

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || "" });
  console.log((ok ? "  ok    " : "  FAIL  ") + name + (detail ? "  → " + detail : ""));
}

/* ---------- 场景 ---------- */

const scenarios = [
  {
    name: "总界面与模块入口",
    async run(page) {
      check("总界面默认显示",
        await page.evaluate("return !document.getElementById('view-hub').hidden && document.getElementById('view-welcome').hidden;"));
      check("总界面包含三个模块入口",
        await page.evaluate("return document.querySelectorAll('#view-hub .home-module-card').length === 3;"));
      check("星空背景启用慢速闪烁与漂移",
        await page.evaluate(`
          var star = document.querySelector('.star-field');
          var before = getComputedStyle(star, '::before');
          var after = getComputedStyle(star, '::after');
          return before.animationName.indexOf('starTwinkle') > -1 &&
            before.animationName.indexOf('starDrift') > -1 &&
            after.animationName.indexOf('starTwinkleAlt') > -1;`));
      check("总界面模块卡片启用玻璃模糊",
        await page.evaluate(`
          var card = document.querySelector('#view-hub .home-module-card');
          var style = getComputedStyle(card);
          var filter = style.backdropFilter || style.webkitBackdropFilter || '';
          return filter.indexOf('blur') > -1;`));
      check("塔罗预览不再占据总界面",
        await page.evaluate("return !!document.querySelector('#view-hub') && !document.querySelector('#view-welcome .home-modules') && !document.querySelector('#view-hub .preview-deck');"));

      await page.evaluate("document.querySelector('#view-hub .home-module-card[data-module=\"tarot\"]').click(); return true;");
      await sleep(180);
      check("点击塔罗入口进入塔罗首屏",
        await page.evaluate("return document.getElementById('view-hub').hidden && !document.getElementById('view-welcome').hidden;"));

      await page.evaluate("document.getElementById('brand-home').click(); return true;");
      await sleep(180);
      check("品牌按钮返回总界面",
        await page.evaluate("return !document.getElementById('view-hub').hidden && document.getElementById('view-welcome').hidden;"));

      await page.evaluate("document.querySelector('.module-tab[data-module=\"liuren\"]').click(); return true;");
      await sleep(180);
      check("顶部模块标签可切换小六壬",
        await page.evaluate("return document.getElementById('view-hub').hidden && !document.getElementById('view-liuren').hidden;"));

      await page.evaluate("document.getElementById('brand-home').click(); return true;");
      await sleep(180);
      check("总界面不保留模块高亮",
        await page.evaluate("return document.querySelectorAll('.module-tab.is-active, .home-module-card.is-selected').length === 0;"));
    }
  },
  {
    name: "塔罗牌占卜",
    async run(page) {
      await page.evaluate("window.ExtraDivination.showHome(); return true;");
      await sleep(100);
      await page.evaluate("document.querySelector('#view-hub .home-module-card[data-module=\"tarot\"]').click(); return true;");
      await sleep(150);
      await page.evaluate("document.getElementById('start-reading').click(); return true;");
      await sleep(150);
      check("塔罗进入提问步骤",
        await page.evaluate("return !document.getElementById('view-question').hidden;"));
      check("塔罗提问选项启用玻璃模糊",
        await page.evaluate(`
          var style = getComputedStyle(document.querySelector('#view-question .choice-option'));
          var filter = style.backdropFilter || style.webkitBackdropFilter || '';
          return filter.indexOf('blur') > -1;`));

      await page.evaluate(`
        var input = document.getElementById('question-input');
        input.value = '我该如何理解当前的工作机会？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-question-type="career"]').click();
        document.getElementById('question-next').click();
        return true;`);
      await sleep(150);
      check("塔罗解读按事业类型取用细分文案",
        await page.evaluate(`
          var types = ['career', 'love', 'wealth', 'study', 'social', 'general'];
          var prefixes = {
            career: '放到事业上看',
            love: '放到感情上看',
            wealth: '放到财务上看',
            study: '放到学业上看',
            social: '放到人际上看',
            general: '从整体来看'
          };
          var readings = types.map(function (type) {
            return window.TarotApp.domainReadingFor('major-0', false, type);
          });
          var unique = readings.filter(function (text, index) {
            return readings.indexOf(text) === index;
          });
          return readings.every(function (text, index) {
            return text.indexOf(prefixes[types[index]]) > -1 && text.indexOf('新的开始') > -1;
          }) && unique.length === types.length;`));
      check("塔罗进入牌阵步骤",
        await page.evaluate("return !document.getElementById('view-spread').hidden;"));
      check("塔罗牌阵选项启用玻璃模糊",
        await page.evaluate(`
          var style = getComputedStyle(document.querySelector('#view-spread .spread-option'));
          var filter = style.backdropFilter || style.webkitBackdropFilter || '';
          return filter.indexOf('blur') > -1;`));

      await page.evaluate("document.getElementById('spread-next').click(); return true;");
      await sleep(150);
      check("塔罗进入洗牌步骤",
        await page.evaluate("return !document.getElementById('view-ritual').hidden;"));

      await page.evaluate("document.getElementById('shuffle-button').click(); return true;");
      await sleep(1200);
      await page.evaluate("document.getElementById('cut-button').click(); return true;");
      await sleep(1200);
      await page.evaluate("document.getElementById('merge-deck-button').click(); return true;");
      await sleep(1200);
      await page.evaluate("document.getElementById('to-draw-button').click(); return true;");
      await sleep(120);
      check("塔罗抽牌前显示静心层",
        await page.evaluate(`
          var overlay = document.getElementById('ritual-pause');
          var title = document.getElementById('ritual-pause-title');
          return !overlay.hidden && overlay.classList.contains('is-visible') &&
            title.textContent.indexOf('深呼吸，在心中默念你的问题') > -1;`));
      check("静心层从 3 开始倒计时",
        await page.evaluate("return document.getElementById('ritual-pause-count').textContent === '3';"));
      await sleep(3300);
      check("静心层 3 秒后关闭",
        await page.evaluate("var overlay = document.getElementById('ritual-pause'); return overlay.hidden && !overlay.classList.contains('is-visible');"));
      check("塔罗扇形牌阵已展开",
        await page.evaluate("return document.querySelectorAll('#fan-deck [data-fan-index]').length > 0;"));
      check("塔罗扇形牌阵适配单屏宽度",
        await page.evaluate(`
          var cards = document.querySelectorAll('#fan-deck [data-fan-index]');
          var first = cards[0].getBoundingClientRect();
          var last = cards[cards.length - 1].getBoundingClientRect();
          return first.left >= -1 && last.right <= window.innerWidth + 1 &&
            document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;`));

      await page.evaluate(`
        var card = document.querySelector('#fan-deck [data-fan-index]');
        card.click();
        return true;`);
      await sleep(1200);
      await page.evaluate("document.getElementById('start-reveal').click(); return true;");
      await sleep(300);
      await page.evaluate(`
        var card = document.querySelector('#draw-grid [data-card-index]');
        card.click();
        return true;`);
      await sleep(1600);
      check("塔罗翻牌完成",
        await page.evaluate("return !document.getElementById('reading-cta').hidden;"));
      check("塔罗牌面贴图已载入",
        await page.evaluate(`
          var img = document.querySelector('#draw-grid .card-art');
          return !!img && img.complete && img.naturalWidth > 0 &&
            img.getAttribute('src').indexOf('cards/') === 0;`));
      await page.evaluate("document.getElementById('reading-cta').click(); return true;");
      await sleep(400);
      check("塔罗解读已生成",
        await page.evaluate("return document.getElementById('reading-cards').children.length > 0;"));
      check("塔罗牌面解读使用所选事业文案",
        await page.evaluate("var p = document.querySelector('#reading-cards .reading-content > p'); return !!p && p.textContent.indexOf('放到事业上看') > -1 && p.textContent.indexOf('工作目标') > -1;"));
      check("塔罗综合解读启用打字机",
        await page.evaluate("return !!document.querySelector('.summary-panel .typewriter-skip');"));
      await page.evaluate(`
        var skip = document.querySelector('.summary-panel .typewriter-skip');
        if (skip) { skip.click(); }
        return true;`);
      await sleep(120);
      check("塔罗跳过打字后全文显示",
        await page.evaluate("var s = document.getElementById('reading-summary'); return s.textContent.length > 120 && !document.querySelector('.summary-panel .typewriter-skip');"));

      await page.evaluate(`
        var s = document.getElementById('reading-summary');
        s.innerHTML = '<p>重新生成的第一段解读，用来确认打字机可以再次接管这段文字内容。</p><p>重新生成的第二段解读，同样应当逐字显示出来。</p>';
        return true;`);
      await sleep(240);
      check("塔罗重新生成解读后打字机再次接管",
        await page.evaluate("var s = document.getElementById('reading-summary'); return s.querySelectorAll('p.is-typing').length > 0 && document.querySelectorAll('.summary-panel .typewriter-skip').length === 1;"));
      await page.evaluate(`
        var skip = document.querySelector('.summary-panel .typewriter-skip');
        if (skip) { skip.click(); }
        return true;`);
      await sleep(140);
      check("塔罗二次跳过打字无重复按钮",
        await page.evaluate("var s = document.getElementById('reading-summary'); return !document.querySelector('.summary-panel .typewriter-skip') && s.textContent.indexOf('重新生成的第一段解读') > -1;"));

      await page.evaluate("document.getElementById('tarot-poster').click(); return true;");
      await sleep(200);
      check("塔罗可生成分享海报",
        await page.evaluate("return document.getElementById('poster-dialog').hasAttribute('open');"));
      const expectedDpr = await page.evaluate("return Math.max(2, Math.min(3, window.devicePixelRatio || 1));");
      const posterMetrics = await page.evaluate("return window.PosterKit.getMetrics();");
      check("海报画布按设备像素比放大",
        !!posterMetrics && posterMetrics.dpr === expectedDpr &&
        posterMetrics.width === Math.round(540 * expectedDpr) &&
        posterMetrics.height === Math.round(720 * expectedDpr),
        posterMetrics ? posterMetrics.width + " × " + posterMetrics.height + " @x" + posterMetrics.dpr : "无数据");
      check("海报内容已绘制",
        await page.evaluate("return document.getElementById('poster-canvas').toDataURL('image/png').length > 4000;"));
      check("海报可导出 PNG",
        await page.evaluate(`return new Promise(function (resolve) {
          document.getElementById('poster-canvas').toBlob(function (blob) {
            resolve(!!blob && blob.type === 'image/png' && blob.size > 1000);
          }, 'image/png');
        });`));
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(120);
      check("海报弹窗可关闭",
        await page.evaluate("return !document.getElementById('poster-dialog').hasAttribute('open');"));

      await page.evaluate("document.getElementById('save-reading').click(); return true;");
      await sleep(200);
      const stored = await page.evaluate(
        "var raw = localStorage.getItem('stella-tarot-history-v1'); return raw ? JSON.parse(raw) : [];");
      check("塔罗记录已写入 localStorage",
        stored.length === 1 && stored[0].type === "tarot",
        "共 " + stored.length + " 条");
    }
  },
  {
    name: "小六壬占课",
    async run(page) {
      await page.evaluate("window.ExtraDivination.activateModule('liuren'); return true;");
      await sleep(200);
      check("小六壬视图已显示",
        await page.evaluate("return !document.getElementById('view-liuren').hidden;"));
      check("小六壬六宫均具备分类细分文案",
        await page.evaluate(`
          var types = ['career', 'love', 'wealth', 'study', 'social'];
          return window.LIUREN_DATA.palaces.every(function (palace) {
            return types.every(function (type) {
              return typeof palace.areas[type] === 'string' && palace.areas[type].length > 12;
            }) && palace.areas.career !== palace.areas.love;
          });`));

      await page.evaluate(`
        var input = document.getElementById('liuren-question');
        input.value = '这次工作变动是否值得推进？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuren-type="career"]').click();
        document.getElementById('liuren-question-next').click();
        return true;`);
      await sleep(200);
      check("小六壬进入起课方式",
        await page.evaluate("return !document.getElementById('liuren-step-method').hidden;"));

      await page.evaluate(`
        document.querySelector('[data-liuren-method="number"]').click();
        var one = document.getElementById('liuren-number-one');
        var two = document.getElementById('liuren-number-two');
        var three = document.getElementById('liuren-number-three');
        one.value = '8'; one.dispatchEvent(new Event('input', {bubbles:true}));
        two.value = '17'; two.dispatchEvent(new Event('input', {bubbles:true}));
        three.value = '26'; three.dispatchEvent(new Event('input', {bubbles:true}));
        return true;`);
      await sleep(150);
      check("小六壬开始计算按钮已启用",
        await page.evaluate("return !document.getElementById('liuren-calculate').disabled;"));

      await page.evaluate("document.getElementById('liuren-calculate').click(); return true;");
      await sleep(120);
      check("小六壬计算前显示静心层",
        await page.evaluate(`
          var overlay = document.getElementById('ritual-pause');
          return !overlay.hidden && overlay.classList.contains('is-visible') &&
            document.getElementById('ritual-pause-title').textContent.indexOf('深呼吸，在心中默念你的问题') > -1;`));
      await sleep(3300);
      check("小六壬静心结束后进入计算过程",
        await page.evaluate("return document.getElementById('ritual-pause').hidden && !document.getElementById('liuren-step-calculate').hidden;"));
      check("小六壬计算过程已展示",
        await page.evaluate("return document.querySelectorAll('#liuren-calculation-detail .calculation-step').length === 3;"));
      check("小六壬掌诀光点已开始跳动",
        await page.evaluate("return !!document.querySelector('#liuren-wheel .wheel-tracer.is-visible') && !!document.querySelector('#liuren-wheel .palace-node.is-current');"));

      await page.evaluate("document.getElementById('liuren-skip').click(); return true;");
      await sleep(160);
      check("小六壬跳过动画后三宫定格",
        await page.evaluate("return document.querySelectorAll('#liuren-calculation-detail .calculation-step.is-revealed').length === 3 && document.querySelectorAll('#liuren-wheel .palace-node.is-result').length >= 1 && !document.getElementById('liuren-result-button').disabled;"));

      await page.evaluate("document.getElementById('liuren-result-button').click(); return true;");
      await sleep(220);
      check("小六壬三宫解读已生成",
        await page.evaluate("return document.querySelectorAll('#liuren-result .liuren-three-grid .palace-card, #liuren-result .liuren-three-grid > *').length === 3;"));
      check("小六壬每宫解读使用所选事业文案",
        await page.evaluate(`
          var cards = document.querySelectorAll('#liuren-result .liuren-three-card .method-hint');
          return cards.length === 3 && Array.prototype.every.call(cards, function (card) {
            return card.textContent.indexOf('事业视角') > -1;
          });`));
      check("小六壬综合解读启用打字机",
        await page.evaluate("return !!document.querySelector('#liuren-result .typewriter-skip') && !document.querySelector('#liuren-result .typewriter-skip').hidden;"));
      await page.evaluate(`
        var skip = document.querySelector('#liuren-result .typewriter-skip');
        if (skip) { skip.click(); }
        return true;`);
      await sleep(120);
      check("小六壬跳过打字后全文显示",
        await page.evaluate("var b = document.querySelector('#liuren-result [data-typewriter-body]'); return !!b && b.textContent.length > 100 && document.querySelector('#liuren-result .typewriter-skip').hidden;"));

      await page.evaluate("document.getElementById('liuren-poster').click(); return true;");
      await sleep(200);
      check("小六壬可生成分享海报",
        await page.evaluate(`var d = document.getElementById('poster-dialog');
          var c = document.getElementById('poster-canvas');
          return d.hasAttribute('open') && c.width >= 1080 && c.height >= 1440;`));
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(120);

      await page.evaluate("document.getElementById('liuren-save').click(); return true;");
      await sleep(200);
      const stored = await page.evaluate(
        "var raw = localStorage.getItem('stella-tarot-history-v1'); return raw ? JSON.parse(raw) : [];");
      const liuren = stored.filter((r) => r.type === "liuren");
      check("小六壬记录已写入 localStorage",
        liuren.length === 1 && Array.isArray(liuren[0].result.palaces),
        "共 " + stored.length + " 条");

      await page.evaluate("document.getElementById('liuren-restart').click(); return true;");
      await sleep(260);
      check("小六壬重新起课清除打字机与光点残留",
        await page.evaluate("return document.getElementById('liuren-result').innerHTML === '' && document.querySelectorAll('#liuren-result .typewriter-skip').length === 0 && !document.querySelector('#liuren-wheel .wheel-tracer.is-visible') && !document.getElementById('liuren-step-question').hidden;"));
    }
  },
  {
    name: "六爻起卦",
    async run(page) {
      await page.evaluate("window.ExtraDivination.activateModule('liuyao'); return true;");
      await sleep(200);
      check("六爻视图已显示",
        await page.evaluate("return !document.getElementById('view-liuyao').hidden;"));
      check("六十四卦均具备分类细分文案",
        await page.evaluate(`
          var types = ['career', 'love', 'wealth', 'study', 'social'];
          var symbols = { career: '在事业上', love: '在感情上', wealth: '在财运上', study: '在学业上', social: '在人际上' };
          var hexagrams = Object.keys(window.LIUYAO_DATA.hexagrams).map(function (key) {
            return window.LIUYAO_DATA.hexagrams[key];
          });
          return hexagrams.length === 64 && hexagrams.every(function (hexagram) {
            return types.every(function (type) {
              return hexagram.domainReadings[type].indexOf(symbols[type]) > -1;
            }) && hexagram.domainReadings.career !== hexagram.domainReadings.love;
          });`));

      await page.evaluate(`
        var input = document.getElementById('liuyao-question');
        input.value = '面对接下来的项目，我最应该关注什么？';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        document.querySelector('[data-liuyao-type="career"]').click();
        document.getElementById('liuyao-question-next').click();
        return true;`);
      await sleep(200);
      check("六爻进入摇卦步骤",
        await page.evaluate("return !document.getElementById('liuyao-step-cast').hidden;"));

      await page.evaluate("document.getElementById('liuyao-cast-button').click(); return true;");
      await sleep(120);
      check("六爻首次摇卦前显示静心层",
        await page.evaluate(`
          var overlay = document.getElementById('ritual-pause');
          return !overlay.hidden && overlay.classList.contains('is-visible') &&
            document.getElementById('ritual-pause-title').textContent.indexOf('深呼吸，在心中默念你的问题') > -1;`));
      await sleep(3200);
      check("六爻铜钱进入 3D 抛掷",
        await page.evaluate("return document.querySelectorAll('#liuyao-coin-stage .coin-slot').length === 3 && document.getElementById('liuyao-coin-stage').classList.contains('is-tossing');"));
      await sleep(1700);
      check("六爻铜钱落地并生成一爻",
        await page.evaluate("return document.getElementById('liuyao-count').textContent === '1' && document.getElementById('liuyao-coin-stage').classList.contains('is-landed');"));

      await page.evaluate("document.getElementById('liuyao-auto').click(); return true;");
      await sleep(600);
      check("六爻已摇满六爻",
        await page.evaluate("return document.getElementById('liuyao-count').textContent === '6';"));

      await page.evaluate("document.getElementById('liuyao-result-button').click(); return true;");
      await sleep(300);
      check("六爻本卦与变卦已展示",
        await page.evaluate("return document.querySelectorAll('#liuyao-result .hexagram-reading-card').length >= 2;"));
      check("六爻排盘信息默认折叠",
        await page.evaluate(`
          var details = document.querySelector('#liuyao-result .liuyao-chart-details');
          return !!details && !details.open &&
            details.querySelector('summary').textContent.indexOf('查看排盘信息（简）') > -1;`));
      check("简版排盘列出六亲与世应",
        await page.evaluate(`
          var rows = document.querySelectorAll('#liuyao-result .simple-chart-grid .simple-chart-row:not(.simple-chart-head)');
          var marks = Array.prototype.map.call(rows, function (row) {
            return row.querySelector('.simple-chart-mark').textContent.trim();
          });
          var relatives = Array.prototype.map.call(rows, function (row) {
            return row.querySelector('.simple-chart-relative').textContent.trim();
          });
          return rows.length === 6 && relatives.every(function (value) { return value.length > 0; }) &&
            marks.indexOf('世') > -1 && marks.indexOf('应') > -1;`));
      await page.evaluate(`
        document.querySelector('#liuyao-result .liuyao-chart-details > summary').click();
        return true;`);
      await sleep(120);
      check("展开排盘信息后显示完整装卦",
        await page.evaluate(`
          var details = document.querySelector('#liuyao-result .liuyao-chart-details');
          return details.open && document.querySelectorAll('#liuyao-result .chart-card').length === 2;`));
      check("六爻每卦解读使用所选事业文案",
        await page.evaluate(`
          var cards = document.querySelectorAll('#liuyao-result .hexagram-reading-card');
          return cards.length >= 2 && Array.prototype.every.call(cards, function (card) {
            return card.textContent.indexOf('事业解读') > -1 && card.textContent.indexOf('在事业上') > -1;
          });`));
      check("六爻综合解卦启用打字机",
        await page.evaluate("return !!document.querySelector('#liuyao-result .typewriter-skip') && !document.querySelector('#liuyao-result .typewriter-skip').hidden;"));
      await page.evaluate(`
        var skip = document.querySelector('#liuyao-result .typewriter-skip');
        if (skip) { skip.click(); }
        return true;`);
      await sleep(120);
      check("六爻跳过打字后全文显示",
        await page.evaluate("var b = document.querySelector('#liuyao-result [data-typewriter-body]'); return !!b && b.textContent.length > 80 && document.querySelector('#liuyao-result .typewriter-skip').hidden;"));

      await page.evaluate("document.getElementById('liuyao-poster').click(); return true;");
      await sleep(200);
      check("六爻可生成分享海报",
        await page.evaluate(`var d = document.getElementById('poster-dialog');
          var c = document.getElementById('poster-canvas');
          var dpr = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
          return d.hasAttribute('open') && c.width === Math.round(540 * dpr) &&
            c.height === Math.round(720 * dpr);`),
        await page.evaluate(`var c = document.getElementById('poster-canvas');
          return c.width + ' × ' + c.height;`));
      await page.evaluate("document.getElementById('poster-close').click(); return true;");
      await sleep(120);

      check("六亲六神装卦表已生成",
        await page.evaluate("return document.querySelectorAll('#liuyao-result .chart-card').length === 2;"),
        await page.evaluate("return document.querySelectorAll('#liuyao-result .chart-row').length + ' 行';"));

      const chartInfo = await page.evaluate(`
        var rows = Array.from(document.querySelectorAll('#liuyao-result .chart-card:first-child .chart-row:not(.chart-head)'));
        var relatives = rows.map(function (r) { return r.querySelector('.chart-relative').textContent; });
        var spirits = rows.map(function (r) { return r.querySelector('.chart-spirit').textContent; });
        var marks = rows.map(function (r) { return r.querySelector('.chart-mark').textContent; });
        var branches = rows.map(function (r) { return r.querySelector('.chart-branch b').textContent; });
        return { relatives: relatives, spirits: spirits, marks: marks, branches: branches };`);

      const relatives = ["父母", "兄弟", "子孙", "妻财", "官鬼"];
      check("六亲取值合法",
        chartInfo.relatives.length === 6 && chartInfo.relatives.every((r) => relatives.indexOf(r) > -1),
        chartInfo.relatives.join(" "));
      check("六神取值合法",
        chartInfo.spirits.length === 6 &&
        chartInfo.spirits.every((s) => ["青龙", "朱雀", "勾陈", "螣蛇", "白虎", "玄武"].indexOf(s) > -1),
        chartInfo.spirits.join(" "));
      check("世应标记唯一且成对",
        chartInfo.marks.filter((m) => m === "世").length === 1 &&
        chartInfo.marks.filter((m) => m === "应").length === 1,
        chartInfo.marks.join(" "));
      check("纳甲地支已填入",
        chartInfo.branches.length === 6 && chartInfo.branches.every((z) => z.length === 1),
        chartInfo.branches.join(" "));

      await page.evaluate("document.getElementById('liuyao-save').click(); return true;");
      await sleep(200);
      const stored = await page.evaluate(
        "var raw = localStorage.getItem('stella-tarot-history-v1'); return raw ? JSON.parse(raw) : [];");
      const liuyao = stored.filter((r) => r.type === "liuyao");
      check("六爻记录已写入 localStorage",
        liuyao.length === 1 && Array.isArray(liuyao[0].result.lines),
        "共 " + stored.length + " 条");

      await page.evaluate("document.getElementById('liuyao-restart').click(); return true;");
      await sleep(260);
      check("六爻重新起卦清除铜钱与打字机残留",
        await page.evaluate("var stage = document.getElementById('liuyao-coin-stage'); return document.getElementById('liuyao-count').textContent === '0' && !stage.classList.contains('is-tossing') && !stage.classList.contains('is-landed') && document.querySelectorAll('#liuyao-result .typewriter-skip').length === 0;"));
    }
  },
  {
    name: "历史记录面板",
    async run(page) {
      await page.evaluate("document.getElementById('history-open').click(); return true;");
      await sleep(300);
      check("历史面板已打开",
        await page.evaluate("return document.getElementById('history-dialog').hasAttribute('open');"));
      check("历史面板列出三条记录",
        await page.evaluate("return document.querySelectorAll('#history-list .history-item').length === 3;"),
        await page.evaluate("return document.querySelectorAll('#history-list .history-item').length + ' 条';"));

      await page.evaluate(`
        document.querySelector('[data-history-filter="liuyao"]').click();
        return true;`);
      await sleep(200);
      check("按六爻筛选只剩一条",
        await page.evaluate("return document.querySelectorAll('#history-list .history-item').length === 1;"));

      await page.evaluate(`
        document.querySelector('#history-list [data-history-action="view"]').click();
        return true;`);
      await sleep(300);
      check("记录详情可打开",
        await page.evaluate("return document.getElementById('history-detail-content').children.length > 0;"));
      check("六爻历史详情保留装卦表",
        await page.evaluate("return document.querySelectorAll('#history-detail-content .chart-row').length === 14;"),
        await page.evaluate("return document.querySelectorAll('#history-detail-content .chart-row').length + ' 行';"));
    }
  },
  {
    name: "全局错误处理",
    async run(page) {
      await page.evaluate(`
        window.__errorGuardLogs = [];
        window.__originalConsoleError = console.error;
        console.error = function () {
          window.__errorGuardLogs.push(Array.prototype.map.call(arguments, function (arg) {
            if (typeof arg === 'string') { return arg; }
            if (arg && arg.message) { return arg.message; }
            try { return JSON.stringify(arg); } catch (error) { return String(arg); }
          }).join(' '));
          return window.__originalConsoleError.apply(console, arguments);
        };
        return true;`);

      await page.evaluate(`
        window.setTimeout(function () {
          throw new Error('全局错误监听测试');
        }, 0);
        return true;`);
      await sleep(350);
      check("运行时错误弹出云雾提示",
        await page.evaluate(`
          var dialog = document.querySelector('.error-guard-dialog');
          return !!dialog && dialog.hasAttribute('open') &&
            dialog.textContent.indexOf('占卜云雾遮蔽了视线，请刷新重试') > -1;`));
      check("运行时错误已打印到 console",
        await page.evaluate("return window.__errorGuardLogs.some(function (line) { return line.indexOf('全局错误监听测试') > -1; });"));
      check("错误提示出现后页面未白屏",
        await page.evaluate("return document.body.textContent.length > 100 && !!document.querySelector('.error-guard-panel');"));

      await page.evaluate("Promise.reject(new Error('未处理拒绝测试')); return true;");
      await sleep(350);
      check("未处理 Promise 拒绝已打印到 console",
        await page.evaluate("return window.__errorGuardLogs.some(function (line) { return line.indexOf('未处理拒绝测试') > -1; });"));
      check("错误提示框提供刷新按钮",
        await page.evaluate("return !!document.querySelector('[data-error-reload]');"));
      await page.evaluate("document.querySelector('[data-error-dismiss]').click(); return true;");
      await sleep(200);
      check("错误提示框可关闭",
        await page.evaluate("var dialog = document.querySelector('.error-guard-dialog'); return !!dialog && !dialog.hasAttribute('open');"));
      await page.evaluate("if (window.__originalConsoleError) { console.error = window.__originalConsoleError; } return true;");
    }
  }
];

/* ---------- 主流程 ---------- */

(async function main() {
  const server = await startServer();
  const profile = path.join(os.tmpdir(), "opencode", "chrome-e2e-" + Date.now());
  const chrome = spawn(CHROME, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--remote-debugging-port=" + DEBUG_PORT,
    "--user-data-dir=" + profile,
    "--window-size=1280,900",
    "about:blank"
  ], { stdio: "ignore" });

  let page;
  try {
    page = await connect("http://127.0.0.1:" + PORT + "/index.html");
    for (const scenario of scenarios) {
      console.log("\n[" + scenario.name + "]");
      try {
        await scenario.run(page);
      } catch (error) {
        check(scenario.name + " 执行中断", false, error.message);
      }
    }
  } finally {
    if (page) {
      page.close();
    }
    chrome.kill();
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log("\n通过 " + (results.length - failed.length) + " / " + results.length);
  if (failed.length) {
    console.log("失败项：");
    failed.forEach((r) => console.log("  - " + r.name + (r.detail ? " (" + r.detail + ")" : "")));
  }
  process.exit(failed.length ? 1 : 0);
})();
