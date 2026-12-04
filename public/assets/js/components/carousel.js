// carousel.js – dải trượt ngang dùng chung: tự chạy 4 giây, mũi tên trái/phải, tạm dừng thông minh
// Cách dùng: gắn thuộc tính data-carousel lên phần tử chứa các thẻ (ví dụ: <div class="product-rail" data-carousel>)
import { icon } from '../utils/dom.js';

const AUTO_INTERVAL = 4000;
const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const activeInstances = new Set();

function getStepWidth(track) {
  const first = track.firstElementChild;
  if (!first) return Math.max(260, track.clientWidth * 0.8);
  const style = window.getComputedStyle(track);
  const gap = parseFloat(style.columnGap || style.gap) || 16;
  return first.getBoundingClientRect().width + gap;
}

export function initCarousel(track) {
  if (!track || track.dataset.carouselReady) return null;
  track.dataset.carouselReady = '1';
  track.classList.add('carousel-track');

  // Bọc dải cuộn trong .carousel để đặt 2 nút mũi tên sát mép trái/phải
  const wrap = document.createElement('div');
  wrap.className = 'carousel';
  track.parentNode.insertBefore(wrap, track);
  wrap.appendChild(track);

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'carousel-btn is-prev';
  prevBtn.setAttribute('aria-label', 'Xem bánh trước');
  prevBtn.innerHTML = icon('chevron_left');

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'carousel-btn is-next';
  nextBtn.setAttribute('aria-label', 'Xem bánh tiếp theo');
  nextBtn.innerHTML = icon('chevron_right');

  wrap.append(prevBtn, nextBtn);

  let timer = null;
  let resumeTimer = null;
  let pausedByUser = false;
  let inViewport = true;

  function canScroll() {
    return track.scrollWidth > track.clientWidth + 4;
  }

  function updateControls() {
    const scrollable = canScroll();
    prevBtn.hidden = !scrollable;
    nextBtn.hidden = !scrollable;
    if (!scrollable) stopAuto();
    else startAuto();
  }

  function step(direction) {
    if (!canScroll()) return;
    const amount = getStepWidth(track);
    const maxLeft = track.scrollWidth - track.clientWidth;

    if (direction > 0) {
      // Đến cuối dải thì quay mượt về thẻ đầu
      if (track.scrollLeft >= maxLeft - 8) {
        track.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        track.scrollBy({ left: amount, behavior: 'smooth' });
      }
    } else {
      // Đang ở đầu dải mà bấm lùi thì quay mượt về cuối
      if (track.scrollLeft <= 8) {
        track.scrollTo({ left: maxLeft, behavior: 'smooth' });
      } else {
        track.scrollBy({ left: -amount, behavior: 'smooth' });
      }
    }
  }

  function stopAuto() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function startAuto() {
    stopAuto();
    // Tôn trọng giảm chuyển động, tab ẩn, hoặc người dùng đang tương tác
    if (reduceMotionQuery.matches || document.hidden || pausedByUser || !inViewport || !canScroll()) return;
    timer = setInterval(() => {
      if (!document.body.contains(track)) {
        destroy();
        return;
      }
      step(1);
    }, AUTO_INTERVAL);
  }

  function pause() {
    pausedByUser = true;
    stopAuto();
  }

  function resume() {
    pausedByUser = false;
    startAuto();
  }

  // Nút mũi tên: trượt 1 thẻ và đặt lại bộ đếm 4 giây
  prevBtn.addEventListener('click', () => {
    step(-1);
    startAuto();
  });
  nextBtn.addEventListener('click', () => {
    step(1);
    startAuto();
  });

  // Tạm dừng khi rê chuột, focus bàn phím hoặc chạm vuốt trên điện thoại
  wrap.addEventListener('mouseenter', pause);
  wrap.addEventListener('mouseleave', resume);
  wrap.addEventListener('focusin', pause);
  wrap.addEventListener('focusout', (e) => {
    if (!wrap.contains(e.relatedTarget)) resume();
  });
  track.addEventListener('touchstart', () => {
    clearTimeout(resumeTimer);
    pause();
  }, { passive: true });
  track.addEventListener('touchend', () => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(resume, 2000);
  }, { passive: true });

  // Tạm dừng khi chuyển tab trình duyệt
  const onVisibility = () => {
    if (document.hidden) stopAuto();
    else startAuto();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Tạm dừng khi dải cuộn ra khỏi khung nhìn màn hình
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        inViewport = entries[0] ? entries[0].isIntersecting : true;
        if (inViewport) startAuto();
        else stopAuto();
      }, { threshold: 0.15 })
    : null;
  if (io) io.observe(wrap);

  // Tự cập nhật mũi tên khi danh sách thẻ thay đổi (nạp dữ liệu bất đồng bộ) hoặc đổi cỡ màn hình
  const ro = 'ResizeObserver' in window ? new ResizeObserver(updateControls) : null;
  if (ro) ro.observe(track);
  const mo = new MutationObserver(() => requestAnimationFrame(updateControls));
  mo.observe(track, { childList: true });

  const onMotionChange = () => {
    if (reduceMotionQuery.matches) stopAuto();
    else startAuto();
  };
  reduceMotionQuery.addEventListener('change', onMotionChange);

  function destroy() {
    stopAuto();
    clearTimeout(resumeTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    reduceMotionQuery.removeEventListener('change', onMotionChange);
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    mo.disconnect();
    activeInstances.delete(api);
  }

  const api = { update: updateControls, destroy };
  activeInstances.add(api);
  requestAnimationFrame(updateControls);
  return api;
}

// Kích hoạt mọi phần tử có thuộc tính [data-carousel] trong vùng chỉ định
export function initCarousels(root = document) {
  root.querySelectorAll('[data-carousel]').forEach((el) => initCarousel(el));
}

// Dọn toàn bộ timer khi rời trang
window.addEventListener('pagehide', () => {
  activeInstances.forEach((inst) => inst.destroy());
});

