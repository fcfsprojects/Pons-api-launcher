#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseArgs, flagBool, flagInt, flagString } from "./lib/args.mjs";
import {
  API_BASE,
  EXPLORER_TOKEN,
  EXPLORER_TX,
  PONS_PAGE,
  apiErrorMessage,
  describeRequest,
  getLimits,
  getQuoteAssets,
  getStatus,
  listOwnLaunches,
  listWalletLaunches,
  pollLaunch,
  previewLaunch,
  submitLaunch,
} from "./lib/api.mjs";
import { claimEthFees, readFeeBalances } from "./lib/fees.mjs";
import { suggestFromUrl } from "./lib/from-url.mjs";
import { loadImage } from "./lib/image.mjs";
import { apiKeyPath, walletPath } from "./lib/paths.mjs";
import { registerSecret, safeError, safeLog } from "./lib/redact.mjs";
import {
  DEFAULT_CREATOR_TAX_BPS,
  buildLaunchBody,
  collectSocials,
  sanitizeName,
  sanitizeSymbol,
} from "./lib/validate.mjs";
import {
  apiKeyPresent,
  createWalletIfNeeded,
  loadApiKey,
  loadWallet,
  publicWalletInfo,
  saveApiKey,
} from "./lib/wallet.mjs";

const HELP = `pons-api-launcher — generate a local wallet and launch Pons v3 tokens

Usage:
  node scripts/pons.mjs <command> [options]

Commands:
  init                 Create ~/.pons-launcher/wallet.json (chmod 600) if missing
  key                  Show API-key setup steps; optionally save PONS_API_KEY
  status               Public GET /v1/status
  limits               GET /v1/account/limits (needs API key)
  quote-assets         Public GET /v1/quote-assets
  suggest --url <url>  Suggest name/ticker/image from a tweet or website
  launch               Preview, then launch one token
  launches             List launches for this wallet (or --address)
  fees                 Read claimable escrow balances
  claim                Claim ETH fees from the escrow (needs gas ETH)
  help                 Show this help

Launch options:
  --name <name>              Token name (letters, digits, single spaces, max 32)
  --symbol <ticker>          Token ticker (letters/digits, max 10)
  --image <path-or-url>      PNG/JPEG/WebP logo
  --url <tweet-or-website>   Derive missing name/symbol/image from a link
  --tax <bps>                creator_tax_bps, default ${DEFAULT_CREATOR_TAX_BPS} (2%)
  --pair <ETH|address>       Pair token, default ETH
  --twitter --telegram --discord --website --farcaster
  --buyback                  Set buyback_enabled true
  --dry-run                  Print the request; do not send; API key not required
  --preview-only             Call POST /v1/launches/preview and stop
  --confirm                  Required to submit a real launch
  --idempotency-key <id>     Optional Idempotency-Key (generated if omitted)

Safety:
  Never prints private keys, seed phrases, or API keys.
  A real launch requires --confirm after the user approves the preview.
`;

export async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  const command = parsed._[0] || (flagBool(parsed.flags, "help") ? "help" : "help");
  if (flagBool(parsed.flags, "help") && command !== "help") {
    safeLog(HELP);
    return 0;
  }

  switch (command) {
    case "help":
    case "--help":
    case "-h":
      safeLog(HELP);
      return 0;
    case "init":
      return cmdInit();
    case "key":
      return cmdKey(parsed.flags);
    case "status":
      return cmdStatus();
    case "limits":
      return cmdLimits();
    case "quote-assets":
      return cmdQuoteAssets();
    case "suggest":
      return cmdSuggest(parsed.flags);
    case "launch":
      return cmdLaunch(parsed.flags);
    case "launches":
      return cmdLaunches(parsed.flags);
    case "fees":
      return cmdFees(parsed.flags);
    case "claim":
      return cmdClaim(parsed.flags);
    default:
      throw new Error(`Unknown command: ${command}\n\n${HELP}`);
  }
}

async function cmdInit() {
  const result = createWalletIfNeeded();
  const status = await getStatus();
  safeLog(result.created ? "Created a new local wallet." : "Wallet already exists.");
  safeLog(`address: ${result.address}`);
  safeLog(`wallet_file: ${result.path}`);
  safeLog("permissions: owner read/write only (chmod 600)");
  safeLog("The private key was written to that file and was not printed.");
  safeLog("Back up the file somewhere the human controls. A lost key means lost fee access.");
  if (status.ok) {
    safeLog(`pons_accepting_launches: ${status.json.accepting_launches}`);
    safeLog(`pons_keys_open: ${status.json.keys_open}`);
  } else {
    safeLog(`Could not read GET /v1/status: ${apiErrorMessage(status)}`);
  }
  safeLog("Next: create an API key for this address (node scripts/pons.mjs key).");
  return 0;
}

async function cmdKey(flags) {
  const wallet = publicWalletInfo();
  const status = await getStatus();
  safeLog("Pons API keys are created on the website, not through the Launch API.");
  safeLog("Official docs: keys are created, listed, and revoked only on ponsfamily.com.");
  safeLog("");
  safeLog("Steps:");
  safeLog("1. Run `node scripts/pons.mjs init` and note the public address only.");
  safeLog("2. The human imports that wallet into a browser wallet from the local file:");
  safeLog(`   ${walletPath()}`);
  safeLog("   Do not paste the private key into chat, logs, or a website form in this agent.");
  safeLog("3. Open https://ponsfamily.com/profile/api-keys and connect/sign in with that wallet.");
  safeLog("4. Create the API key. It is shown once.");
  safeLog("5. Store it as env PONS_API_KEY, or run:");
  safeLog("   PONS_API_KEY=... node scripts/pons.mjs key --save");
  safeLog("   The CLI writes ~/.pons-launcher/api-key with chmod 600 and never prints the key.");
  safeLog("");
  if (wallet) safeLog(`wallet_address: ${wallet.address}`);
  else safeLog("wallet_address: (none yet — run init first)");
  if (status.ok) {
    safeLog(`keys_open: ${status.json.keys_open}`);
    safeLog(`accepting_launches: ${status.json.accepting_launches}`);
  }
  safeLog(`api_key_configured: ${apiKeyPresent() ? "yes" : "no"}`);

  if (flagBool(flags, "save")) {
    const key = process.env.PONS_API_KEY;
    if (!key) {
      throw new Error("Set PONS_API_KEY in the environment before key --save. Do not pass the key on the command line.");
    }
    registerSecret(key);
    const limits = await getLimits(key);
    if (!limits.ok) {
      throw new Error(`API key was not saved because GET /v1/account/limits failed: ${apiErrorMessage(limits)}`);
    }
    const path = saveApiKey(key);
    safeLog(`Saved API key to ${path} (chmod 600). The key value was not printed.`);
    safeLog("API key accepted by GET /v1/account/limits.");
    printJson(limits.json);
    return 0;
  }

  if (apiKeyPresent()) {
    const limits = await getLimits(loadApiKey());
    if (limits.ok) {
      safeLog("API key accepted by GET /v1/account/limits.");
      printJson(limits.json);
    } else {
      safeLog(`API key check failed: ${apiErrorMessage(limits)}`);
      return 1;
    }
  }
  return 0;
}

async function cmdStatus() {
  const status = await getStatus();
  if (!status.ok) throw new Error(apiErrorMessage(status));
  printJson(status.json);
  return 0;
}

async function cmdLimits() {
  const key = requireApiKey();
  const limits = await getLimits(key);
  if (!limits.ok) throw new Error(apiErrorMessage(limits));
  printJson(limits.json);
  return 0;
}

async function cmdQuoteAssets() {
  const result = await getQuoteAssets();
  if (!result.ok) throw new Error(apiErrorMessage(result));
  printJson(result.json);
  return 0;
}

async function cmdSuggest(flags) {
  const url = flagString(flags, "url") || flagString(flags, "from");
  if (!url) throw new Error("suggest requires --url <tweet-or-website>");
  const suggestion = await suggestFromUrl(url);
  printJson(suggestion);
  return 0;
}

async function cmdLaunch(flags) {
  const dryRun = flagBool(flags, "dry-run");
  const previewOnly = flagBool(flags, "preview-only");
  const confirm = flagBool(flags, "confirm") || flagBool(flags, "yes");

  const resolved = await resolveLaunchInputs(flags);
  if (flagString(flags, "description")) {
    safeError(
      "Note: the Pons Launch API has no description field. --description is ignored and is not sent.",
    );
  }

  const image = await loadImage(resolved.image);
  const body = buildLaunchBody({
    name: resolved.name,
    symbol: resolved.symbol,
    imageBase64: image.base64,
    creatorTaxBps: flagInt(flags, "tax", DEFAULT_CREATOR_TAX_BPS),
    pairToken: flagString(flags, "pair") || "ETH",
    buybackEnabled: flagBool(flags, "buyback"),
    socials: collectSocials(flags),
  });

  const idempotencyKey = flagString(flags, "idempotency-key") || `pons-${randomUUID()}`;

  safeLog("Launch plan (review with the user before confirming):");
  safeLog(`  name: ${body.name}`);
  safeLog(`  symbol: ${body.symbol}`);
  safeLog(`  creator_tax_bps: ${body.creator_tax_bps}`);
  safeLog(`  pair_token: ${body.pair_token || "ETH"}`);
  safeLog(`  image: ${image.mime} ${image.width}x${image.height} ${image.bytes} bytes`);
  safeLog(`  image_source: ${resolved.image}`);
  if (body.socials) safeLog(`  socials: ${JSON.stringify(body.socials)}`);

  const previewReq = describeRequest({
    method: "POST",
    path: "/launches/preview",
    headers: { "Content-Type": "application/json", "User-Agent": "pons-api-launcher/1.0" },
    body,
  });
  const launchReq = describeRequest({
    method: "POST",
    path: "/launches",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "pons-api-launcher/1.0",
      "Idempotency-Key": idempotencyKey,
    },
    body,
    idempotencyKey,
  });

  if (dryRun) {
    safeLog("");
    safeLog("DRY RUN — no request was sent and no API key was used.");
    printJson({ preview: previewReq, launch: launchReq });
    return 0;
  }

  const apiKey = requireApiKey();

  const limits = await getLimits(apiKey);
  if (limits.ok) {
    safeLog("Account limits:");
    printJson(limits.json);
  } else if (limits.status === 401) {
    throw new Error("API key was rejected (unauthorized). Create or replace the key on ponsfamily.com.");
  }

  const preview = await previewLaunch(apiKey, body);
  if (!preview.ok) {
    throw new Error(`Preview failed: ${apiErrorMessage(preview)}`);
  }
  safeLog("Preview succeeded. Nothing was pinned, queued, or spent.");
  printJson(preview.json);

  if (previewOnly || !confirm) {
    safeLog("");
    safeLog("Stopped before launch. Re-run with --confirm after the user approves name, ticker, and logo.");
    return previewOnly ? 0 : 2;
  }

  const submitted = await submitLaunch(apiKey, body, idempotencyKey);
  if (!submitted.ok) {
    throw new Error(`Launch refused: ${apiErrorMessage(submitted)}`);
  }
  safeLog(`Launch queued: ${submitted.json.id}`);
  const finalLaunch = await pollLaunch(apiKey, submitted.json.id);
  printJson(finalLaunch);

  if (finalLaunch.status === "confirmed" && finalLaunch.token) {
    safeLog("");
    safeLog(`token: ${finalLaunch.token}`);
    safeLog(`pons: ${PONS_PAGE(finalLaunch.token)}`);
    safeLog(`explorer: ${EXPLORER_TOKEN(finalLaunch.token)}`);
    if (finalLaunch.tx_hash) safeLog(`tx: ${EXPLORER_TX(finalLaunch.tx_hash)}`);
    return 0;
  }

  safeError(`Launch ended with status ${finalLaunch.status}`);
  return 1;
}

async function cmdLaunches(flags) {
  const address = flagString(flags, "address");
  const limit = flagInt(flags, "limit", 20);
  if (address) {
    const result = await listWalletLaunches(address, { limit, cursor: flagString(flags, "cursor") });
    if (!result.ok) throw new Error(apiErrorMessage(result));
    printJson(result.json);
    return 0;
  }
  if (apiKeyPresent()) {
    const result = await listOwnLaunches(loadApiKey(), {
      status: flagString(flags, "status"),
      limit,
      cursor: flagString(flags, "cursor"),
    });
    if (!result.ok) throw new Error(apiErrorMessage(result));
    printJson(result.json);
    return 0;
  }
  const wallet = publicWalletInfo();
  if (!wallet) throw new Error("No wallet or API key. Run init, or pass --address 0x...");
  const result = await listWalletLaunches(wallet.address, { limit, cursor: flagString(flags, "cursor") });
  if (!result.ok) throw new Error(apiErrorMessage(result));
  printJson(result.json);
  return 0;
}

async function cmdFees(flags) {
  const wallet = publicWalletInfo();
  const address = flagString(flags, "address") || wallet?.address;
  if (!address) throw new Error("No wallet. Run init or pass --address 0x...");
  const balances = await readFeeBalances(address, flagString(flags, "token"));
  printJson(balances);
  return 0;
}

async function cmdClaim(flags) {
  if (!flagBool(flags, "confirm")) {
    safeLog("Claiming sends a transaction from the local wallet and costs gas.");
    safeLog("Re-run with --confirm after the user asks to claim.");
    const wallet = publicWalletInfo();
    if (wallet) {
      const balances = await readFeeBalances(wallet.address, flagString(flags, "token"));
      printJson(balances);
    }
    return 2;
  }
  const loaded = loadWallet();
  const result = await claimEthFees(loaded._signKey);
  printJson(result);
  return result.claimed ? 0 : 1;
}

async function resolveLaunchInputs(flags) {
  let name = flagString(flags, "name");
  let symbol = flagString(flags, "symbol");
  let image = flagString(flags, "image");
  const url = flagString(flags, "url") || flagString(flags, "from");

  if (url && (!name || !symbol || !image)) {
    const suggestion = await suggestFromUrl(url);
    safeLog("Derived suggestions from URL (review before launch):");
    printJson(suggestion);
    name = name || suggestion.suggested_name;
    symbol = symbol || suggestion.suggested_symbol;
    image = image || suggestion.image_url;
    if (!flagString(flags, "website") && suggestion.kind === "website") {
      flags.website = suggestion.source_url;
    }
    if (!flagString(flags, "twitter") && suggestion.kind === "tweet") {
      flags.twitter = suggestion.source_url;
    }
  }

  if (name) name = sanitizeName(name) || name;
  if (symbol) symbol = sanitizeSymbol(symbol) || symbol;

  if (!name || !symbol || !image) {
    throw new Error("launch requires --name, --symbol, and --image (or --url that yields all three)");
  }
  return { name, symbol, image };
}

function requireApiKey() {
  const key = loadApiKey();
  if (!key) {
    throw new Error(
      `No API key. Set PONS_API_KEY or save one to ${apiKeyPath()}. Run: node scripts/pons.mjs key`,
    );
  }
  return key;
}

function printJson(value) {
  safeLog(JSON.stringify(value, null, 2));
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().then(
    (code) => {
      process.exitCode = code ?? 0;
    },
    (err) => {
      safeError(err?.message || String(err));
      process.exitCode = 1;
    },
  );
}

export { HELP, API_BASE };
