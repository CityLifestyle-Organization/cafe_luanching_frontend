// Reads an uploaded pass picture and works out where each guest value and the QR go.
// Needs: tesseract.js (reads the labels) and jsqr (finds the sample QR).

const LABELS = {
  name: /guest\s*name|full\s*name/i,
  company: /company|brand/i,
  mobile: /mobile|phone/i,
  entry: /allow\w*\s*ent/i,
  ref: /\b(ref|refer+ence|refer+ed\s*by|invited\s*by)\b/i,
};
const round = (n) => Math.round(n * 10) / 10;
const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;

// background = most common colour of the area, text = the colour furthest from it
function colours(img, x0, y0, x1, y1) {
  const count = new Map();
  const pixels = [];
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(img.height, y1); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(img.width, x1); x++) {
      const i = (y * img.width + x) * 4;
      const c = [img.data[i], img.data[i + 1], img.data[i + 2]];
      pixels.push(c);
      count.set(c.join(), (count.get(c.join()) || 0) + 1);
    }
  }
  const bg = [...count].sort((a, b) => b[1] - a[1])[0][0].split(",").map(Number);
  const far = (c) => c.reduce((sum, v, i) => sum + (v - bg[i]) ** 2, 0);
  pixels.sort((a, b) => far(b) - far(a));
  return { bg: hex(bg), color: hex(pixels[Math.floor(pixels.length * 0.01)]) };
}

function toLines(words) {
  const lines = [];
  [...words].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1).forEach((w) => {
    const mid = (w.y0 + w.y1) / 2;
    const line = lines.find((l) => Math.abs(l.mid - mid) < (w.y1 - w.y0) * 0.7);
    if (line) line.words.push(w);
    else lines.push({ mid, words: [w] });
  });
  lines.forEach((l) => l.words.sort((a, b) => a.x0 - b.x0));
  return lines;
}

// img = ImageData of the picture, words = [{ text, x0, y0, x1, y1 }] in picture pixels
// The code is thin coloured text in a dotted capsule, so it is read again on its own:
// this is the area (in picture pixels) just under the "verification code" line.
export function codeArea(img, words) {
  const head = toLines(words).find((l) => /verification|booking\s*(code|\/)/i.test(l.words.map((w) => w.text).join(" ")));
  if (!head) return null;
  const top = Math.max(...head.words.map((w) => w.y1)) + img.width * 0.045;
  return { left: img.width * 0.33, top, width: img.width * 0.34, height: img.width * 0.085 };
}

export function layoutFromWords(img, words) {
  const W = img.width;
  const H = img.height;
  const lines = toLines(words);
  const rows = {};

  Object.entries(LABELS).forEach(([key, pattern]) => {
    const line = lines.find((l) => pattern.test(l.words.map((w) => w.text).join(" ")));
    if (!line) return;
    // the sample value starts after the widest gap on the row
    let cut = line.words.length;
    let widest = W * 0.1;
    for (let i = 1; i < line.words.length; i++) {
      const gap = line.words[i].x0 - line.words[i - 1].x1;
      if (gap > widest) [widest, cut] = [gap, i];
    }
    rows[key] = { label: line.words.slice(0, cut), value: line.words.slice(cut), mid: line.mid };
  });

  const values = Object.values(rows).flatMap((r) => r.value);
  const right = values.length ? Math.max(...values.map((w) => w.x1)) : W * 0.85;
  const heights = values.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  const textH = heights[Math.floor(heights.length / 2)] || W * 0.025;
  const size = round((textH / 0.75 / W) * 100);
  const fields = {};

  Object.keys(LABELS).forEach((key) => {
    const row = rows[key];
    if (!row) {
      fields[key] = { show: false };
      return;
    }
    const left = Math.max(...row.label.map((w) => w.x1)) + W * 0.03;
    const mid = row.value.length
      ? (Math.min(...row.value.map((w) => w.y0)) + Math.max(...row.value.map((w) => w.y1))) / 2
      : row.mid;
    const sample = row.value.map((w) => w.text).join(" ");
    fields[key] = {
      x: round(((left + right) / 2 / W) * 100),
      y: round((mid / H) * 100),
      w: round(((right - left) / W) * 100),
      size,
      align: "right",
      show: true,
      prefix: /^admit/i.test(sample) ? "Admit " : "",
      ...colours(img, left, mid - textH, right, mid + textH),
    };
  });

  // booking code: the number written under the "verification code" line
  fields.code = { show: false };
  const head = lines.find((l) => /verification|booking\s*(code|\/)/i.test(l.words.map((w) => w.text).join(" ")));
  if (head) {
    const bottom = Math.max(...head.words.map((w) => w.y1));
    const code = words.find((w) => /\d{4,}/.test(w.text) && w.y0 > bottom && w.y0 - bottom < W * 0.15);
    if (code) {
      // the OCR box can include the dotted capsule, so the size comes from the row text
      const codeSize = round(size * 2.1);
      const width = W * 0.3;
      const cx = (code.x0 + code.x1) / 2;
      fields.code = {
        x: round((cx / W) * 100),
        y: round((((code.y0 + code.y1) / 2 - W * 0.01) / H) * 100),
        w: round((width / W) * 100),
        size: codeSize,
        align: "center",
        show: true,
        ...colours(img, cx - width / 2, code.y0, cx + width / 2, code.y1),
      };
    }
  }
  // Save / Share buttons printed on the picture: remember where they are, so they can be
  // made clickable. The two sit side by side, so one gives the other's place.
  const centre = (pattern) => {
    const found = words.filter((w) => w.y0 > H * 0.6 && pattern.test(w.text));
    if (!found.length) return null;
    const line = lines.find((l) => l.words.includes(found[0]));
    const i = line.words.indexOf(found[0]);
    const pair = line.words.slice(i, i + 2); // "Save/ Print", "Share Link"
    return {
      x: (pair[0].x0 + pair[pair.length - 1].x1) / 2,
      y: (found[0].y0 + found[0].y1) / 2,
    };
  };
  const save = centre(/^save/i);
  const share = centre(/^share/i);
  const button = (at, other) => {
    const x = at ? at.x : other && W - other.x;
    const y = (at || other)?.y;
    return x ? { x: round((x / W) * 100), y: round((y / H) * 100), w: 36, h: 11, show: true } : { show: false };
  };
  fields.save = button(save, share);
  fields.share = button(share, save);
  return fields;
}

export function qrFromImage(jsQR, img) {
  const found = jsQR(img.data, img.width, img.height);
  if (!found) return null;
  const l = found.location;
  const corners = [l.topLeftCorner, l.topRightCorner, l.bottomLeftCorner, l.bottomRightCorner];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return {
    x: round(((minX + maxX) / 2 / img.width) * 100),
    y: round(((minY + maxY) / 2 / img.height) * 100),
    // a little larger, so the sample QR is fully hidden
    size: round((((maxX - minX) * 1.08) / img.width) * 100),
  };
}

const toWords = (data, scale) =>
  (data.blocks || [])
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
    .map((w) => ({ text: w.text, x0: w.bbox.x0 / scale, y0: w.bbox.y0 / scale, x1: w.bbox.x1 / scale, y1: w.bbox.y1 / scale }));

export async function detectPass(url) {
  const [{ createWorker }, { default: jsQR }] = await Promise.all([import("tesseract.js"), import("jsqr")]);
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = url;
  await image.decode();

  const draw = (scale) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth * scale;
    canvas.height = image.naturalHeight * scale;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, data: () => ctx.getImageData(0, 0, canvas.width, canvas.height) };
  };
  const original = draw(1).data();
  // small text is read far better when enlarged
  const scale = Math.max(1, Math.min(3, 1600 / image.naturalWidth));

  const worker = await createWorker("eng");
  try {
    await worker.setParameters({ tessedit_pageseg_mode: "6" });
    const { data } = await worker.recognize(draw(scale).canvas, {}, { blocks: true });
    const words = toWords(data, scale);
    const area = codeArea(original, words);
    if (area) {
      const rectangle = Object.fromEntries(Object.entries(area).map(([k, v]) => [k, Math.round(v * scale)]));
      await worker.setParameters({ tessedit_pageseg_mode: "7" });
      const code = await worker.recognize(draw(scale).canvas, { rectangle }, { blocks: true });
      words.push(...toWords(code.data, scale));
    }
    return { fields: layoutFromWords(original, words), qr: qrFromImage(jsQR, original) };
  } finally {
    await worker.terminate();
  }
}
