// 横排露边画廊：支持触控板/手指滑动、左右箭头点击与键盘方向键切换
(function () {
  var galleries = document.querySelectorAll('[data-gallery]');
  if (!galleries.length) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  galleries.forEach(function (wrap) {
    var track = wrap.querySelector('.gallery-track');
    var prev = wrap.querySelector('.gallery-prev');
    var next = wrap.querySelector('.gallery-next');
    var status = wrap.querySelector('.gallery-status');
    var controls = wrap.querySelector('.gallery-controls');
    if (!track) return;

    var items = Array.prototype.slice.call(track.querySelectorAll('figure'));
    if (!items.length) items = Array.prototype.slice.call(track.querySelectorAll('img'));
    var total = items.length;

    if (total <= 1) {
      if (controls) controls.hidden = true;
      return;
    }

    // 只有两张图时，按各自原始宽高比分配 flex 权重，让桌面端等高不裁切、顶底齐平
    function syncPairRatios() {
      if (total !== 2) return;
      items.forEach(function (el) {
        var img = el.tagName === 'IMG' ? el : el.querySelector('img');
        if (img && img.naturalWidth && img.naturalHeight) {
          el.style.setProperty('--ar', (img.naturalWidth / img.naturalHeight).toFixed(4));
        }
      });
    }

    function currentIndex() {
      var left = track.scrollLeft;
      var best = 0;
      var bestDist = Infinity;
      var trackRect = track.getBoundingClientRect();
      items.forEach(function (el, idx) {
        var dist = Math.abs(el.getBoundingClientRect().left - trackRect.left);
        if (dist < bestDist) {
          bestDist = dist;
          best = idx;
        }
      });
      // 滚到最底时直接标到最后一张
      if (left + track.clientWidth >= track.scrollWidth - 4) return total - 1;
      return best;
    }

    function sync() {
      var maxScroll = track.scrollWidth - track.clientWidth;
      var scrollable = maxScroll > 4;
      if (controls) controls.hidden = !scrollable;
      if (!scrollable) return;

      var atStart = track.scrollLeft <= 2;
      var atEnd = track.scrollLeft >= maxScroll - 2;
      if (prev) prev.disabled = atStart;
      if (next) next.disabled = atEnd;

      if (status) {
        status.setAttribute('data-label', (currentIndex() + 1) + ' / ' + total);
      }
    }

    function step(dir) {
      var delta = Math.max(track.clientWidth * 0.72, 220) * dir;
      track.scrollBy({
        left: delta,
        behavior: reduce.matches ? 'auto' : 'smooth'
      });
    }

    if (prev) prev.addEventListener('click', function () { step(-1); });
    if (next) next.addEventListener('click', function () { step(1); });

    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });

    var ticking = false;
    track.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        sync();
      });
    }, { passive: true });

    window.addEventListener('resize', sync);
    track.querySelectorAll('img').forEach(function (img) {
      if (!img.complete) img.addEventListener('load', function () {
        syncPairRatios();
        sync();
      }, { once: true });
    });

    syncPairRatios();
    sync();
  });
})();
