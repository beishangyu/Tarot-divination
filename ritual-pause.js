/* 起卦 / 抽牌前的静心倒计时：固定 3 秒，结束后再执行真正的流程。 */
(function () {
  "use strict";

  const DURATION = 3000;
  const FADE = 240;

  let overlay = null;
  let countEl = null;
  let barEl = null;
  let panel = null;
  let active = false;
  let timerIds = [];
  let lastFocused = null;
  let pendingCallback = null;

  function cache() {
    overlay = document.getElementById("ritual-pause");
    countEl = document.getElementById("ritual-pause-count");
    barEl = document.getElementById("ritual-pause-bar");
    panel = overlay ? overlay.querySelector(".ritual-pause-panel") : null;
  }

  function clearTimers() {
    timerIds.forEach(function (id) {
      window.clearTimeout(id);
    });
    timerIds = [];
  }

  function setCount(value) {
    if (!countEl) {
      return;
    }
    countEl.textContent = String(value);
    countEl.classList.remove("is-tick");
    /* 强制回流，让每次数字变化都能重新播放脉冲动画。 */
    void countEl.offsetWidth;
    countEl.classList.add("is-tick");
  }

  function finish() {
    if (!active) {
      return;
    }
    active = false;
    clearTimers();
    if (overlay) {
      overlay.classList.remove("is-visible");
    }
    document.body.classList.remove("ritual-pause-open");

    const callback = pendingCallback;
    pendingCallback = null;

    window.setTimeout(function () {
      if (overlay) {
        overlay.hidden = true;
      }
      if (lastFocused && typeof lastFocused.focus === "function") {
        try {
          lastFocused.focus({ preventScroll: true });
        } catch (error) {
          /* 忽略焦点恢复失败 */
        }
      }
      lastFocused = null;
      if (typeof callback === "function") {
        callback();
      }
    }, FADE);
  }

  function show(callback) {
    if (active) {
      /* 已在静心中，忽略重复触发，避免叠加倒计时。 */
      return false;
    }
    if (!overlay) {
      cache();
    }
    if (!overlay) {
      if (typeof callback === "function") {
        callback();
      }
      return false;
    }

    active = true;
    pendingCallback = typeof callback === "function" ? callback : null;
    lastFocused = document.activeElement;
    clearTimers();

    overlay.hidden = false;
    setCount(3);

    if (barEl) {
      barEl.style.transition = "none";
      barEl.style.transform = "scaleX(0)";
      /* 强制回流，随后再启动线性进度动画。 */
      void barEl.offsetWidth;
      barEl.style.transition = "transform " + DURATION + "ms linear";
      barEl.style.transform = "scaleX(1)";
    }

    document.body.classList.add("ritual-pause-open");
    void overlay.offsetWidth;
    overlay.classList.add("is-visible");

    if (panel && typeof panel.focus === "function") {
      try {
        panel.focus({ preventScroll: true });
      } catch (error) {
        /* 忽略焦点设置失败 */
      }
    }

    timerIds.push(window.setTimeout(function () {
      setCount(2);
    }, 1000));
    timerIds.push(window.setTimeout(function () {
      setCount(1);
    }, 2000));
    timerIds.push(window.setTimeout(finish, DURATION));

    return true;
  }

  window.RitualPause = {
    show: show,
    duration: DURATION,
    isActive: function () {
      return active;
    }
  };
})();
