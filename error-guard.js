/* 全局错误守卫：捕获运行时错误与未处理的 Promise 拒绝，避免页面静默白屏。 */
(function () {
  "use strict";

  var MESSAGE = "占卜云雾遮蔽了视线，请刷新重试";
  var dialog = null;
  var shown = false;
  var rendering = false;
  var pendingShow = false;
  var previousOnError = window.onerror;

  function log(label, detail) {
    try {
      console.error("[星夜三占] " + label, detail);
    } catch (ignored) {
      /* console 不可用时静默失败，至少不能影响错误提示。 */
    }
  }

  function logRuntimeError(message, source, line, column, error) {
    log("脚本运行时错误", message || "未知错误");
    log("出错位置", (source || "未知文件") + ":" + (line || 0) + ":" + (column || 0));
    if (error && error.stack) {
      log("错误堆栈", error.stack);
    } else {
      log("原始错误对象", error);
    }
  }

  function logRejection(reason) {
    log("未处理的 Promise 拒绝", reason);
    if (reason && reason.stack) {
      log("错误堆栈", reason.stack);
    }
  }

  function buildDialog() {
    dialog = document.createElement("dialog");
    dialog.className = "error-guard-dialog";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "error-guard-title");
    dialog.setAttribute("aria-describedby", "error-guard-desc");
    dialog.innerHTML = [
      '<div class="error-guard-panel">',
      '<span class="error-guard-sigil" aria-hidden="true">✦</span>',
      '<p class="error-guard-eyebrow">THE VEIL · 星象暂隐</p>',
      '<h2 class="error-guard-title" id="error-guard-title">' + MESSAGE + "</h2>",
      '<p class="error-guard-desc" id="error-guard-desc">' +
        "页面遇到了一点意外，但你的记录仍保存在本地。刷新后再试一次即可。" +
        "</p>",
      '<div class="error-guard-actions">',
      '<button class="error-guard-button" type="button" data-error-dismiss>稍后再说</button>',
      '<button class="error-guard-button is-primary" type="button" data-error-reload>刷新页面</button>',
      "</div>",
      "</div>"
    ].join("");

    dialog.addEventListener("click", function (event) {
      if (event.target.closest("[data-error-reload]")) {
        window.location.reload();
        return;
      }
      if (event.target.closest("[data-error-dismiss]")) {
        closeDialog();
      }
    });

    return dialog;
  }

  function mountDialog() {
    if (!dialog) {
      buildDialog();
    }
    if (!dialog.isConnected) {
      (document.body || document.documentElement).appendChild(dialog);
    }
  }

  function showDialog() {
    if (shown || rendering) {
      return;
    }
    rendering = true;
    try {
      if (!document.body) {
        if (!pendingShow) {
          pendingShow = true;
          document.addEventListener("DOMContentLoaded", function onReady() {
            pendingShow = false;
            rendering = false;
            showDialog();
          }, { once: true });
        }
        return;
      }

      mountDialog();
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
      shown = true;
      var reloadButton = dialog.querySelector("[data-error-reload]");
      if (reloadButton && typeof reloadButton.focus === "function") {
        reloadButton.focus({ preventScroll: true });
      }
    } catch (error) {
      log("错误提示层渲染失败", error);
    } finally {
      rendering = false;
    }
  }

  function closeDialog() {
    if (!dialog) {
      return;
    }
    try {
      if (typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    } catch (error) {
      log("关闭错误提示层失败", error);
    }
  }

  window.onerror = function (message, source, line, column, error) {
    logRuntimeError(message, source, line, column, error);
    showDialog();
    if (typeof previousOnError === "function") {
      try {
        previousOnError.apply(window, arguments);
      } catch (ignored) {
        /* 不阻塞新的错误提示。 */
      }
    }
    return true;
  };

  window.addEventListener("unhandledrejection", function (event) {
    logRejection(event.reason);
    try {
      event.preventDefault();
    } catch (ignored) {
      /* 部分旧浏览器可能不支持 preventDefault。 */
    }
    showDialog();
  });
})();
