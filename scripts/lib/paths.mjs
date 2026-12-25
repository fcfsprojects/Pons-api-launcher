import { homedir } from "node:os";
import { join } from "node:path";

export const DEFAULT_HOME_DIRNAME = ".pons-launcher";

export function ponsHome() {
  const override = process.env.PONS_HOME;
  if (override && override.trim()) return override.trim();
  return join(homedir(), DEFAULT_HOME_DIRNAME);
}

export function walletPath() {
  return join(ponsHome(), "wallet.json");
}

export function apiKeyPath() {
  return join(ponsHome(), "api-key");
}

export function logoCacheDir() {
  return join(ponsHome(), "logo-cache");
}
