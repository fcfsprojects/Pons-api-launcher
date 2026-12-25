const BOOLEAN_FLAGS = new Set([
  "help",
  "dry-run",
  "confirm",
  "preview-only",
  "save",
  "force",
  "buyback",
  "json",
  "yes",
]);

export function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      let key;
      let value;
      if (eq !== -1) {
        key = body.slice(0, eq);
        value = body.slice(eq + 1);
      } else {
        key = body;
        if (BOOLEAN_FLAGS.has(key)) {
          value = true;
        } else {
          const next = argv[i + 1];
          if (next == null || next.startsWith("--")) {
            value = true;
          } else {
            value = next;
            i += 1;
          }
        }
      }
      out.flags[normalizeFlag(key)] = value;
      continue;
    }
    if (token.startsWith("-") && token.length === 2) {
      const short = token.slice(1);
      const map = { h: "help", n: "name", s: "symbol", i: "image", y: "confirm" };
      const key = map[short] || short;
      if (BOOLEAN_FLAGS.has(key) || short === "h" || short === "y") {
        out.flags[key] = true;
      } else {
        const next = argv[i + 1];
        if (next == null || next.startsWith("-")) {
          throw new Error(`Flag -${short} requires a value`);
        }
        out.flags[key] = next;
        i += 1;
      }
      continue;
    }
    out._.push(token);
  }
  return out;
}

function normalizeFlag(key) {
  if (key === "creator-tax-bps" || key === "tax") return "tax";
  if (key === "creator_tax_bps") return "tax";
  if (key === "dryrun") return "dry-run";
  if (key === "preview") return "preview-only";
  return key;
}

export function flagString(flags, name) {
  const value = flags[name];
  if (value == null || value === true) return undefined;
  return String(value);
}

export function flagBool(flags, name) {
  return flags[name] === true || flags[name] === "true" || flags[name] === "1";
}

export function flagInt(flags, name, fallback) {
  const raw = flags[name];
  if (raw == null || raw === true) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new Error(`--${name} must be an integer`);
  }
  return n;
}
