import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { apiKeyPath, ponsHome, walletPath } from "./paths.mjs";
import { registerSecret } from "./redact.mjs";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

export function ensureHome() {
  const dir = ponsHome();
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  try {
    chmodSync(dir, DIR_MODE);
  } catch {
    // Best-effort on platforms that ignore POSIX modes.
  }
  return dir;
}

export function walletExists() {
  return existsSync(walletPath());
}

export function loadWallet() {
  const envKey = process.env.PONS_PRIVATE_KEY;
  if (envKey && envKey.trim()) {
    return accountFromPrivateKey(envKey.trim(), "env:PONS_PRIVATE_KEY");
  }
  const file = walletPath();
  if (!existsSync(file)) {
    throw new Error(
      `No wallet found. Run: node scripts/pons.mjs init  (expected ${file} or PONS_PRIVATE_KEY)`,
    );
  }
  return loadWalletFromFile();
}

export function createWalletIfNeeded() {
  ensureHome();
  const file = walletPath();
  if (existsSync(file)) {
    const existing = loadWalletFromFile();
    return { created: false, address: existing.address, path: file };
  }
  const privateKey = generatePrivateKey();
  registerSecret(privateKey);
  const account = privateKeyToAccount(privateKey);
  const payload = {
    address: account.address,
    privateKey,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, { mode: FILE_MODE });
  chmodSync(file, FILE_MODE);
  return { created: true, address: account.address, path: file };
}

export function loadWalletFromFile() {
  const file = walletPath();
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const privateKey = raw.privateKey || raw.private_key;
  if (!privateKey) {
    throw new Error(`Wallet file is missing a private key field: ${file}`);
  }
  const account = accountFromPrivateKey(privateKey, file);
  if (raw.address && raw.address.toLowerCase() !== account.address.toLowerCase()) {
    throw new Error("Wallet file address does not match the stored private key");
  }
  return account;
}

export function publicWalletInfo() {
  if (process.env.PONS_PRIVATE_KEY && process.env.PONS_PRIVATE_KEY.trim()) {
    const account = accountFromPrivateKey(process.env.PONS_PRIVATE_KEY.trim(), "env:PONS_PRIVATE_KEY");
    return { address: account.address, source: "env:PONS_PRIVATE_KEY" };
  }
  if (!walletExists()) return null;
  const account = loadWalletFromFile();
  return { address: account.address, source: walletPath() };
}

export function loadApiKey() {
  const envKey = process.env.PONS_API_KEY;
  if (envKey && envKey.trim()) {
    registerSecret(envKey.trim());
    return envKey.trim();
  }
  const file = apiKeyPath();
  if (!existsSync(file)) return null;
  const value = readFileSync(file, "utf8").trim();
  if (value) registerSecret(value);
  return value || null;
}

export function saveApiKey(key) {
  if (!key || typeof key !== "string" || !key.trim()) {
    throw new Error("API key is empty");
  }
  const trimmed = key.trim();
  registerSecret(trimmed);
  if (!trimmed.startsWith("pons_live_")) {
    throw new Error("API key does not look like a Pons key (expected pons_live_ prefix)");
  }
  ensureHome();
  const file = apiKeyPath();
  writeFileSync(file, `${trimmed}\n`, { mode: FILE_MODE });
  chmodSync(file, FILE_MODE);
  return file;
}

export function apiKeyPresent() {
  return Boolean(loadApiKey());
}

function accountFromPrivateKey(privateKey, source) {
  let key = privateKey.trim();
  if (!key.startsWith("0x")) key = `0x${key}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error(`Stored private key from ${source} is not a 32-byte hex value`);
  }
  const account = privateKeyToAccount(key);
  registerSecret(key);
  return {
    address: account.address,
    account,
    source,
    // Callers that need to sign must read this field and must never log the object.
    _signKey: key,
  };
}
