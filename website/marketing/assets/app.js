/* ==========================================================================
   小肥鱼 FatFish · 官网交互
   原生 JS，无依赖：主题、导航、滚动动画、文档目录、反馈表单。
   ========================================================================== */

(() => {
  "use strict";

  const root = document.documentElement;
  const body = document.body;
  const THEME_KEY = "fft-theme";
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  /* ---------- 主题切换 ---------- */
  function syncThemeButtons(theme) {
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      const isDark = theme === "dark";
      button.setAttribute("aria-pressed", String(!isDark));
      button.setAttribute("aria-label", isDark ? "切换到浅色主题" : "切换到深色主题");
      button.setAttribute("title", isDark ? "切换到浅色主题" : "切换到深色主题");
    });
  }

  function applyTheme(theme, persist) {
    const next = theme === "light" ? "light" : "dark";
    root.dataset.theme = next;
    if (themeMeta) {
      themeMeta.setAttribute("content", next === "light" ? "#f4f8ff" : "#05080f");
    }
    syncThemeButtons(next);
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* localStorage 不可用时仅本次生效 */
      }
    }
  }

  applyTheme(root.dataset.theme || "dark", false);

  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      applyTheme(root.dataset.theme === "dark" ? "light" : "dark", true);
    });
  });

  /* ---------- 顶部导航、进度条、返回顶部 ---------- */
  const header = document.getElementById("siteHeader");
  const progress = document.getElementById("scrollProgress");
  const toTop = document.getElementById("toTop");
  let scrollTicking = false;

  function updateScrollUI() {
    const y = window.scrollY || window.pageYOffset;
    if (header) header.classList.toggle("is-scrolled", y > 18);
    if (toTop) toTop.classList.toggle("is-visible", y > 640);
    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.width = `${max > 0 ? Math.min(100, (y / max) * 100) : 0}%`;
    }
    scrollTicking = false;
  }

  function onScroll() {
    if (!scrollTicking) {
      scrollTicking = true;
      window.requestAnimationFrame(updateScrollUI);
    }
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  updateScrollUI();

  if (toTop) {
    toTop.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  /* ---------- 移动端抽屉 ---------- */
  const drawer = document.getElementById("drawer");
  const drawerBackdrop = document.getElementById("drawerBackdrop");
  const menuToggle = document.getElementById("menuToggle");
  const drawerClose = document.getElementById("drawerClose");
  let lastFocused = null;

  function openDrawer() {
    if (!drawer) return;
    lastFocused = document.activeElement;
    body.classList.add("drawer-open");
    drawer.setAttribute("aria-hidden", "false");
    if (menuToggle) menuToggle.setAttribute("aria-expanded", "true");
    const firstLink = drawer.querySelector("a, button");
    if (firstLink) window.setTimeout(() => firstLink.focus(), 60);
  }

  function closeDrawer() {
    if (!drawer) return;
    body.classList.remove("drawer-open");
    drawer.setAttribute("aria-hidden", "true");
    if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");
    if (lastFocused && typeof lastFocused.focus === "function") {
      lastFocused.focus();
    }
  }

  if (menuToggle) {
    menuToggle.addEventListener("click", () => {
      if (body.classList.contains("drawer-open")) closeDrawer();
      else openDrawer();
    });
  }

  if (drawerClose) drawerClose.addEventListener("click", closeDrawer);
  if (drawerBackdrop) drawerBackdrop.addEventListener("click", closeDrawer);

  if (drawer) {
    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeDrawer);
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && body.classList.contains("drawer-open")) {
      closeDrawer();
    }
  });

  /* ---------- 滚动入场 ---------- */
  const revealElements = document.querySelectorAll(".reveal");

  if ("IntersectionObserver" in window && revealElements.length) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );

    revealElements.forEach((element) => {
      const delay = element.dataset.delay;
      if (delay) element.style.setProperty("--delay", `${delay}ms`);
      revealObserver.observe(element);
    });
  } else {
    revealElements.forEach((element) => element.classList.add("is-visible"));
  }

  /* ---------- 数字滚动 ---------- */
  const counters = document.querySelectorAll("[data-count]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function renderCounter(element, value) {
    const suffix = element.dataset.suffix || "";
    element.textContent = `${value}${suffix}`;
  }

  function animateCounter(element) {
    const target = Number(element.dataset.count || 0);
    if (!Number.isFinite(target) || target <= 0 || reduceMotion) {
      renderCounter(element, target);
      return;
    }

    const duration = 1100;
    const start = performance.now();

    function tick(now) {
      const progressValue = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progressValue, 3);
      renderCounter(element, Math.round(target * eased));
      if (progressValue < 1) window.requestAnimationFrame(tick);
    }

    window.requestAnimationFrame(tick);
  }

  if (counters.length) {
    if ("IntersectionObserver" in window) {
      const counterObserver = new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            animateCounter(entry.target);
            observer.unobserve(entry.target);
          });
        },
        { threshold: 0.5 }
      );
      counters.forEach((counter) => counterObserver.observe(counter));
    } else {
      counters.forEach(animateCounter);
    }
  }

  /* ---------- 文档目录高亮 ---------- */
  const docsLinks = Array.from(document.querySelectorAll('.docs-nav a[href^="#"]'));
  const docsSections = Array.from(document.querySelectorAll(".docs-content > section[id]"));

  if (docsLinks.length && docsSections.length && "IntersectionObserver" in window) {
    const linkById = new Map(
      docsLinks.map((link) => [link.getAttribute("href").slice(1), link])
    );

    const docsObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          docsLinks.forEach((link) => link.classList.remove("is-active"));
          const active = linkById.get(entry.target.id);
          if (active) active.classList.add("is-active");
        });
      },
      { rootMargin: "-18% 0px -68% 0px", threshold: 0 }
    );

    docsSections.forEach((section) => docsObserver.observe(section));
  }

  /* ---------- 更新日志：自动同步 GitHub Releases ---------- */
  const changelog = document.querySelector("[data-changelog]");

  if (changelog) {
    const REPO = "1922708082/FatFish";
    const CACHE_KEY = "fft-releases-cache";
    const statusText = document.querySelector("[data-changelog-status]");
    const versionPill = document.querySelector("[data-latest-version]");

    const escapeHtml = (value) =>
      String(value).replace(
        /[&<>"']/g,
        (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char])
      );

    function renderInline(text) {
      return escapeHtml(text)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(
          /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
          '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
        );
    }

    function renderMarkdown(markdown) {
      const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
      const html = [];
      let list = "";
      let paragraph = [];

      const flushParagraph = () => {
        if (!paragraph.length) return;
        html.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
        paragraph = [];
      };
      const closeList = () => {
        if (!list) return;
        html.push(`</${list}>`);
        list = "";
      };

      lines.forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line) {
          flushParagraph();
          closeList();
          return;
        }

        const heading = line.match(/^(#{1,4})\s+(.+)$/);
        if (heading) {
          flushParagraph();
          closeList();
          const level = Math.min(4, heading[1].length + 1);
          html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
          return;
        }

        const bullet = line.match(/^[-*]\s+(.+)$/);
        if (bullet) {
          flushParagraph();
          if (list !== "ul") {
            closeList();
            html.push("<ul>");
            list = "ul";
          }
          html.push(`<li>${renderInline(bullet[1])}</li>`);
          return;
        }

        const ordered = line.match(/^\d+\.\s+(.+)$/);
        if (ordered) {
          flushParagraph();
          if (list !== "ol") {
            closeList();
            html.push("<ol>");
            list = "ol";
          }
          html.push(`<li>${renderInline(ordered[1])}</li>`);
          return;
        }

        if (/^(-{3,}|\*{3,})$/.test(line)) {
          flushParagraph();
          closeList();
          html.push("<hr>");
          return;
        }

        const quote = line.match(/^>\s+(.+)$/);
        if (quote) {
          flushParagraph();
          closeList();
          html.push(`<blockquote>${renderInline(quote[1])}</blockquote>`);
          return;
        }

        closeList();
        paragraph.push(line);
      });

      flushParagraph();
      closeList();
      return html.join("");
    }

    function formatDate(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      const pad = (number) => String(number).padStart(2, "0");
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    function releaseBody(release) {
      let body = String(release.body || "").replace(/\r\n/g, "\n").trim();
      const firstLine = body.split("\n")[0] || "";
      if (/^#{1,6}\s+/.test(firstLine)) {
        const title = firstLine.replace(/^#{1,6}\s+/, "").toLowerCase();
        const tag = String(release.tag_name || "").toLowerCase().replace(/^v/, "");
        if (title.includes(tag) || title.includes("fatfish") || title.includes("小肥鱼")) {
          body = body.split("\n").slice(1).join("\n").trim();
        }
      }
      return body || "该版本未提供详细说明，可在 GitHub Release 页面查看。";
    }

    function renderReleases(releases) {
      const fragment = document.createDocumentFragment();

      releases.slice(0, 20).forEach((release, index) => {
        const article = document.createElement("article");
        article.className = "timeline-item is-visible";

        const tag = release.prerelease ? "预发布" : index === 0 ? "最新版本" : "历史版本";
        const date = formatDate(release.published_at || release.created_at);
        const rawTag = release.tag_name || release.name || "版本";
        const displayTag = /^v/i.test(rawTag) ? rawTag : `v${rawTag}`;
        const url = release.html_url || `https://github.com/${REPO}/releases`;

        article.innerHTML = [
          '<span class="timeline-dot"></span>',
          '<div class="timeline-card">',
          '<div class="timeline-head">',
          `<h2>${escapeHtml(displayTag)}</h2>`,
          `<span class="tag">${tag}</span>`,
          date ? `<span class="timeline-date">${date}</span>` : "",
          "</div>",
          `<div class="release-body">${renderMarkdown(releaseBody(release))}</div>`,
          `<p class="release-link"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">在 GitHub 查看该版本</a></p>`,
          "</div>",
        ].join("");

        fragment.appendChild(article);
      });

      changelog.innerHTML = "";
      changelog.appendChild(fragment);
    }

    function readCache() {
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
        return Array.isArray(cached) ? cached : [];
      } catch {
        return [];
      }
    }

    function writeCache(releases) {
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify(
            releases.slice(0, 20).map((release) => ({
              tag_name: release.tag_name,
              name: release.name,
              body: release.body,
              html_url: release.html_url,
              published_at: release.published_at,
              created_at: release.created_at,
              prerelease: release.prerelease,
            }))
          )
        );
      } catch {
        /* 忽略缓存写入失败 */
      }
    }

    function setStatus(message, isError) {
      if (!statusText) return;
      statusText.textContent = message;
      statusText.classList.toggle("is-error", Boolean(isError));
    }

    async function loadReleases() {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(
          `https://api.github.com/repos/${REPO}/releases?per_page=20`,
          {
            headers: { Accept: "application/vnd.github+json" },
            signal: controller.signal,
          }
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const releases = (await response.json())
          .filter((release) => release && !release.draft)
          .sort(
            (a, b) =>
              new Date(b.published_at || b.created_at) - new Date(a.published_at || a.created_at)
          );

        if (!releases.length) throw new Error("empty");

        renderReleases(releases);
        writeCache(releases);

        const latest = releases[0].tag_name || "";
        const displayLatest = /^v/i.test(latest) ? latest : `v${latest}`;
        if (versionPill) versionPill.textContent = `当前版本 ${displayLatest}`;
        setStatus(
          `已自动同步 GitHub Releases · 最近发布 ${formatDate(
            releases[0].published_at || releases[0].created_at
          )}`,
          false
        );
      } catch {
        const cached = readCache();
        if (cached.length) {
          renderReleases(cached);
          setStatus("GitHub 暂时不可用，当前显示最近一次同步的版本记录。", true);
        } else {
          setStatus(
            "GitHub 暂时不可用，当前显示内置的最近版本记录；可点击各版本链接前往 Release 页面查看。",
            true
          );
        }
      } finally {
        window.clearTimeout(timer);
      }
    }

    loadReleases();
  }

  /* ---------- 下载页：自动指向最新版本安装包 ---------- */
  const downloadLatest = document.querySelector("[data-download-latest]");

  if (downloadLatest) {
    const versionNodes = document.querySelectorAll("[data-download-version]");

    const applyDownloadVersion = (tag) => {
      if (!tag) return;
      const display = /^v/i.test(tag) ? tag : `v${tag}`;
      versionNodes.forEach((node) => {
        node.textContent =
          node.dataset.downloadVersion === "plain" ? display.replace(/^v/i, "") : display;
      });
    };

    (async () => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(
          "https://api.github.com/repos/1922708082/FatFish/releases/latest",
          {
            headers: { Accept: "application/vnd.github+json" },
            signal: controller.signal,
          }
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const release = await response.json();
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const asset =
          assets.find((item) => /^FatFish_.+_Windows_X86_64\.exe$/i.test(item.name)) ||
          assets.find((item) => item.name === "fatfish-setup.exe");

        if (asset) downloadLatest.href = asset.browser_download_url;
        applyDownloadVersion(release.tag_name);
      } catch {
        /* 保留指向 Release 页面的兜底链接 */
      } finally {
        window.clearTimeout(timer);
      }
    })();
  }

  /* ---------- 反馈表单 ---------- */
  const feedbackForm = document.getElementById("feedbackForm");

  if (feedbackForm) {
    const typeField = feedbackForm.querySelector("#feedbackType");
    const titleField = feedbackForm.querySelector("#feedbackTitle");
    const contentField = feedbackForm.querySelector("#feedbackContent");
    const contactField = feedbackForm.querySelector("#feedbackContact");
    const systemField = feedbackForm.querySelector("#feedbackSystem");
    const agreeField = feedbackForm.querySelector("#feedbackAgree");
    const titleCount = document.getElementById("titleCount");
    const contentCount = document.getElementById("contentCount");
    const statusBox = document.getElementById("formStatus");
    const submitButton = feedbackForm.querySelector('button[type="submit"]');

    function setError(field, message) {
      if (!field) return;
      const wrapper = field.closest(".field");
      if (!wrapper) return;
      wrapper.classList.add("has-error");
      let error = wrapper.querySelector(".field-error");
      if (!error) {
        error = document.createElement("p");
        error.className = "field-error";
        wrapper.appendChild(error);
      }
      error.textContent = message;
    }

    function clearErrors() {
      feedbackForm.querySelectorAll(".field.has-error").forEach((field) => {
        field.classList.remove("has-error");
        const error = field.querySelector(".field-error");
        if (error) error.remove();
      });
    }

    function updateCounters() {
      if (titleCount && titleField) titleCount.textContent = String(titleField.value.length);
      if (contentCount && contentField) {
        contentCount.textContent = String(contentField.value.length);
      }
    }

    function validate() {
      clearErrors();
      let valid = true;

      if (!typeField || !typeField.value) {
        setError(typeField, "请选择反馈类型。");
        valid = false;
      }

      const title = titleField ? titleField.value.trim() : "";
      if (title.length < 2) {
        setError(titleField, "标题至少需要 2 个字符。");
        valid = false;
      } else if (title.length > 80) {
        setError(titleField, "标题不能超过 80 个字符。");
        valid = false;
      }

      const content = contentField ? contentField.value.trim() : "";
      if (content.length < 10) {
        setError(contentField, "请至少描述 10 个字符，方便我们定位问题。");
        valid = false;
      } else if (content.length > 2000) {
        setError(contentField, "描述不能超过 2000 个字符。");
        valid = false;
      }

      const contact = contactField ? contactField.value.trim() : "";
      if (contact.length > 120) {
        setError(contactField, "联系方式不能超过 120 个字符。");
        valid = false;
      } else if (contact && contact.includes("@") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
        setError(contactField, "邮箱格式看起来不正确。");
        valid = false;
      }

      if (agreeField && !agreeField.checked) {
        setError(agreeField, "请先确认你已阅读提交须知。");
        valid = false;
      }

      return valid;
    }

    function setStatus(message, kind) {
      if (!statusBox) return;
      statusBox.textContent = message;
      statusBox.className = `form-status is-visible is-${kind}`;
    }

    function clearStatus() {
      if (!statusBox) return;
      statusBox.className = "form-status";
      statusBox.textContent = "";
    }

    function saveLocal(payload, id) {
      try {
        const key = "fft-feedback-demo";
        const list = JSON.parse(localStorage.getItem(key) || "[]");
        list.unshift({ ...payload, id, createdAt: new Date().toISOString() });
        localStorage.setItem(key, JSON.stringify(list.slice(0, 20)));
      } catch {
        /* 忽略本地存储失败 */
      }
    }

    function setLoading(loading) {
      if (!submitButton) return;
      submitButton.disabled = loading;
      submitButton.dataset.label = submitButton.dataset.label || submitButton.textContent;
      submitButton.textContent = loading ? "提交中…" : submitButton.dataset.label;
    }

    if (titleField) titleField.addEventListener("input", updateCounters);
    if (contentField) contentField.addEventListener("input", updateCounters);
    updateCounters();

    feedbackForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearStatus();

      if (!validate()) {
        const firstError = feedbackForm.querySelector(".has-error input, .has-error select, .has-error textarea");
        if (firstError) firstError.focus();
        return;
      }

      const payload = {
        type: typeField ? typeField.value : "other",
        title: titleField ? titleField.value.trim() : "",
        content: contentField ? contentField.value.trim() : "",
        contact: contactField ? contactField.value.trim() : "",
        systemInfo: systemField && systemField.checked ? navigator.userAgent : "",
      };

      const localId = `FFT-${Date.now().toString(36).toUpperCase()}`;
      setLoading(true);

      if (location.protocol === "file:") {
        saveLocal(payload, localId);
        setStatus(`已保存到本机演示数据，编号 ${localId}。将官网部署到服务器后，反馈会写入服务端。`, "success");
        feedbackForm.reset();
        updateCounters();
        setLoading(false);
        return;
      }

      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const response = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        window.clearTimeout(timer);

        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          throw new Error(data?.error?.message || `提交失败（HTTP ${response.status}）`);
        }

        setStatus(`反馈已提交，编号 ${data.id}。感谢你的帮助！`, "success");
        feedbackForm.reset();
        updateCounters();
      } catch (error) {
        saveLocal(payload, localId);
        const reason = error && error.name === "AbortError" ? "请求超时" : "服务暂不可用";
        setStatus(`${reason}，已暂存到本机演示数据，编号 ${localId}。部署 API 后可写入服务端。`, "success");
      } finally {
        setLoading(false);
      }
    });
  }

  /* ---------- 年份 ---------- */
  document.querySelectorAll("[data-year]").forEach((element) => {
    element.textContent = String(new Date().getFullYear());
  });

  /* ---------- 刷新时回到顶部，避免导航态错乱 ---------- */
  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }

  const scrollTarget = new URLSearchParams(window.location.search).get("scroll");

  window.addEventListener("load", () => {
    if (scrollTarget) {
      const target = document.getElementById(scrollTarget);
      if (target) {
        target.scrollIntoView({ block: "start" });
        return;
      }
    }
    if (!window.location.hash) {
      window.scrollTo(0, 0);
    }
  });
})();
