import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import fs from "fs";

const require = createRequire(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../server/package.json")
);
const sharp = require("sharp");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const defaultSource =
  "C:/Users/Marvelous/.cursor/projects/e-extension-extension/assets/c__Users_Marvelous_AppData_Roaming_Cursor_User_workspaceStorage_b94863baaf29a0c22b4bd46e0dedc0b0_images_5807607829823688656-3d579318-2fd4-410c-84d4-f8d3be473111.png";

const source = process.argv[2] || defaultSource;
const outDir = path.join(root, "icons");
const sizes = [16, 48, 128];

/** How much of the square the shield fills (higher = larger in toolbar). */
const ICON_FILL = 0.94;

/** Make white / light JPEG background transparent; soften edges. */
function keyOutWhite(rgba, width, height) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;

      if (max >= 248 && sat <= 0.12) {
        rgba[i + 3] = 0;
        continue;
      }
      if (max >= 220 && sat <= 0.1) {
        const edge = (255 - max) / 35;
        rgba[i + 3] = Math.round(rgba[i + 3] * Math.min(1, edge));
      }
    }
  }
  return rgba;
}

async function emblemWithTransparency(inputBuffer) {
  const { data, info } = await sharp(inputBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  keyOutWhite(data, info.width, info.height);

  return sharp(data, {
    raw: {
      width: info.width,
      height: info.height,
      channels: 4,
    },
  }).png();
}

/** Crop to visible pixels so resize can fill the icon square better. */
async function cropToOpaqueBounds(pngBuffer, pad = 8) {
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let minX = info.width;
  let minY = info.height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const a = data[(y * info.width + x) * 4 + 3];
      if (a > 24) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return pngBuffer;

  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const width = Math.min(info.width - left, maxX - minX + 1 + pad * 2);
  const height = Math.min(info.height - top, maxY - minY + 1 + pad * 2);

  return sharp(pngBuffer)
    .extract({ left, top, width, height })
    .png()
    .toBuffer();
}

async function loadEmblemBuffer() {
  const fallback = path.join(outDir, "icon128.png");

  if (fs.existsSync(source)) {
    const meta = await sharp(source).rotate().metadata();
    const halfW = Math.floor(meta.width / 2);
    const cropped = await sharp(source)
      .rotate()
      .extract({
        left: 0,
        top: 0,
        width: halfW,
        height: meta.height,
      })
      .png()
      .toBuffer();
    const transparent = await emblemWithTransparency(cropped);
    return cropToOpaqueBounds(await transparent.png().toBuffer());
  }

  if (fs.existsSync(fallback)) {
    console.log("Source image missing — reprocessing", fallback);
    const transparent = await emblemWithTransparency(
      await sharp(fallback).png().toBuffer()
    );
    return cropToOpaqueBounds(await transparent.png().toBuffer());
  }

  throw new Error("No source image or icons/icon128.png found");
}

const emblemBuffer = await loadEmblemBuffer();

for (const size of sizes) {
  const out = path.join(outDir, `icon${size}.png`);
  const inner = Math.max(1, Math.round(size * ICON_FILL));

  await sharp(emblemBuffer)
    .resize(inner, inner, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .extend({
      top: Math.floor((size - inner) / 2),
      bottom: Math.ceil((size - inner) / 2),
      left: Math.floor((size - inner) / 2),
      right: Math.ceil((size - inner) / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toFile(out);

  console.log("Wrote", out, `(${inner}/${size}px fill)`);
}

console.log("Done — reload extension in chrome://extensions");
