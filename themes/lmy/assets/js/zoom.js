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
      zoomIn(img);
    });
  });
  window.addEventListener('resize', function () { imgs.forEach(mark); });

  function zoomIn(img) {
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
    document.body.appendChild(dialog);
    dialog.showModal();
    img.classList.add('is-zoomed');

    var tx = (window.innerWidth - r.width * t.s) / 2 - r.left;
    var ty = (window.innerHeight - r.height * t.s) / 2 - r.top;
    var finalLeft = r.left + tx;
    var finalTop = r.top + ty;
    var finalW = r.width * t.s;
    var finalH = r.height * t.s;

    // 先让元素在原位置画一帧，再加上变换，过渡才会生效
    void clone.offsetWidth;
    overlay.classList.add('is-open');
    clone.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + t.s + ')';

    // Safari 对小图套高倍 transform: scale() 会按原尺寸栅格化导致发糊；
    // 放大动画结束后换成真实宽高并清除 scale，让浏览器按高清原图重绘。
    function settleSharp() {
      if (!open || open.clone !== clone || open.settled) return;
      open.settled = true;
      clone.style.transition = 'none';
      clone.style.left = finalLeft + 'px';
      clone.style.top = finalTop + 'px';
      clone.style.width = finalW + 'px';
      clone.style.height = finalH + 'px';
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

    var big = bigSrc(img.currentSrc);
    if (big !== img.currentSrc) {
      var pre = new Image();
      pre.onload = function () { if (open && open.clone === clone) clone.src = big; };
      pre.src = big;
    }

    open = { img: img, clone: clone, overlay: overlay, dialog: dialog, y: window.scrollY, settled: false };
    overlay.addEventListener('click', zoomOut);
    clone.addEventListener('click', zoomOut);
    closeBtn.addEventListener('click', zoomOut);
    dialog.addEventListener('cancel', function (e) {
      e.preventDefault();
      zoomOut();
    });
    dialog.addEventListener('close', function () {
      if (open && open.dialog === dialog) open = null;
      img.classList.remove('is-zoomed');
      dialog.remove();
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
    o.overlay.classList.remove('is-open');
    o.clone.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + backScale + ')';
    var done = function () {
      if (o.dialog.open) o.dialog.close();
      o.dialog.remove();
      o.img.classList.remove('is-zoomed');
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
