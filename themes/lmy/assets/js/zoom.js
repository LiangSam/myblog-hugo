// 文章与 Sparks 图片点击放大：从原位置平滑放大到屏幕中间，再点一下、按 Esc 或滚动页面就收回去
(function () {
  var containers = document.querySelectorAll('.post-content, .spark-stream');
  if (!containers.length) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var MARGIN = 24;
  var open = null;

  // 图床缩放图（1440 宽）换成 2560 宽那一档，放大后截图里的小字也看得清
  function bigSrc(src) {
    return src.replace(/\/cdn-cgi\/image\/width=1440,/, '/cdn-cgi/image/width=2560,');
  }

  // 放大后尽量铺满视野；只对真正很小的图（<400px）限制不超过原尺寸，避免图标被放糊
  function target(img) {
    var r = img.getBoundingClientRect();
    var maxW = bigSrc(img.currentSrc) !== img.currentSrc && img.naturalWidth >= 1440
      ? Infinity
      : (img.naturalWidth >= 400 ? img.naturalWidth * 2 : img.naturalWidth);
    var s = Math.min(
      (window.innerWidth - MARGIN * 2) / r.width,
      (window.innerHeight - MARGIN * 2) / r.height,
      maxW / r.width
    );
    return { r: r, s: s };
  }

  function mark(img) {
    if (img.closest('a') || img.hasAttribute('data-no-zoom') || !img.naturalWidth) return;
    img.classList.toggle('is-zoomable', target(img).s > 1.15);
  }

  var imgs = [];
  containers.forEach(function (container) {
    container.querySelectorAll('img').forEach(function (img) {
      imgs.push(img);
      if (img.complete) mark(img);
      else img.addEventListener('load', function () { mark(img); }, { once: true });
    });

    container.addEventListener('click', function (e) {
      var img = e.target.closest('img.is-zoomable');
      if (!img || open) return;
      e.preventDefault();
      zoomIn(img, e.detail > 0);
    });
  });
  window.addEventListener('resize', function () { imgs.forEach(mark); });

  function galleryItems(img) {
    var wrap = img.closest('[data-gallery]');
    if (!wrap) return [];
    var list = Array.prototype.slice.call(wrap.querySelectorAll('.gallery-track img'));
    return list.filter(function (el) { return el.naturalWidth > 0 && !el.hasAttribute('data-no-zoom'); });
  }

  function layoutRect(img) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var sideMargin = vw <= 680 ? 16 : 64;
    var topBottomMargin = 56;
    var natW = img.naturalWidth || img.width || 1;
    var natH = img.naturalHeight || img.height || 1;
    var maxW = Math.max(vw - sideMargin * 2, 120);
    var maxH = Math.max(vh - topBottomMargin * 2, 120);
    var scale = Math.min(maxW / natW, maxH / natH);
    var isScaledCDN = bigSrc(img.currentSrc) !== img.currentSrc && natW >= 1440;
    if (!isScaledCDN && natW < 400) scale = Math.min(scale, 1);
    else if (!isScaledCDN) scale = Math.min(scale, 2);
    var w = natW * scale;
    var h = natH * scale;
    return {
      left: (vw - w) / 2,
      top: (vh - h) / 2,
      width: w,
      height: h
    };
  }

  function loadBig(img, clone, expectedImg) {
    var big = bigSrc(img.currentSrc);
    if (big === img.currentSrc) return;
    var pre = new Image();
    pre.onload = function () {
      if (open && open.clone === clone && open.img === expectedImg) {
        clone.src = big;
      }
    };
    pre.src = big;
  }

  function zoomIn(img, fromPointer) {
    var items = galleryItems(img);
    var idx = items.indexOf(img);
    var hasNav = items.length > 1 && idx !== -1;
    var opener = document.activeElement;

    var t = target(img);
    var r = t.r;
    var dialog = document.createElement('dialog');
    dialog.className = 'zoom-dialog';
    dialog.setAttribute('aria-label', img.alt ? '图片预览：' + img.alt : '图片预览');

    var overlay = document.createElement('div');
    overlay.className = 'zoom-overlay';

    var clone = img.cloneNode();
    clone.className = 'zoom-image';
    clone.removeAttribute('loading');
    clone.removeAttribute('fetchpriority');
    clone.removeAttribute('srcset');
    clone.src = img.currentSrc;
    clone.alt = img.alt;
    clone.style.left = r.left + 'px';
    clone.style.top = r.top + 'px';
    clone.style.width = r.width + 'px';
    clone.style.height = r.height + 'px';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'zoom-close';
    closeBtn.setAttribute('aria-label', '关闭大图');
    closeBtn.textContent = '×';
    closeBtn.autofocus = true;

    dialog.appendChild(overlay);
    dialog.appendChild(clone);
    dialog.appendChild(closeBtn);

    var prevBtn = null;
    var nextBtn = null;
    var counterEl = null;

    if (hasNav) {
      prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'zoom-nav zoom-prev';
      prevBtn.setAttribute('aria-label', '上一张');
      prevBtn.textContent = '‹';

      nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'zoom-nav zoom-next';
      nextBtn.setAttribute('aria-label', '下一张');
      nextBtn.textContent = '›';

      counterEl = document.createElement('div');
      counterEl.className = 'zoom-counter';
      counterEl.setAttribute('aria-live', 'polite');

      dialog.appendChild(prevBtn);
      dialog.appendChild(nextBtn);
      dialog.appendChild(counterEl);
    }

    document.body.appendChild(dialog);
    dialog.showModal();
    img.classList.add('is-zoomed');

    var box = hasNav ? layoutRect(img) : {
      left: r.left + (window.innerWidth - r.width * t.s) / 2 - r.left,
      top: r.top + (window.innerHeight - r.height * t.s) / 2 - r.top,
      width: r.width * t.s,
      height: r.height * t.s
    };
    var sx = box.width / r.width;
    var sy = box.height / r.height;
    var tx = box.left - r.left;
    var ty = box.top - r.top;

    // 先让元素在原位置画一帧，再加上变换，过渡才会生效
    void clone.offsetWidth;
    overlay.classList.add('is-open');
    clone.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + sx + ',' + sy + ')';

    // Safari 对小图套高倍 transform: scale() 会按原尺寸栅格化导致发糊；
    // 放大动画结束后换成真实宽高并清除 scale，让浏览器按高清原图重绘。
    function settleSharp() {
      if (!open || open.clone !== clone || open.settled) return;
      open.settled = true;
      clone.style.transition = 'none';
      clone.style.left = box.left + 'px';
      clone.style.top = box.top + 'px';
      clone.style.width = box.width + 'px';
      clone.style.height = box.height + 'px';
      clone.style.transform = 'none';
      void clone.offsetWidth;
      clone.style.transition = '';
    }
    if (reduce.matches) {
      settleSharp();
    } else {
      clone.addEventListener('transitionend', settleSharp, { once: true });
      setTimeout(settleSharp, 360);
    }

    open = {
      img: img,
      clone: clone,
      overlay: overlay,
      dialog: dialog,
      y: window.scrollY,
      settled: false,
      items: items,
      idx: idx,
      fromPointer: !!fromPointer,
      opener: opener
    };

    function syncNav() {
      if (!hasNav || !open) return;
      prevBtn.disabled = open.idx <= 0;
      nextBtn.disabled = open.idx >= open.items.length - 1;
      counterEl.textContent = (open.idx + 1) + ' / ' + open.items.length;
    }

    function goTo(newIdx) {
      if (!hasNav || !open) return;
      if (newIdx < 0 || newIdx >= open.items.length || newIdx === open.idx) return;
      var oldImg = open.img;
      var nextImg = open.items[newIdx];
      oldImg.classList.remove('is-zoomed');
      nextImg.classList.add('is-zoomed');
      nextImg.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' });

      open.img = nextImg;
      open.idx = newIdx;
      open.settled = true;
      open.y = window.scrollY;

      var nextBox = layoutRect(nextImg);
      clone.style.transition = 'none';
      clone.src = nextImg.currentSrc;
      clone.alt = nextImg.alt;
      clone.style.left = nextBox.left + 'px';
      clone.style.top = nextBox.top + 'px';
      clone.style.width = nextBox.width + 'px';
      clone.style.height = nextBox.height + 'px';
      clone.style.transform = 'none';
      void clone.offsetWidth;
      clone.style.transition = '';

      loadBig(nextImg, clone, nextImg);
      syncNav();
    }

    syncNav();
    loadBig(img, clone, img);

    if (hasNav) {
      prevBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        goTo(open.idx - 1);
      });
      nextBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        goTo(open.idx + 1);
      });
      dialog.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(open.idx - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(open.idx + 1); }
      });

      var touchStartX = null;
      var touchStartY = null;
      dialog.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });
      dialog.addEventListener('touchend', function (e) {
        if (touchStartX === null || !e.changedTouches.length) return;
        var dx = e.changedTouches[0].clientX - touchStartX;
        var dy = e.changedTouches[0].clientY - touchStartY;
        touchStartX = null;
        touchStartY = null;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          goTo(dx < 0 ? open.idx + 1 : open.idx - 1);
        }
      }, { passive: true });
    }

    overlay.addEventListener('click', zoomOut);
    clone.addEventListener('click', zoomOut);
    closeBtn.addEventListener('click', zoomOut);
    dialog.addEventListener('cancel', function (e) {
      e.preventDefault();
      zoomOut();
    });
    dialog.addEventListener('close', function () {
      var curImg = open && open.dialog === dialog ? open.img : img;
      if (open && open.dialog === dialog) open = null;
      curImg.classList.remove('is-zoomed');
      dialog.remove();
      if (fromPointer && opener && opener.matches && opener.matches('.gallery-track')) {
        opener.blur();
      }
    });
  }

  function zoomOut() {
    if (!open) return;
    var o = open;
    open = null;
    // 页面可能滚动过一点，收回到图片现在的位置
    var r = o.img.getBoundingClientRect();
    var curLeft = parseFloat(o.clone.style.left);
    var curTop = parseFloat(o.clone.style.top);
    var curW = parseFloat(o.clone.style.width);
    var dx = r.left - curLeft;
    var dy = r.top - curTop;
    var backScale = o.settled && curW ? r.width / curW : 1;
    var track = o.img.closest('.gallery-track');
    var clipTarget = '';
    if (track && backScale > 0) {
      var tr = track.getBoundingClientRect();
      var ct = Math.max(0, tr.top - r.top);
      var cr = Math.max(0, r.right - tr.right);
      var cb = Math.max(0, r.bottom - tr.bottom);
      var cl = Math.max(0, tr.left - r.left);
      if (ct > 0.5 || cr > 0.5 || cb > 0.5 || cl > 0.5) {
        clipTarget = 'inset(' +
          (ct / backScale).toFixed(2) + 'px ' +
          (cr / backScale).toFixed(2) + 'px ' +
          (cb / backScale).toFixed(2) + 'px ' +
          (cl / backScale).toFixed(2) + 'px)';
      }
    }
    if (clipTarget) {
      o.clone.style.clipPath = 'inset(0px 0px 0px 0px)';
      void o.clone.offsetWidth;
    }
    o.overlay.classList.remove('is-open');
    o.clone.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + backScale + ')';
    if (clipTarget) {
      o.clone.style.clipPath = clipTarget;
    }
    var done = function () {
      if (o.dialog.open) o.dialog.close();
      o.dialog.remove();
      o.img.classList.remove('is-zoomed');
      if (o.fromPointer && o.opener && o.opener.matches && o.opener.matches('.gallery-track')) {
        o.opener.blur();
      }
    };
    if (reduce.matches || !curW) done();
    else {
      o.clone.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 400);
    }
  }

  window.addEventListener('scroll', function () {
    if (open && Math.abs(window.scrollY - open.y) > 40) zoomOut();
  }, { passive: true });
  window.addEventListener('resize', zoomOut);
})();
