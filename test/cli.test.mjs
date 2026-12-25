import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "../scripts/lib/args.mjs";
import { buildLaunchBody, sanitizeName, sanitizeSymbol, validateTaxBps } from "../scripts/lib/validate.mjs";
import { describeRequest } from "../scripts/lib/api.mjs";
import { inspectImage } from "../scripts/lib/image.mjs";
import { classifyUrl } from "../scripts/lib/from-url.mjs";
import { redactSecrets } from "../scripts/lib/redact.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function run(args, env = {}) {
  return spawnSync(process.execPath, ["scripts/pons.mjs", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

describe("arg parsing", () => {
  it("parses launch flags", () => {
    const parsed = parseArgs([
      "launch",
      "--name",
      "Night Orchard",
      "--symbol",
      "ORCHARD",
      "--image",
      "./logo.png",
      "--tax",
      "200",
      "--dry-run",
    ]);
    assert.equal(parsed._[0], "launch");
    assert.equal(parsed.flags.name, "Night Orchard");
    assert.equal(parsed.flags.symbol, "ORCHARD");
    assert.equal(parsed.flags.image, "./logo.png");
    assert.equal(parsed.flags.tax, "200");
    assert.equal(parsed.flags["dry-run"], true);
  });
});

describe("validation and request building", () => {
  it("sanitizes name and symbol", () => {
    assert.equal(sanitizeName("Night Orchard!!!"), "Night Orchard");
    assert.equal(sanitizeSymbol("$orch-ard"), "ORCHARD");
  });

  it("defaults creator tax to 200 and builds the documented body", () => {
    const body = buildLaunchBody({
      name: "Night Orchard",
      symbol: "orchard",
      imageBase64: "abc",
    });
    assert.deepEqual(body, {
      name: "Night Orchard",
      symbol: "ORCHARD",
      image_base64: "abc",
      creator_tax_bps: 200,
    });
    assert.equal(validateTaxBps(0), 0);
  });

  it("omits the API key from a described request", () => {
    const described = describeRequest({
      method: "POST",
      path: "/launches",
      headers: {
        Authorization: "Bearer pons_live_supersecret",
        "Content-Type": "application/json",
      },
      body: { name: "A", symbol: "A", image_base64: "xxxx", creator_tax_bps: 200 },
    });
    const dumped = JSON.stringify(described);
    assert.equal(dumped.includes("pons_live_supersecret"), false);
    assert.equal(described.headers.Authorization, "Bearer [redacted]");
    assert.match(described.body.image_base64, /omitted/);
  });

  it("reads a 1x1 PNG", () => {
    const info = inspectImage(PNG_1X1);
    assert.equal(info.mime, "image/png");
    assert.equal(info.width, 1);
    assert.equal(info.height, 1);
  });

  it("classifies tweet and website URLs", () => {
    assert.equal(classifyUrl("https://x.com/foo/status/1").kind, "tweet");
    assert.equal(classifyUrl("https://example.com/path").kind, "website");
  });

  it("redacts API keys", () => {
    assert.equal(redactSecrets("Authorization Bearer pons_live_abc123"), "Authorization Bearer [redacted]");
  });
});

describe("CLI wallet and dry-run", () => {
  let home;
  let imagePath;

  before(() => {
    home = mkdtempSync(join(tmpdir(), "pons-launcher-"));
    imagePath = join(home, "logo.png");
    writeFileSync(imagePath, PNG_1X1);
  });

  it("generates a wallet, prints only the address, and sets mode 600", () => {
    const result = run(["init"], { PONS_HOME: home, PONS_PRIVATE_KEY: "", PONS_API_KEY: "" });
    assert.equal(result.status, 0, result.stderr);
    const walletFile = join(home, "wallet.json");
    const wallet = JSON.parse(readFileSync(walletFile, "utf8"));
    assert.match(wallet.address, /^0x[0-9a-fA-F]{40}$/);
    assert.match(wallet.privateKey, /^0x[0-9a-fA-F]{64}$/);
    assert.equal(result.stdout.includes(wallet.privateKey), false);
    assert.equal(result.stdout.includes(wallet.privateKey.slice(2)), false);
    assert.match(result.stdout, new RegExp(wallet.address, "i"));
    const mode = statSync(walletFile).mode & 0o777;
    assert.equal(mode, 0o600);
  });

  it("does not overwrite an existing wallet", () => {
    const walletFile = join(home, "wallet.json");
    const before = readFileSync(walletFile, "utf8");
    const result = run(["init"], { PONS_HOME: home });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(walletFile, "utf8"), before);
    assert.match(result.stdout, /already exists/);
  });

  it("dry-run prints the request without an API key or private key", () => {
    const wallet = JSON.parse(readFileSync(join(home, "wallet.json"), "utf8"));
    const result = run(
      ["launch", "--name", "Night Orchard", "--symbol", "ORCHARD", "--image", imagePath, "--dry-run"],
      { PONS_HOME: home, PONS_API_KEY: "", PONS_PRIVATE_KEY: "" },
    );
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /DRY RUN/);
    assert.match(result.stdout, /Night Orchard/);
    assert.match(result.stdout, /ORCHARD/);
    assert.match(result.stdout, /creator_tax_bps": 200/);
    assert.equal(result.stdout.includes("pons_live_"), false);
    assert.equal(result.stdout.includes(wallet.privateKey), false);
    assert.match(result.stdout, /launches\/preview/);
  });

  it("refuses a live launch without an API key", () => {
    const result = run(
      ["launch", "--name", "Night Orchard", "--symbol", "ORCHARD", "--image", imagePath, "--preview-only"],
      { PONS_HOME: home, PONS_API_KEY: "" },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /No API key/);
  });

  it("prints help", () => {
    const result = run(["help"]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /pons-api-launcher/);
  });

  it("does not save or print an invalid API key", () => {
    const result = run(["key", "--save"], {
      PONS_HOME: home,
      PONS_API_KEY: "pons_live_thisisnotarealkey",
    });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout.includes("pons_live_thisisnotarealkey"), false);
    assert.equal(result.stderr.includes("pons_live_thisisnotarealkey"), false);
  });
});
