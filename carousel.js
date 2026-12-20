(function () {
  "use strict";

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  let lightbox = null;
  let lightboxImg = null;
  let lightboxCap = null;
  let activeLightboxOpen = false;

  function ensureLightbox() {
    if (lightbox) return;
    lightbox = document.createElement("div");
    lightbox.className = "mw-lightbox";
    lightbox.setAttribute("role", "dialog");
    lightbox.setAttribute("aria-modal", "true");
    lightbox.setAttribute("aria-label", "Expanded screenshot preview");
    lightbox.innerHTML =
      '<div class="mw-lightbox-inner">' +
        '<button type="button" class="mw-lightbox-close" aria-label="Close">&times;</button>' +
        '<img src="" alt="" />' +
        '<div class="mw-lightbox-cap"></div>' +
      '</div>';
    document.body.appendChild(lightbox);
    lightboxImg = lightbox.querySelector("img");
    lightboxCap = lightbox.querySelector(".mw-lightbox-cap");

    function close() {
      activeLightboxOpen = false;
      lightbox.classList.remove("open");
    }

    lightbox.querySelector(".mw-lightbox-close").addEventListener("click", close);
    lightbox.addEventListener("click", function (e) {
      if (e.target === lightbox) close();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && activeLightboxOpen) close();
    });
  }

  function openLightbox(src, alt, capHTML) {
    ensureLightbox();
    activeLightboxOpen = true;
    lightboxImg.src = src;
    lightboxImg.alt = alt || "";
    lightboxCap.innerHTML = capHTML || "";
    lightbox.classList.add("open");
  }

  function initCarousel(root) {
    const viewport = root.querySelector(".mw-carousel-viewport");
    if (!viewport) return;
    const cards = Array.from(viewport.querySelectorAll(".mw-carousel-card"));
    const n = cards.length;
    if (n < 2) return;

    const zoomLabel = root.getAttribute("data-zoom-label") || "Tap to zoom";
    const intervalMs = parseInt(root.getAttribute("data-interval") || "4500", 10);
    let currentIndex = parseInt(root.getAttribute("data-start") || "0", 10);
    if (isNaN(currentIndex) || currentIndex < 0 || currentIndex >= n) currentIndex = 0;

    let hovered = false;
    let timer = null;

    cards.forEach(function (card) {
      if (!card.querySelector(".mw-carousel-zoom-pill")) {
        const pill = document.createElement("span");
        pill.className = "mw-carousel-zoom-pill";
        pill.textContent = zoomLabel;
        card.insertBefore(pill, card.firstChild);
      }
    });

    // Prev/Next buttons
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "mw-carousel-btn prev";
    prevBtn.setAttribute("aria-label", "Previous screenshot");
    prevBtn.innerHTML = "&#8249;";

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "mw-carousel-btn next";
    nextBtn.setAttribute("aria-label", "Next screenshot");
    nextBtn.innerHTML = "&#8250;";

    root.insertBefore(prevBtn, viewport);
    root.insertBefore(nextBtn, viewport.nextSibling);

    // Footer dots + counter
    const footer = document.createElement("div");
    footer.className = "mw-carousel-footer";

    const dotsWrap = document.createElement("div");
    dotsWrap.className = "mw-carousel-dots";
    dotsWrap.setAttribute("role", "tablist");

    const dots = cards.map(function (_, i) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mw-carousel-dot";
      b.setAttribute("aria-label", "Slide " + (i + 1));
      b.addEventListener("click", function () {
        currentIndex = i;
        update();
        restartTimer();
      });
      dotsWrap.appendChild(b);
      return b;
    });

    const meta = document.createElement("div");
    meta.className = "mw-carousel-meta";
    const counter = document.createElement("span");
    counter.className = "mw-carousel-counter";
    meta.appendChild(counter);

    footer.appendChild(dotsWrap);
    footer.appendChild(meta);
    root.appendChild(footer);

    function update() {
      cards.forEach(function (card, i) {
        const diff = mod(i - currentIndex, n);
        card.classList.remove("pos-center", "pos-left", "pos-right", "pos-hidden-left", "pos-hidden-right");
        if (diff === 0) {
          card.classList.add("pos-center");
        } else if (diff === 1) {
          card.classList.add("pos-right");
        } else if (diff === n - 1) {
          card.classList.add("pos-left");
        } else if (diff <= Math.floor(n / 2)) {
          card.classList.add("pos-hidden-right");
        } else {
          card.classList.add("pos-hidden-left");
        }
      });
      dots.forEach(function (d, i) {
        d.classList.toggle("active", i === currentIndex);
      });
      counter.textContent = (currentIndex + 1) + " / " + n;
    }

    function go(delta) {
      currentIndex = mod(currentIndex + delta, n);
      update();
      restartTimer();
    }

    function restartTimer() {
      if (timer) clearInterval(timer);
      if (intervalMs <= 0) return;
      timer = setInterval(function () {
        if (hovered || activeLightboxOpen || document.hidden) return;
        currentIndex = mod(currentIndex + 1, n);
        update();
      }, intervalMs);
    }

    cards.forEach(function (card, i) {
      card.addEventListener("click", function () {
        const rel = mod(i - currentIndex, n);
        if (rel === 0) {
          const img = card.querySelector("img");
          const cap = card.querySelector("figcaption");
          if (img) openLightbox(img.currentSrc || img.src, img.alt, cap ? cap.innerHTML : "");
        } else if (rel === 1) {
          go(1);
        } else if (rel === n - 1) {
          go(-1);
        } else {
          currentIndex = i;
          update();
          restartTimer();
        }
      });
    });

    prevBtn.addEventListener("click", function () { go(-1); });
    nextBtn.addEventListener("click", function () { go(1); });

    root.addEventListener("mouseenter", function () { hovered = true; });
    root.addEventListener("mouseleave", function () { hovered = false; });
    root.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    });

    // Touch / pointer swipe
    let startX = null;
    root.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) return;
      startX = e.clientX;
    });
    root.addEventListener("pointerup", function (e) {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
    });

    root.setAttribute("tabindex", "0");
    root.setAttribute("aria-roledescription", "carousel");
    update();
    restartTimer();
  }

  function boot() {
    document.querySelectorAll(".mw-carousel").forEach(initCarousel);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
