/* 分享海报：Canvas 绘制、设备像素比高清化、预览与下载。 */
(function () {
  "use strict";

  const LOGICAL_WIDTH = 540;
  const LOGICAL_HEIGHT = 720;
  const MAX_DPR = 3;
  const MIN_DPR = 2;

  const BODY_FONT = '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';
  const DISPLAY_FONT = '"Songti SC", "SimSun", "Noto Serif SC", Georgia, serif';

  const COLOR = {
    text: "#f4efe2",
    muted: "rgba(190, 186, 205, 0.82)",
    faint: "rgba(165, 161, 184, 0.66)",
    gold: "rgba(222, 189, 116, 0.94)",
    goldSoft: "rgba(215, 180, 106, 0.4)",
    line: "rgba(215, 180, 106, 0.16)",
    rowLine: "rgba(255, 255, 255, 0.055)"
  };

  const MODULE_GLYPH = {
    tarot: "✦",
    liuren: "六",
    liuyao: "爻"
  };

  const elements = {
    dialog: null,
    canvas: null,
    hint: null,
    download: null,
    dismiss: null,
    close: null
  };

  let ctx = null;
  let payload = null;
  let metrics = null;
  let bound = false;

  function getDpr() {
    const raw = Number(window.devicePixelRatio) || 1;
    return Math.max(MIN_DPR, Math.min(MAX_DPR, raw));
  }

  function fontString(size, weight, family) {
    return (weight || 400) + " " + size + "px " + (family || BODY_FONT);
  }

  function roundRectPath(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function fillRoundRect(x, y, width, height, radius, fill) {
    roundRectPath(x, y, width, height, radius);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function strokeRoundRect(x, y, width, height, radius, stroke, lineWidth) {
    roundRectPath(x, y, width, height, radius);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1;
    ctx.stroke();
  }

  /* 固定种子的伪随机，保证同一张海报每次生成的星点位置一致。 */
  function seededRandom(seed) {
    let value = seed >>> 0;
    return function () {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function drawBackground() {
    const base = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
    base.addColorStop(0, "#11142b");
    base.addColorStop(0.52, "#0a0d1e");
    base.addColorStop(1, "#05060f");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const warm = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.16, LOGICAL_HEIGHT * 0.08, 0,
      LOGICAL_WIDTH * 0.16, LOGICAL_HEIGHT * 0.08, LOGICAL_WIDTH * 0.8
    );
    warm.addColorStop(0, "rgba(215, 180, 106, 0.16)");
    warm.addColorStop(0.5, "rgba(215, 180, 106, 0.04)");
    warm.addColorStop(1, "rgba(215, 180, 106, 0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const cool = ctx.createRadialGradient(
      LOGICAL_WIDTH * 0.92, LOGICAL_HEIGHT * 0.88, 0,
      LOGICAL_WIDTH * 0.92, LOGICAL_HEIGHT * 0.88, LOGICAL_WIDTH * 0.7
    );
    cool.addColorStop(0, "rgba(105, 91, 182, 0.2)");
    cool.addColorStop(0.6, "rgba(105, 91, 182, 0.05)");
    cool.addColorStop(1, "rgba(105, 91, 182, 0)");
    ctx.fillStyle = cool;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const random = seededRandom(20261212);
    for (let index = 0; index < 118; index += 1) {
      const x = random() * LOGICAL_WIDTH;
      const y = random() * LOGICAL_HEIGHT;
      const radius = 0.4 + random() * 0.9;
      const alpha = 0.06 + random() * 0.32;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, " + alpha.toFixed(3) + ")";
      ctx.fill();
    }
    for (let index = 0; index < 22; index += 1) {
      const x = random() * LOGICAL_WIDTH;
      const y = random() * LOGICAL_HEIGHT;
      const radius = 0.5 + random() * 0.8;
      const alpha = 0.14 + random() * 0.4;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(225, 194, 124, " + alpha.toFixed(3) + ")";
      ctx.fill();
    }
  }

  function drawFrame() {
    strokeRoundRect(18.5, 18.5, LOGICAL_WIDTH - 37, LOGICAL_HEIGHT - 37, 15,
      "rgba(215, 180, 106, 0.34)", 1);
    strokeRoundRect(26.5, 26.5, LOGICAL_WIDTH - 53, LOGICAL_HEIGHT - 53, 11,
      "rgba(215, 180, 106, 0.12)", 1);

    const inset = 26;
    const length = 16;
    const corners = [
      [inset, inset, 1, 1],
      [LOGICAL_WIDTH - inset, inset, -1, 1],
      [inset, LOGICAL_HEIGHT - inset, 1, -1],
      [LOGICAL_WIDTH - inset, LOGICAL_HEIGHT - inset, -1, -1]
    ];
    ctx.strokeStyle = "rgba(222, 189, 116, 0.5)";
    ctx.lineWidth = 1;
    corners.forEach(function (corner) {
      const x = corner[0];
      const y = corner[1];
      ctx.beginPath();
      ctx.moveTo(x + corner[2] * length, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + corner[3] * length);
      ctx.stroke();
    });
  }

  function drawHeader(moduleLabel) {
    ctx.beginPath();
    ctx.arc(46, 56, 14, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(222, 189, 116, 0.46)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = fontString(14, 400, DISPLAY_FONT);
    ctx.fillStyle = COLOR.gold;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✦", 46, 57);

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = fontString(19, 500, DISPLAY_FONT);
    ctx.fillStyle = COLOR.text;
    ctx.fillText("星夜三占", 72, 62);

    ctx.textAlign = "right";
    ctx.font = fontString(12, 500, BODY_FONT);
    ctx.fillStyle = COLOR.gold;
    ctx.fillText(moduleLabel, LOGICAL_WIDTH - 42, 61);

    ctx.textAlign = "left";
    ctx.strokeStyle = "rgba(215, 180, 106, 0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(42, 84.5);
    ctx.lineTo(LOGICAL_WIDTH - 42, 84.5);
    ctx.stroke();
  }

  function drawQuestion(question) {
    ctx.font = fontString(10, 700, BODY_FONT);
    ctx.fillStyle = COLOR.gold;
    ctx.fillText("所 问", 42, 112);

    const text = String(question || "未填写具体问题").replace(/\s+/g, " ").trim();
    ctx.font = fontString(17, 400, BODY_FONT);
    ctx.fillStyle = COLOR.text;
    const lines = wrapText(text, LOGICAL_WIDTH - 84, 2);
    lines.forEach(function (line, index) {
      ctx.fillText(line, 42, 138 + index * 25);
    });
    return 138 + (lines.length - 1) * 25;
  }

  function drawHero(hero) {
    const eyebrow = String(hero.eyebrow || "");
    ctx.font = fontString(10, 600, BODY_FONT);
    ctx.fillStyle = COLOR.faint;
    ctx.fillText(eyebrow, 42, 198);

    const headline = String(hero.headline || "星夜三占");
    const size = fitFontSize(headline, LOGICAL_WIDTH - 190, 38, 24, 500, DISPLAY_FONT);
    ctx.font = fontString(size, 500, DISPLAY_FONT);
    ctx.fillStyle = COLOR.text;
    ctx.fillText(headline, 42, 238);

    const subline = String(hero.subline || "");
    ctx.font = fontString(12.5, 400, BODY_FONT);
    ctx.fillStyle = COLOR.muted;
    const subLines = wrapText(subline, LOGICAL_WIDTH - 190, 1);
    if (subLines.length) {
      ctx.fillText(subLines[0], 42, 264);
    }

    const glyph = MODULE_GLYPH[hero.module] || "✦";
    ctx.font = fontString(40, 500, DISPLAY_FONT);
    ctx.fillStyle = "rgba(215, 180, 106, 0.16)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, LOGICAL_WIDTH - 72, 214);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    ctx.strokeStyle = "rgba(215, 180, 106, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(42, 284.5);
    ctx.lineTo(LOGICAL_WIDTH - 42, 284.5);
    ctx.stroke();
  }

  function drawRows(rows) {
    if (!Array.isArray(rows) || !rows.length) {
      return { startY: 304, endY: 304 };
    }
    const rowHeight = rows.length >= 5 ? 34 : 46;
    const startY = 304;
    rows.forEach(function (row, index) {
      const baseline = startY + index * rowHeight + Math.round(rowHeight / 2) + 5;

      ctx.font = fontString(12, 500, BODY_FONT);
      ctx.fillStyle = COLOR.faint;
      ctx.fillText(String(row.label || ""), 42, baseline);

      const note = String(row.note || "");
      if (note) {
        ctx.font = fontString(12, 600, BODY_FONT);
        ctx.fillStyle = COLOR.gold;
        ctx.textAlign = "right";
        ctx.fillText(note, LOGICAL_WIDTH - 42, baseline);
        ctx.textAlign = "left";
      }

      const valueWidth = LOGICAL_WIDTH - 136 - 42 - (note ? 52 : 0);
      const value = String(row.value || "");
      ctx.font = fontString(17, 500, BODY_FONT);
      ctx.fillStyle = COLOR.text;
      ctx.fillText(truncateText(value, valueWidth), 124, baseline);

      ctx.strokeStyle = COLOR.rowLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const lineY = startY + (index + 1) * rowHeight - 4;
      ctx.moveTo(42, lineY);
      ctx.lineTo(LOGICAL_WIDTH - 42, lineY);
      ctx.stroke();
    });
    return { startY: startY, endY: startY + rows.length * rowHeight };
  }

  function drawSummary(summary, topY) {
    const paragraphs = (Array.isArray(summary) ? summary : [summary])
      .filter(function (item) { return item != null && String(item).trim(); })
      .map(function (item) { return String(item).replace(/\s+/g, " ").trim(); });
    const text = paragraphs.join(" ");

    const panelTop = Math.max(topY + 8, 392);
    const panelBottom = LOGICAL_HEIGHT - 68;
    if (panelBottom - panelTop < 70) {
      return;
    }

    fillRoundRect(30, panelTop, LOGICAL_WIDTH - 60, panelBottom - panelTop, 10,
      "rgba(255, 255, 255, 0.028)");
    strokeRoundRect(30.5, panelTop + 0.5, LOGICAL_WIDTH - 61, panelBottom - panelTop - 1, 10,
      "rgba(215, 180, 106, 0.14)", 1);

    ctx.font = fontString(10, 700, BODY_FONT);
    ctx.fillStyle = COLOR.gold;
    ctx.fillText("综 合 解 读", 48, panelTop + 26);

    if (!text) {
      return;
    }

    const textTop = panelTop + 48;
    const lineHeight = 18;
    const maxLines = Math.max(1, Math.floor((panelBottom - 16 - textTop) / lineHeight));
    ctx.font = fontString(12, 400, BODY_FONT);
    ctx.fillStyle = COLOR.muted;
    const lines = wrapText(text, LOGICAL_WIDTH - 96, maxLines);
    lines.forEach(function (line, index) {
      ctx.fillText(line, 48, textTop + index * lineHeight);
    });
  }

  function drawFooter(moduleLabel, dateText) {
    ctx.strokeStyle = "rgba(215, 180, 106, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(42, 666.5);
    ctx.lineTo(LOGICAL_WIDTH - 42, 666.5);
    ctx.stroke();

    ctx.font = fontString(9.5, 400, BODY_FONT);
    ctx.fillStyle = COLOR.faint;
    ctx.textAlign = "left";
    ctx.fillText("仅供传统文化体验与自我反思", 42, 686);

    ctx.textAlign = "right";
    ctx.fillStyle = COLOR.goldSoft;
    ctx.fillText(dateText + " · " + moduleLabel, LOGICAL_WIDTH - 42, 686);
    ctx.textAlign = "left";
  }

  function fitFontSize(text, maxWidth, startSize, minSize, weight, family) {
    let size = startSize;
    while (size > minSize) {
      ctx.font = fontString(size, weight, family);
      if (ctx.measureText(text).width <= maxWidth) {
        return size;
      }
      size -= 1;
    }
    return minSize;
  }

  function truncateText(text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) {
      return text;
    }
    const chars = Array.from(text);
    let result = "";
    for (let index = 0; index < chars.length; index += 1) {
      if (ctx.measureText(result + chars[index] + "…").width > maxWidth) {
        break;
      }
      result += chars[index];
    }
    return result + "…";
  }

  function wrapText(text, maxWidth, maxLines) {
    const chars = Array.from(String(text == null ? "" : text));
    const lines = [];
    let line = "";
    let truncated = false;

    for (let index = 0; index < chars.length; index += 1) {
      const char = chars[index];
      if (char === "\n") {
        lines.push(line);
        line = "";
        if (lines.length === maxLines) {
          truncated = index < chars.length - 1;
          break;
        }
        continue;
      }
      const candidate = line + char;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = char;
        if (lines.length === maxLines) {
          truncated = index < chars.length - 1;
          break;
        }
      } else {
        line = candidate;
      }
    }

    if (!truncated && line) {
      if (lines.length < maxLines) {
        lines.push(line);
      } else {
        truncated = true;
      }
    }

    if (truncated && lines.length) {
      let last = lines[lines.length - 1];
      while (last.length && ctx.measureText(last + "…").width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[lines.length - 1] = last + "…";
    }
    return lines;
  }

  function formatDate(value) {
    const date = value ? new Date(value) : new Date();
    const safe = isNaN(date.getTime()) ? new Date() : date;
    const year = safe.getFullYear();
    const month = String(safe.getMonth() + 1).padStart(2, "0");
    const day = String(safe.getDate()).padStart(2, "0");
    return year + "." + month + "." + day;
  }

  function render(data) {
    const dpr = getDpr();
    const canvas = elements.canvas;
    canvas.width = Math.round(LOGICAL_WIDTH * dpr);
    canvas.height = Math.round(LOGICAL_HEIGHT * dpr);
    canvas.style.width = "";
    canvas.style.height = "";

    ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    /* 内部像素放大后，把所有逻辑坐标缩放回 540 × 720，绘制代码无需关心 DPR。 */
    ctx.scale(dpr, dpr);
    ctx.textBaseline = "alphabetic";

    drawBackground();
    drawFrame();
    drawHeader(data.moduleLabel || "星夜三占");
    drawQuestion(data.question);
    drawHero(data);
    const rowBounds = drawRows(data.rows);
    drawSummary(data.summary, rowBounds.endY);
    drawFooter(data.moduleLabel || "星夜三占", formatDate(data.date));

    metrics = {
      dpr: dpr,
      width: canvas.width,
      height: canvas.height,
      logicalWidth: LOGICAL_WIDTH,
      logicalHeight: LOGICAL_HEIGHT
    };
    return metrics;
  }

  function ensureElements() {
    elements.dialog = document.getElementById("poster-dialog");
    elements.canvas = document.getElementById("poster-canvas");
    elements.hint = document.getElementById("poster-hint");
    elements.download = document.getElementById("poster-download");
    elements.dismiss = document.getElementById("poster-dismiss");
    elements.close = document.getElementById("poster-close");
    if (!elements.dialog || !elements.canvas) {
      return false;
    }
    if (!bound) {
      bound = true;
      elements.close.addEventListener("click", close);
      elements.dismiss.addEventListener("click", close);
      elements.download.addEventListener("click", download);
      elements.dialog.addEventListener("click", function (event) {
        if (event.target === elements.dialog) {
          close();
        }
      });
    }
    return true;
  }

  function close() {
    if (elements.dialog && elements.dialog.hasAttribute("open")) {
      elements.dialog.close();
    }
  }

  function fileStamp() {
    const now = new Date();
    const pad = function (value) { return String(value).padStart(2, "0"); };
    return now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
      "-" + pad(now.getHours()) + pad(now.getMinutes());
  }

  function download() {
    if (!elements.canvas) {
      return;
    }
    const moduleLabel = payload && payload.moduleLabel ? payload.moduleLabel : "占卜";
    const fileName = "星夜三占-" + moduleLabel + "-" + fileStamp() + ".png";

    if (elements.hint) {
      elements.hint.textContent = "正在生成高清图片…";
    }

    const done = function (href, revoke) {
      const link = document.createElement("a");
      link.href = href;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (revoke) {
        window.setTimeout(function () { URL.revokeObjectURL(href); }, 1500);
      }
      if (elements.hint) {
        elements.hint.textContent = "图片已生成，请查看浏览器下载。";
      }
    };

    if (elements.canvas.toBlob) {
      elements.canvas.toBlob(function (blob) {
        if (!blob) {
          done(elements.canvas.toDataURL("image/png"), false);
          return;
        }
        done(URL.createObjectURL(blob), true);
      }, "image/png");
    } else {
      done(elements.canvas.toDataURL("image/png"), false);
    }
  }

  function open(data) {
    if (!data || !ensureElements()) {
      return null;
    }
    payload = data;
    if (elements.hint) {
      elements.hint.textContent = "海报内部像素已按设备像素比放大，保存后在高清屏上依旧清晰。";
    }
    const result = render(data);
    if (!elements.dialog.hasAttribute("open")) {
      elements.dialog.showModal();
    }
    return result;
  }

  window.PosterKit = {
    open: open,
    close: close,
    getMetrics: function () { return metrics; },
    getDpr: getDpr,
    logicalWidth: LOGICAL_WIDTH,
    logicalHeight: LOGICAL_HEIGHT
  };
})();
