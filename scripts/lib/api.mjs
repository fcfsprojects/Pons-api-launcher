import { redactSecrets } from "./redact.mjs";

export const API_BASE = "https://launchapi.ponsfamily.com/v1";
export const USER_AGENT = "pons-api-launcher/1.0";
export const PONS_PAGE = (token) => `https://ponsfamily.com/launchpad?token=${token}`;
export const EXPLORER_TOKEN = (token) => `https://robinhoodchain.blockscout.com/token/${token}`;
export const EXPLORER_TX = (hash) => `https://robinhoodchain.blockscout.com/tx/${hash}`;

export function publicHeaders() {
  return {
    "User-Agent": USER_AGENT,
    Accept: "application/json",
  };
}

export function authHeaders(apiKey, extra = {}) {
  if (!apiKey) throw new Error("PONS_API_KEY is not set and no local api-key file was found");
  return {
    ...publicHeaders(),
    Authorization: `Bearer ${apiKey}`,
    ...extra,
  };
}

export function describeRequest({ method, path, headers, body, idempotencyKey }) {
  const safeHeaders = { ...headers };
  if (safeHeaders.Authorization) safeHeaders.Authorization = "Bearer [redacted]";
  const safeBody = body
    ? {
        ...body,
        image_base64: body.image_base64
          ? `[base64 ${body.image_base64.length} chars omitted]`
          : undefined,
      }
    : undefined;
  return {
    method,
    url: `${API_BASE}${path}`,
    headers: safeHeaders,
    idempotency_key: idempotencyKey || undefined,
    body: safeBody,
  };
}

export async function apiRequest({ method, path, apiKey, body, idempotencyKey, auth = false }) {
  const headers = auth ? authHeaders(apiKey, body ? { "Content-Type": "application/json" } : {}) : publicHeaders();
  if (body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { error: { code: "invalid_json", message: redactSecrets(text).slice(0, 300) } };
  }

  return {
    ok: res.ok,
    status: res.status,
    retryAfter: res.headers.get("retry-after"),
    json,
  };
}

export function apiErrorMessage(result) {
  const err = result?.json?.error;
  if (err?.code) {
    const retry = err.retry_after ?? result.retryAfter;
    return `${err.code}: ${err.message || "request failed"}${retry ? ` (retry_after=${retry}s)` : ""}`;
  }
  return `HTTP ${result.status}`;
}

export async function getStatus() {
  return apiRequest({ method: "GET", path: "/status" });
}

export async function getQuoteAssets() {
  return apiRequest({ method: "GET", path: "/quote-assets" });
}

export async function getLimits(apiKey) {
  return apiRequest({ method: "GET", path: "/account/limits", apiKey, auth: true });
}

export async function previewLaunch(apiKey, body) {
  return apiRequest({
    method: "POST",
    path: "/launches/preview",
    apiKey,
    auth: true,
    body,
  });
}

export async function submitLaunch(apiKey, body, idempotencyKey) {
  return apiRequest({
    method: "POST",
    path: "/launches",
    apiKey,
    auth: true,
    body,
    idempotencyKey,
  });
}

export async function getLaunch(apiKey, id) {
  return apiRequest({
    method: "GET",
    path: `/launches/${encodeURIComponent(id)}`,
    apiKey,
    auth: true,
  });
}

export async function listOwnLaunches(apiKey, { status, limit, cursor } = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (limit) params.set("limit", String(limit));
  if (cursor) params.set("cursor", cursor);
  const qs = params.toString();
  return apiRequest({
    method: "GET",
    path: `/launches${qs ? `?${qs}` : ""}`,
    apiKey,
    auth: true,
  });
}

export async function listWalletLaunches(address, { limit, cursor } = {}) {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (cursor) params.set("cursor", cursor);
  const qs = params.toString();
  return apiRequest({
    method: "GET",
    path: `/wallets/${encodeURIComponent(address)}/launches${qs ? `?${qs}` : ""}`,
  });
}

export async function pollLaunch(apiKey, id, { timeoutMs = 180000 } = {}) {
  const started = Date.now();
  let delay = 2000;
  while (Date.now() - started < timeoutMs) {
    const result = await getLaunch(apiKey, id);
    if (!result.ok) {
      throw new Error(`Failed to poll launch ${id}: ${apiErrorMessage(result)}`);
    }
    const launch = result.json;
    const status = launch?.status;
    if (status === "confirmed" || status === "failed" || status === "expired") {
      return launch;
    }
    delay = Math.max(500, Number(launch?.poll_after_ms) || delay);
    await sleep(delay);
  }
  throw new Error(`Timed out polling launch ${id}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
