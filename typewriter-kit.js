/* 打字机效果：把已经渲染好的段落逐字显示，并提供「跳过打字」按钮。 */
(function () {
  "use strict";

  const controllers = new WeakMap();

  function reducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function createSkipButton(host, before) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-button typewriter-skip";
    button.textContent = "跳过打字";
    if (before && before.parentNode === host) {
      host.insertBefore(button, before);
    } else {
      host.appendChild(button);
    }
    return button;
  }

  /*
   * play(container, options)
   * - container: 包含若干 <p> 的容器，文字会被逐字重新写入。
   * - options.skipButton: 页面上已有的跳过按钮（可选）。
   * - options.skipHost / skipBefore: 没有现成按钮时，自动创建一个并插入。
   * - options.onDone / onSkip: 完成、跳过时的回调。
   */
  function play(container, options) {
    if (!container) {
      return null;
    }
    options = options || {};

    const previous = controllers.get(container);
    if (previous) {
      previous.destroy();
    }

    const paragraphs = Array.from(container.querySelectorAll("p"));
    if (!paragraphs.length) {
      return null;
    }

    const texts = paragraphs.map(function (paragraph) {
      return paragraph.textContent;
    });
    const totalChars = texts.reduce(function (sum, text) {
      return sum + text.length;
    }, 0);
    if (!totalChars) {
      return null;
    }

    let skipButton = options.skipButton || null;
    let ownsButton = false;
    if (!skipButton && options.skipHost) {
      skipButton = createSkipButton(options.skipHost, options.skipBefore);
      ownsButton = true;
    }

    const state = {
      done: false,
      timer: null,
      paragraphIndex: 0,
      charIndex: 0,
      textNode: null
    };

    container.classList.add("is-typewriting");
    container.dataset.typing = "1";
    paragraphs.forEach(function (paragraph) {
      paragraph.textContent = "";
      paragraph.classList.remove("is-typing");
    });

    const baseDelay = reducedMotion()
      ? 0
      : clamp(Math.round(4200 / totalChars), 7, 24);
    const punctuation = "，。；：！？、…—";

    function cleanup() {
      container.classList.remove("is-typewriting");
      delete container.dataset.typing;
      paragraphs.forEach(function (paragraph) {
        paragraph.classList.remove("is-typing");
      });
      if (skipButton) {
        skipButton.hidden = true;
        skipButton.onclick = null;
        if (ownsButton && skipButton.parentNode) {
          skipButton.parentNode.removeChild(skipButton);
        }
      }
      if (controllers.get(container) === controller) {
        controllers.delete(container);
      }
    }

    function finish(silent) {
      if (state.done) {
        return;
      }
      state.done = true;
      window.clearTimeout(state.timer);
      paragraphs.forEach(function (paragraph, index) {
        paragraph.textContent = texts[index];
        paragraph.classList.remove("is-typing");
      });
      cleanup();
      if (!silent && typeof options.onDone === "function") {
        options.onDone();
      }
    }

    function step() {
      if (state.done) {
        return;
      }
      const paragraph = paragraphs[state.paragraphIndex];
      if (!paragraph) {
        finish();
        return;
      }
      const text = texts[state.paragraphIndex];
      if (!state.textNode) {
        state.textNode = document.createTextNode("");
        paragraph.appendChild(state.textNode);
        paragraph.classList.add("is-typing");
      }
      if (state.charIndex < text.length) {
        const character = text.charAt(state.charIndex);
        state.textNode.data += character;
        state.charIndex += 1;
        let delay = baseDelay;
        if (punctuation.indexOf(character) > -1) {
          delay += Math.max(30, baseDelay * 4);
        }
        state.timer = window.setTimeout(step, delay);
        return;
      }
      paragraph.classList.remove("is-typing");
      state.paragraphIndex += 1;
      state.charIndex = 0;
      state.textNode = null;
      if (state.paragraphIndex >= paragraphs.length) {
        finish();
        return;
      }
      state.timer = window.setTimeout(step, reducedMotion() ? 0 : (options.paragraphDelay || 170));
    }

    const controller = {
      skip: function () {
        finish();
      },
      finish: function () {
        finish();
      },
      destroy: function () {
        finish(true);
      },
      matches: function (nodes) {
        return nodes.length === paragraphs.length && nodes.every(function (node, index) {
          return node === paragraphs[index];
        });
      }
    };

    controllers.set(container, controller);

    if (skipButton) {
      skipButton.hidden = false;
      skipButton.onclick = function () {
        controller.skip();
        if (typeof options.onSkip === "function") {
          options.onSkip();
        }
      };
    }

    if (reducedMotion()) {
      finish();
      return controller;
    }

    state.timer = window.setTimeout(step, 40);
    return controller;
  }

  function sameNodes(left, right) {
    return left.length === right.length && left.every(function (node, index) {
      return node === right[index];
    });
  }

  /*
   * watch(container, options)
   * 监听容器内容被重新渲染（例如塔罗每次生成新的综合解读），自动重新播放。
   * 不会改动渲染逻辑，只接管已经写入的 <p> 文本。
   */
  function watch(container, options) {
    if (!container || typeof MutationObserver === "undefined") {
      return null;
    }
    let lastNodes = [];
    const observer = new MutationObserver(function () {
      const active = controllers.get(container);
      const current = Array.from(container.querySelectorAll("p"));
      if (active) {
        if (active.matches(current)) {
          lastNodes = current;
          return;
        }
        active.destroy();
      }
      if (sameNodes(lastNodes, current)) {
        return;
      }
      lastNodes = current;
      if (!current.length) {
        return;
      }
      const hasText = current.some(function (paragraph) {
        return paragraph.textContent.trim().length > 0;
      });
      if (!hasText) {
        return;
      }
      play(container, options);
    });
    observer.observe(container, { childList: true, subtree: true });
    return observer;
  }

  function setupTarot() {
    const container = document.getElementById("reading-summary");
    if (!container) {
      return;
    }
    const panel = container.closest(".summary-panel");
    watch(container, {
      skipHost: panel,
      skipBefore: container,
      paragraphDelay: 160
    });
  }

  function cancel(container) {
    const controller = container ? controllers.get(container) : null;
    if (controller) {
      controller.destroy();
    }
  }

  window.Typewriter = {
    play: play,
    watch: watch,
    cancel: cancel
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupTarot);
  } else {
    setupTarot();
  }
})();
