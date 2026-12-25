# Pons API launcher

Installable AI-agent skill and Node.js CLI that creates a local EVM wallet and launches v3 meme tokens on [Pons](https://ponsfamily.com) (Robinhood Chain, chain id 4663) through the Pons Launch API.

Pons pays the gas and the launch fee. Creator fees go to the wallet that owns the API key.

Official docs: [https://docs.ponsfamily.com/llms.txt](https://docs.ponsfamily.com/llms.txt)

## How it works

1. **Generate a wallet locally.** `node scripts/pons.mjs init` creates `~/.pons-launcher/wallet.json` with mode `600`. Only the public address is printed.
2. **Create a Pons API key on the website.** Keys are not issued by the Launch API. Sign in at [https://ponsfamily.com/profile/api-keys](https://ponsfamily.com/profile/api-keys) with that wallet and store the key as `PONS_API_KEY`.
3. **Launch on command.** The CLI previews the token, launches after confirmation, polls until the launch confirms, and prints the token address plus Pons and explorer links.

## Install the skill

Clone this repository into your agent's skills directory, then run `npm install` inside the clone.

**Claude Code**

```sh
git clone https://github.com/fcfsprojects/Pons-api-launcher ~/.claude/skills/pons-api-launcher
cd ~/.claude/skills/pons-api-launcher && npm install
```

**Cursor**

```sh
git clone https://github.com/fcfsprojects/Pons-api-launcher ~/.cursor/skills/pons-api-launcher
cd ~/.cursor/skills/pons-api-launcher && npm install
```

Project-only Cursor install: clone into `.cursor/skills/pons-api-launcher`.

**Codex**

```sh
git clone https://github.com/fcfsprojects/Pons-api-launcher ~/.codex/skills/pons-api-launcher
cd ~/.codex/skills/pons-api-launcher && npm install
```

**OpenClaw and other SKILL.md agents**

Copy or clone this folder into the agent's skills directory so `SKILL.md` is discoverable, then `npm install`.

Requires Node.js 18 or newer.

## Example prompts

- "Launch a token called Night Orchard with ticker $ORCHARD using this image."
- "Launch a token from this tweet: https://x.com/example/status/123"
- "Launch a token from this website: https://example.com"
- "Show my Pons launches and claimable fees."

The agent must show the name, ticker, and logo and get a go-ahead before launching, unless you explicitly said to launch directly.

## CLI

```sh
npm install
node scripts/pons.mjs init
node scripts/pons.mjs key
node scripts/pons.mjs launch --name "Night Orchard" --symbol ORCHARD --image ./logo.png --dry-run
node scripts/pons.mjs launch --name "Night Orchard" --symbol ORCHARD --image ./logo.png --confirm
node scripts/pons.mjs launches
```

| Command | What it does |
| --- | --- |
| `init` | Create the local wallet if missing |
| `key` | Print website key-setup steps; `key --save` stores `PONS_API_KEY` |
| `status` | Public launch / key availability |
| `limits` | Wallet quota and budget |
| `suggest --url` | Suggest name, ticker, and image from a tweet or website |
| `launch` | Preview, then launch with `--confirm` |
| `launches` | List launches (`GET /v1/launches` or public wallet list) |
| `fees` | Read escrow balances |
| `claim --confirm` | Claim ETH fees on chain |

`--dry-run` prints the preview and launch requests with the image omitted and **without** using an API key.

Default `creator_tax_bps` is **200** (2%). Pass `--tax` to change it (0–1000).

## API key creation

Per the official Launch API docs:

- A key belongs to one wallet.
- You create it on ponsfamily.com by signing in with that wallet.
- The key is shown once. Send it as `Authorization: Bearer pons_live_…`.
- Each wallet can have one key. Revoke on the website to replace it.
- **Keys are created, listed, and revoked only on the website, never through the API.**

The product site lists the key page as [https://ponsfamily.com/profile/api-keys](https://ponsfamily.com/profile/api-keys).

There is no documented SIWE or wallet-signature HTTP route for minting a key. This skill does not invent one.

### Undocumented or easy to miss

- The exact click-path on the API key page (button labels) is not described in the docs.
- Preview response JSON fields are not fully specified; the CLI treats any 2xx preview without an `error` object as success.
- The Launch API has **no description field**. Unknown fields are refused. Optional links go in `socials`.
- Tweet pages often block unauthenticated fetches. The agent may need its own X/browser tools to read a tweet and obtain an image.

## Limits

- **20 launches per wallet per day**, until 00:00 UTC
- **Shared daily sponsorship budget** covering gas and launch fees for every wallet
- HTTP **429 `budget_exhausted`** when that budget is spent; it resets daily at 00:00 UTC
- 1 launch per key every 5 seconds; 2 launches in flight per wallet
- Gas is sponsored up to a cap; above the cap, launches wait and can fail with `gas_too_high`

## Fees

Verified against [docs.ponsfamily.com/fees](https://docs.ponsfamily.com/fees) and [v3 fees](https://docs.ponsfamily.com/v3/fees):

- Every trade pays a 1% hook fee plus the token's creator tax, if set
- Pons takes 30% of the hook fee; the creator takes the rest → **0.7% of swap volume**
- **100% of the creator tax** goes to the creator
- Buyback changes the split; see the docs

Creator tax is fixed at launch and cannot be raised later.

## Showcase

- Token showcase: [https://www.fcfsproject.xyz](https://www.fcfsproject.xyz)
- X: [https://x.com/Fcfsproject](https://x.com/Fcfsproject)

## Disclaimer

Not financial advice. DYOR. Tokens can go to zero. This software is provided as-is under the MIT license.
