const API_KEY_RE = /pons_live_[A-Za-z0-9._-]+/g;
const BEARER_RE = /Bearer\s+\S+/gi;

const registered = new Set();

export function registerSecret(value) {
  if (value && typeof value === "string" && value.trim()) {
    registered.add(value.trim());
    if (value.trim().startsWith("0x")) registered.add(value.trim().slice(2));
  }
}

export function redactSecrets(value) {
  if (value == null) return value;
  let text = typeof value === "string" ? value : String(value);
  text = text.replace(BEARER_RE, "Bearer [redacted]");
  text = text.replace(API_KEY_RE, "pons_live_[redacted]");
  for (const secret of registered) {
    if (secret.length >= 16) text = text.split(secret).join("[redacted-secret]");
  }
  return text;
}

export function looksLikeSecret(value) {
  if (!value || typeof value !== "string") return false;
  if (/pons_live_/i.test(value)) return true;
  for (const secret of registered) {
    if (secret && value.includes(secret)) return true;
  }
  return false;
}

export function assertNoSecretsInOutput(text) {
  const raw = String(text ?? "");
  if (/pons_live_[A-Za-z0-9._-]+/.test(raw) || /Bearer\s+pons_live_/i.test(raw)) {
    throw new Error("Refusing to print output that appears to contain an API key");
  }
  for (const secret of registered) {
    if (secret.length >= 16 && raw.includes(secret)) {
      throw new Error("Refusing to print output that appears to contain a registered secret");
    }
  }
}

export function safeLog(message) {
  const text = redactSecrets(message);
  assertNoSecretsInOutput(text);
  console.log(text);
}

export function safeError(message) {
  const text = redactSecrets(message);
  assertNoSecretsInOutput(text);
  console.error(text);
}
