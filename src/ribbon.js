// Finds a light broadcast scoreboard ribbon in part of a picture. Taken from Same End Mk2
// (apps/family-pilot/src/score-strip.ts, inspectScoreStrips), where it runs on a live capture.
// The image is { width, height, data } with RGBA bytes; the result names one ribbon in that image's pixels.
// ../same-end-mark-2/apps/family-pilot/src/score-strip.ts
function hasSplitGraphic(boxes, image, stride) {
  const { width, data } = image;
  for (const right of boxes)
    for (const left of boxes) {
      const gapStart = left.x + left.width, gap = right.x - gapStart, height = left.height;
      if (gap < height || gap > height * 5 || Math.abs(left.y - right.y) > height * 0.2 || Math.abs(height - right.height) > height * 0.2 || Math.min(left.width, right.width) < Math.max(left.width, right.width) * 0.65)
        continue;
      let dark = 0, light = 0, total = 0;
      const inset = Math.max(1, Math.floor(height * 0.15));
      for (let y = left.y + inset; y < left.y + height - inset; y++)
        for (let x = gapStart + 1; x < right.x - 1; x++) {
          const i = (y * stride * width + x * stride) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
          if (Math.max(r, g, b) < 125) dark++;
          if (Math.min(r, g, b) > 150) light++;
          total++;
        }
      if (total >= 20 && dark / total >= 0.54 && light / total >= 0.035)
        return true;
    }
  return false;
}
function straightRibbon(mask, width, height) {
  const topEdges = Array.from({ length: height }, () => []);
  const bottomEdges = Array.from({ length: height }, () => []);
  const gapLimit = Math.max(1, Math.round(width * 4e-3));
  const minWidth = Math.ceil(width * 0.08), maxWidth = Math.floor(width * 0.52);
  for (let y = 2; y < height - 2; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; ) {
      if (!mask[row + x]) {
        x++;
        continue;
      }
      const start = x;
      let end = x + 1, lit = 1;
      for (x++; x < width && x - end <= gapLimit; x++) {
        if (!mask[row + x]) continue;
        end = x + 1;
        lit++;
      }
      const length = end - start;
      if (start === 1 || end >= width - 1 || length < minWidth || length > maxWidth || lit < length * 0.85)
        continue;
      let above = 0, below = 0;
      for (let col = start; col < end; col++) {
        if (!mask[row + col]) continue;
        if (!mask[row - width + col] && !mask[row - 2 * width + col]) above++;
        if (!mask[row + width + col] && !mask[row + 2 * width + col]) below++;
      }
      if (above >= length * 0.62) topEdges[y].push({ start, end });
      if (below >= length * 0.62) bottomEdges[y].push({ start, end });
    }
  }
  const minHeight = Math.max(4, Math.ceil(width * 9e-3));
  const maxHeight = Math.floor(width * 0.075);
  let selected;
  function panel(top, bottom, y, h) {
    const tolerance = Math.max(2, Math.round(h * 0.38));
    const leftShift = Math.abs(top.start - bottom.start), rightShift = Math.abs(top.end - bottom.end);
    const shared = Math.min(top.end, bottom.end) - Math.max(top.start, bottom.start);
    if (Math.min(leftShift, rightShift) > tolerance || Math.max(leftShift, rightShift) > h || shared < Math.max(top.end - top.start, bottom.end - bottom.start) * 0.8)
      return;
    let left = Math.min(top.start, bottom.start), right = Math.max(top.end, bottom.end);
    const extent = (edge, direction) => {
      let last = edge;
      for (let x = edge + direction; x > 0 && x < width - 1; x += direction) {
        if (Math.abs(x - last) > gapLimit + 1) break;
        let count = 0;
        for (let row = y; row < y + h; row++) count += mask[row * width + x];
        if (count >= Math.max(2, h * 0.25)) last = x;
        if (Math.abs(last - edge) > h) return;
      }
      let aligned = 0;
      for (let step = gapLimit + 2; step <= Math.ceil(h * 0.5); step++) {
        const x = last + direction * step;
        if (x < 1 || x >= width - 1) break;
        aligned = mask[y * width + x] && mask[(y + h - 1) * width + x] ? aligned + 1 : 0;
        if (aligned >= 3) return;
      }
      return last;
    };
    const extendedLeft = extent(left, -1), extendedRight = extent(right - 1, 1);
    if (extendedLeft === void 0 || extendedRight === void 0) return;
    left = extendedLeft;
    right = extendedRight + 1;
    const w = right - left;
    if (w < minWidth || w > maxWidth || w / h < 3.4 || w / h > 24) return;
    let area = 0, sustained = 0;
    for (let row = y; row < y + h; row++) {
      let count = 0;
      for (let x = left; x < right; x++) count += mask[row * width + x];
      area += count;
      if (count >= w * 0.3) sustained++;
    }
    if (sustained < h * 0.8 || area < w * h * 0.43 || area > w * h * 0.97)
      return;
    return { x: left, y, width: w, height: h };
  }
  for (let y = 2; y < height - minHeight; y++) {
    for (const top of topEdges[y]) {
      for (let h = minHeight; h <= maxHeight && y + h <= height - 2; h++) {
        for (const bottom of bottomEdges[y + h - 1]) {
          const box = panel(top, bottom, y, h);
          if (!box) continue;
          if (!selected) {
            selected = box;
            continue;
          }
          const x = Math.min(selected.x, box.x), start = Math.min(selected.y, box.y);
          const right = Math.max(
            selected.x + selected.width,
            box.x + box.width
          );
          const end = Math.max(
            selected.y + selected.height,
            box.y + box.height
          );
          if (right - x > Math.max(selected.width, box.width) + 3 || end - start > Math.max(selected.height, box.height) + 2)
            return "ambiguous";
          selected = { x, y: start, width: right - x, height: end - start };
        }
      }
    }
  }
  return selected;
}
function inspectScoreStrips(image) {
  const { width, height, data } = image;
  if (width < 200 || height < 12 || width > 2560 || height > 1024 || data.length !== width * height * 4)
    return { splitGraphic: false };
  const stride = Math.max(1, Math.ceil(width / 540)), w = Math.ceil(width / stride), h = Math.ceil(height / stride);
  const mask = new Uint8Array(w * h);
  const dark = new Uint8Array(mask.length);
  for (let y2 = 0; y2 < h; y2++)
    for (let x2 = 0; x2 < w; x2++) {
      const i = (y2 * stride * width + x2 * stride) * 4, r = data[i], g = data[i + 1], b = data[i + 2], lo = Math.min(r, g, b);
      const hi = Math.max(r, g, b);
      if (hi < 68 && hi - lo < 32) dark[y2 * w + x2] = 1;
      if (lo >= 151 && r + g + b >= 535 && hi - lo < 62)
        mask[y2 * w + x2] = 1;
    }
  const queue = new Int32Array(mask.length);
  const light = mask.slice();
  let candidate;
  let multiple = false;
  let bridged;
  let multipleBridged = false;
  const plaques = [];
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed]) continue;
    let head = 0, tail = 0, left = w, right = 0, top = h, bottom = 0;
    const visit = (index) => {
      if (mask[index]) {
        mask[index] = 0;
        queue[tail++] = index;
      }
    };
    visit(seed);
    while (head < tail) {
      const index = queue[head++], x3 = index % w, y3 = Math.floor(index / w);
      left = Math.min(left, x3);
      right = Math.max(right, x3);
      top = Math.min(top, y3);
      bottom = Math.max(bottom, y3);
      if (x3 > 0) visit(index - 1);
      if (x3 + 1 < w) visit(index + 1);
      if (y3 > 0) visit(index - w);
      if (y3 + 1 < h) visit(index + w);
    }
    const sw = right - left + 1, sh = bottom - top + 1;
    const fill = tail / (sw * sh);
    if (sh >= Math.max(4, w * 0.01) && sh <= w * 0.05 && sw >= sh * 1.4 && sw <= sh * 5 && fill >= 0.48 && fill <= 0.96 && plaques.length < 32)
      plaques.push({ x: left, y: top, width: sw, height: sh });
    if (sw < w * 0.08 || sw > w * 0.52 || sh < w * 9e-3 || sh > w * 0.14 || sw / sh < 1.35 || fill < 0.15 || fill > 0.97 || left === 0 || right === w - 1 || top === 0 || bottom === h - 1)
      continue;
    const rows = new Uint16Array(sh);
    for (let k = 0; k < tail; k++) rows[Math.floor(queue[k] / w) - top]++;
    const compact = sh <= w * 0.075 && sw / sh >= 3.4 && sw / sh <= 24 && fill >= 0.38;
    let first = 0, last = sh - 1;
    if (compact) {
      while (first < last && rows[first] < sw * 0.41) first++;
      while (last > first && rows[last] < sw * 0.41) last--;
    } else {
      let runStart = 0;
      last = -1;
      for (let row = 0; row <= sh; row++) {
        if (row < sh && rows[row] >= sw * 0.41) continue;
        if (row - runStart > last - first + 1) {
          first = runStart;
          last = row - 1;
        }
        runStart = row + 1;
      }
    }
    const rh = last - first + 1;
    if (rh < Math.max(4, w * 9e-3) || sw / rh < 3.4 || sw / rh > 24) continue;
    const x2 = Math.max(0, (left - 1) * stride), y2 = Math.max(0, (top + first - 1) * stride);
    const box2 = {
      x: x2,
      y: y2,
      width: Math.min(width, (right + 2) * stride) - x2,
      height: Math.min(height, (top + last + 2) * stride) - y2
    };
    if (compact) {
      if (candidate) multiple = true;
      else candidate = box2;
    } else {
      if (bridged) multipleBridged = true;
      else bridged = box2;
    }
  }
  const splitGraphic = hasSplitGraphic(plaques, image, stride);
  if (multiple || !candidate && multipleBridged)
    return { splitGraphic, ambiguous: true };
  if (candidate || bridged)
    return { ribbon: candidate ?? bridged, splitGraphic };
  if (splitGraphic) return { splitGraphic };
  const straight = straightRibbon(light, w, h);
  if (straight === "ambiguous") return { splitGraphic, ambiguous: true };
  const panel = straight ?? straightRibbon(dark, w, h);
  if (panel === "ambiguous") return { splitGraphic, ambiguous: true };
  if (!panel) return { splitGraphic };
  if (!straight) {
    let darkPixels = 0, lightPixels = 0;
    for (let y2 = panel.y; y2 < panel.y + panel.height; y2++) {
      for (let x2 = panel.x; x2 < panel.x + panel.width; x2++) {
        darkPixels += dark[y2 * w + x2];
        lightPixels += light[y2 * w + x2];
      }
    }
    const area = panel.width * panel.height;
    if (darkPixels < area * 0.65 || lightPixels < area * 0.035) return { splitGraphic };
  }
  const x = Math.max(0, (panel.x - 1) * stride);
  const y = Math.max(0, (panel.y - 1) * stride);
  const box = {
    x,
    y,
    width: Math.min(width, (panel.x + panel.width + 1) * stride) - x,
    height: Math.min(height, (panel.y + panel.height + 1) * stride) - y
  };
  return straight ? { ribbon: box, splitGraphic } : { darkPanel: box, splitGraphic };
}
export {
  inspectScoreStrips
};
