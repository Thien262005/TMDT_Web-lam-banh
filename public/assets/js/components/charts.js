// charts.js – vẽ biểu đồ bằng HTML5 Canvas thuần (hỗ trợ dark/light mode và màn hình Retina)
function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function setupCanvas(canvas, heightPx) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.parentElement ? canvas.parentElement.clientWidth : 520;
  canvas.width = Math.max(260, width) * dpr;
  canvas.height = heightPx * dpr;
  canvas.style.width = '100%';
  canvas.style.height = heightPx + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, w: Math.max(260, width), h: heightPx };
}

function shortMoney(val) {
  if (val >= 1000000) return (val / 1000000).toFixed(1).replace('.0', '') + 'tr';
  if (val >= 1000) return Math.round(val / 1000) + 'k';
  return String(val);
}

// Biểu đồ cột doanh thu theo ngày hoặc tháng
export function drawBarChart(canvas, labels, values) {
  const parent = canvas.parentElement;
  const targetH = parent && parent.classList.contains('chart-box')
    ? Math.max(280, Math.min(420, parent.clientHeight || 310))
    : 250;
  const { ctx, w, h } = setupCanvas(canvas, targetH);
  const textColor = cssVar('--text', '#3B2314');
  const mutedColor = cssVar('--text-muted', '#6B4A36');
  const borderColor = cssVar('--border', '#E6D3B3');
  const barColor = cssVar('--primary', '#B45309');
  const accentColor = cssVar('--accent', '#BE3A55');

  const pad = { top: 24, right: 16, bottom: 32, left: 48 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const maxVal = Math.max(1000000, ...values) * 1.15;

  ctx.font = '12px "Nunito Sans", sans-serif';
  ctx.textBaseline = 'middle';

  // Đường lưới ngang
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    const val = Math.round(maxVal * (1 - i / 4));
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();

    ctx.fillStyle = mutedColor;
    ctx.textAlign = 'right';
    ctx.fillText(shortMoney(val), pad.left - 8, y);
  }

  // Các cột
  const count = labels.length || 1;
  const step = plotW / count;
  const barW = Math.min(34, Math.max(10, step * 0.56));

  values.forEach((val, idx) => {
    const x = pad.left + idx * step + (step - barW) / 2;
    const barH = Math.max(2, (val / maxVal) * plotH);
    const y = pad.top + plotH - barH;

    ctx.fillStyle = idx === values.length - 1 ? accentColor : barColor;
    ctx.beginPath();
    ctx.roundRect(x, y, barW, barH, [6, 6, 0, 0]);
    ctx.fill();

    // Giá trị trên đầu cột (khi số cột vừa phải)
    if (count <= 12 && val > 0) {
      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.fillText(shortMoney(val), x + barW / 2, y - 10);
    }

    // Nhãn trục X
    ctx.fillStyle = mutedColor;
    ctx.textAlign = 'center';
    ctx.fillText(labels[idx], x + barW / 2, h - 14);
  });
}

// Biểu đồ tròn (Donut) cho tỷ lệ trạng thái đơn hàng
export function drawDonutChart(canvas, segments) {
  const { ctx, w, h } = setupCanvas(canvas, 210);
  const textColor = cssVar('--text', '#3B2314');
  const mutedColor = cssVar('--text-muted', '#6B4A36');
  const surfaceColor = cssVar('--surface', '#FFFFFF');

  const total = segments.reduce((s, item) => s + item.value, 0);
  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * 0.4;
  const innerRadius = radius * 0.58;

  if (total === 0) {
    ctx.fillStyle = mutedColor;
    ctx.font = '14px "Nunito Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Chưa có đơn hàng', cx, cy);
    return;
  }

  let angle = -Math.PI / 2;
  segments.forEach((seg) => {
    if (seg.value <= 0) return;
    const slice = (seg.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, angle, angle + slice);
    ctx.closePath();
    ctx.fillStyle = seg.color;
    ctx.fill();
    angle += slice;
  });

  // Khoét lỗ giữa tạo donut
  ctx.beginPath();
  ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
  ctx.fillStyle = surfaceColor;
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.font = '700 22px "Lora", Georgia, serif';
  ctx.fillText(String(total), cx, cy - 4);
  ctx.fillStyle = mutedColor;
  ctx.font = '12px "Nunito Sans", sans-serif';
  ctx.fillText('đơn hàng', cx, cy + 16);
}

