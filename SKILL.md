---
name: pons-api-launcher
description: Generate a local EVM wallet, obtain a Pons Launch API key, and launch one v3 meme token on Pons (Robinhood Chain, chain id 4663) when the user asks. Use for Pons launches, wallet setup, listing launches, or checking creator fees.
---

# Pons API launcher

Launch **one** Pons v3 meme token per user command through `https://launchapi.ponsfamily.com/v1`. Pons pays gas and the launch fee. Creator fees go to the wallet that owns the API key.

Official docs win if anything here disagrees: https://docs.ponsfamily.com/llms.txt

Work from the skill directory (the folder that contains this `SKILL.md`). Install Node.js 18+ and run `npm install` once.

## Guardrails

- Never print, log, paste into chat, commit, screenshot, or send a private key, seed phrase, or API key. Never ask the user to paste a private key into chat.
- Never use a real person's name or face, a brand logo, or a copycat ticker of an existing token or project. Do not imply official affiliation.
- Launch **one** token per user command. No spam loops, no unattended launch routines.
- Always show the user the name, ticker, and logo and get a go-ahead before launching, unless they explicitly said to launch directly.
- Only launch when the human who owns the wallet asked for it. Launches are public and permanent.
- Nothing here is financial advice.

## First-run setup

1. Generate the wallet locally:

```sh
npm install
node scripts/pons.mjs init
```

This writes `~/.pons-launcher/wallet.json` with mode `600` (directory `700`). If `PONS_HOME` is set, that directory is used instead. If the file already exists, `init` reuses it and does not overwrite it.

`init` prints **only** the public address and the file path. The private key stays in the file. `PONS_PRIVATE_KEY` can override the file; still never print it.

2. Create a Pons API key. The Launch API has **no** key-creation route. Docs: keys are created, listed, and revoked **only on the website**, never through the API.

```sh
node scripts/pons.mjs key
```

Exact steps for the human:

1. Import the generated wallet into a browser wallet **from the local file**, on their machine. Do not paste the key into this chat.
2. Open https://ponsfamily.com/profile/api-keys
3. Connect / sign in with **that same wallet**. The first connection may ask them to accept Pons terms.
4. Create the API key. It is shown **once**. Each wallet can have one key. To replace it, revoke it on the site and create a new one.
5. Store the key as the secret `PONS_API_KEY`, or:

```sh
PONS_API_KEY=... node scripts/pons.mjs key --save
```

`--save` writes `~/.pons-launcher/api-key` with mode `600` and does not print the key. Do not pass the key as a CLI argument.

`GET https://launchapi.ponsfamily.com/v1/status` (no key) reports `keys_open` and `accepting_launches`.

The wallet does **not** need ETH to launch through the API. It needs a little Robinhood Chain ETH only to claim fees or trade later.

## Launching

Input can be a name, ticker, and image, or a tweet / website link.

From a link, first suggest metadata:

```sh
node scripts/pons.mjs suggest --url "https://x.com/example/status/123"
node scripts/pons.mjs suggest --url "https://example.com"
```

Then build an original name and ticker from the **theme**, not from a person's name, handle, or brand. If the CLI cannot fetch a tweet image, download or generate an original logo yourself. Logos must be PNG, JPEG, or WebP, at most 5 MB and 4096×4096.

Show the user:

- name
- ticker
- logo (attach or describe the image)
- creator tax (default 200 bps = 2%)

Wait for a go-ahead unless they already said to launch directly.

Dry-run (no key, nothing sent):

```sh
node scripts/pons.mjs launch --name "Night Orchard" --symbol ORCHARD --image ./logo.png --dry-run
```

Preview only (needs key, spends nothing):

```sh
node scripts/pons.mjs launch --name "Night Orchard" --symbol ORCHARD --image ./logo.png --preview-only
```

Launch after approval:

```sh
node scripts/pons.mjs launch --name "Night Orchard" --symbol ORCHARD --image ./logo.png --tax 200 --confirm
```

Optional: `--url`, `--twitter`, `--telegram`, `--discord`, `--website`, `--farcaster`, `--pair ETH`, `--buyback`.

The CLI:

1. Validates fields
2. Calls `POST /v1/launches/preview` (validates and simulates; pins nothing)
3. Requires `--confirm` before `POST /v1/launches` with an `Idempotency-Key`
4. Polls `GET /v1/launches/{id}` until `confirmed`, `failed`, or `expired`
5. Prints the token address, `https://ponsfamily.com/launchpad?token=<addr>`, and `https://robinhoodchain.blockscout.com/token/<addr>`

Without `--confirm`, a live preview stops and exits so you can ask the user.

### Field rules (from the docs)

| Field | Rule |
| --- | --- |
| `name` | Letters, digits, and single spaces, at most 32 characters |
| `symbol` | Letters and digits, at most 10 characters, sent uppercase |
| `image_base64` | PNG, JPEG, or WebP bytes, base64. A link is not accepted by the API; the CLI downloads or reads the file first |
| `creator_tax_bps` | 0–1000. This skill defaults to **200** (2%). API default is 0 if omitted. Fixed at launch |
| `pair_token` | `"ETH"` (default) or an address from `GET /v1/quote-assets` |
| `socials` | Optional: `twitter`, `telegram`, `discord`, `website`, `farcaster` |
| `buyback_enabled` | Optional, default false |

The API has **no description field**. Unknown fields are refused. If the user gives a description, use it only to choose name/ticker/logo; do not send it.

There is no dev buy. For the first 3 seconds, buys pay a snipe tax that starts at 99% and falls to zero.

## Other commands

```sh
node scripts/pons.mjs status
node scripts/pons.mjs limits
node scripts/pons.mjs launches
node scripts/pons.mjs launches --address 0x...
node scripts/pons.mjs fees
node scripts/pons.mjs claim --confirm
```

`GET /v1/wallets/{address}/launches` is public. `GET /v1/launches` and `GET /v1/account/limits` need the key.

Fees: creator gets **0.7% of swap volume + 100% of creator tax**. Fees show as claimable only after a Pons operator sweep. Claiming is a wallet transaction and needs ETH for gas. Prefer the token page on ponsfamily.com if the user wants to withdraw themselves.

## Limits

- 20 launches per wallet per day, until 00:00 UTC
- Shared daily sponsorship budget for gas and launch fees across wallets
- HTTP 429 `budget_exhausted` when that shared budget is spent; retry after 00:00 UTC
- 1 launch per key every 5 seconds; 2 in-flight launches per wallet
- Poll at most 2 times per second per key

On `budget_exhausted`, `daily_limit_reached`, or `sponsor_paused`, stop and tell the user. Do not retry in a loop.

## Reporting

Tell the user: name, ticker, tax, token address, Pons page, explorer link, and remaining quota if known. Never include secrets.
