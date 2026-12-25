const NAME_RE = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;
const SYMBOL_RE = /^[A-Za-z0-9]{1,10}$/;

export const DEFAULT_CREATOR_TAX_BPS = 200;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_PX = 4096;

export function sanitizeName(input) {
  const cleaned = String(input ?? "")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32)
    .trim();
  return cleaned;
}

export function sanitizeSymbol(input) {
  return String(input ?? "")
    .replace(/[^A-Za-z0-9]+/g, "")
    .toUpperCase()
    .slice(0, 10);
}

export function validateName(name) {
  if (!name || typeof name !== "string") {
    throw new Error("name is required");
  }
  if (name.length > 32) {
    throw new Error("name must be at most 32 characters");
  }
  if (!NAME_RE.test(name)) {
    throw new Error("name may contain only letters, digits, and single spaces");
  }
  return name;
}

export function validateSymbol(symbol) {
  if (!symbol || typeof symbol !== "string") {
    throw new Error("symbol is required");
  }
  const upper = symbol.toUpperCase();
  if (!SYMBOL_RE.test(upper)) {
    throw new Error("symbol must be 1-10 letters or digits");
  }
  return upper;
}

export function validateTaxBps(value) {
  const n = value == null ? DEFAULT_CREATOR_TAX_BPS : Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1000) {
    throw new Error("creator_tax_bps must be an integer from 0 to 1000");
  }
  return n;
}

export function validatePairToken(pair) {
  if (pair == null || pair === "" || pair === "ETH") return "ETH";
  if (/^0x[0-9a-fA-F]{40}$/.test(pair)) return pair;
  throw new Error('pair_token must be "ETH" or an address from GET /v1/quote-assets');
}

export function collectSocials(flags) {
  const socials = {};
  for (const key of ["twitter", "telegram", "discord", "website", "farcaster"]) {
    const value = flags[key];
    if (typeof value === "string" && value.trim()) socials[key] = value.trim();
  }
  return Object.keys(socials).length ? socials : undefined;
}

export function buildLaunchBody({
  name,
  symbol,
  imageBase64,
  creatorTaxBps,
  pairToken,
  buybackEnabled,
  socials,
}) {
  const body = {
    name: validateName(name),
    symbol: validateSymbol(symbol),
    image_base64: imageBase64,
    creator_tax_bps: validateTaxBps(creatorTaxBps),
  };
  const pair = validatePairToken(pairToken);
  if (pair !== "ETH") body.pair_token = pair;
  if (buybackEnabled) body.buyback_enabled = true;
  if (socials) body.socials = socials;
  return body;
}
