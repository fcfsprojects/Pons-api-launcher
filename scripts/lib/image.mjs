import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import { MAX_IMAGE_BYTES, MAX_IMAGE_PX } from "./validate.mjs";
import { logoCacheDir } from "./paths.mjs";
import { ensureHome } from "./wallet.mjs";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function detectImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    throw new Error("Image data is empty or too small");
  }
  if (buffer.subarray(0, 8).equals(PNG_SIG)) {
    return { mime: "image/png", ...pngSize(buffer) };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ...jpegSize(buffer) };
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ...webpSize(buffer) };
  }
  throw new Error("Image must be PNG, JPEG, or WebP");
}

export function inspectImage(buffer) {
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`Image is larger than 5 MB (${buffer.length} bytes)`);
  }
  const info = detectImage(buffer);
  if (info.width > MAX_IMAGE_PX || info.height > MAX_IMAGE_PX) {
    throw new Error(
      `Image is ${info.width}x${info.height}; Pons allows at most ${MAX_IMAGE_PX}x${MAX_IMAGE_PX}`,
    );
  }
  return {
    ...info,
    bytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
    base64: buffer.toString("base64"),
  };
}

export async function loadImage(source) {
  if (!source || typeof source !== "string") {
    throw new Error("image is required (local path or http/https URL)");
  }
  if (/^https?:\/\//i.test(source)) {
    return downloadImage(source);
  }
  if (!existsSync(source)) {
    throw new Error(`Image file not found: ${source}`);
  }
  const buffer = readFileSync(source);
  return { source, ...inspectImage(buffer) };
}

export async function downloadImage(url) {
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "pons-api-launcher/1.0", Accept: "image/png,image/jpeg,image/webp,image/*;q=0.8,*/*;q=0.5" },
  });
  if (!res.ok) {
    throw new Error(`Failed to download image (${res.status}) from ${url}`);
  }
  const arrayBuf = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const inspected = inspectImage(buffer);
  ensureHome();
  const dir = logoCacheDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ext = inspected.mime === "image/png" ? ".png" : inspected.mime === "image/webp" ? ".webp" : ".jpg";
  const cached = `${dir}/${inspected.sha256}${ext}`;
  writeFileSync(cached, buffer, { mode: 0o600 });
  return { source: url, cachedPath: cached, ...inspected };
}

export function guessImageFromPath(path) {
  const ext = extname(path).toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return true;
  return false;
}

function pngSize(buffer) {
  if (buffer.length < 24) throw new Error("PNG is truncated");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function jpegSize(buffer) {
  let offset = 2;
  while (offset < buffer.length - 8) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const size = buffer.readUInt16BE(offset + 2);
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + size;
  }
  throw new Error("Could not read JPEG dimensions");
}

function webpSize(buffer) {
  const chunk = buffer.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buffer.length >= 30) {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunk === "VP8 " && buffer.length >= 30) {
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buffer.length >= 25) {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error("Could not read WebP dimensions");
}
