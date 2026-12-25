import { sanitizeName, sanitizeSymbol } from "./validate.mjs";

const TWITTER_HOSTS = new Set(["x.com", "twitter.com", "www.x.com", "www.twitter.com", "mobile.twitter.com"]);

export function classifyUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("URL must be http or https");
  }
  const host = url.hostname.toLowerCase();
  if (TWITTER_HOSTS.has(host) && /\/status\/\d+/.test(url.pathname)) {
    return { kind: "tweet", url: url.toString() };
  }
  return { kind: "website", url: url.toString() };
}

export async function suggestFromUrl(raw) {
  const classified = classifyUrl(raw);
  if (classified.kind === "tweet") {
    const tweet = await fetchTweetSuggestion(classified.url);
    if (tweet) return tweet;
  }
  return fetchWebsiteSuggestion(classified.url, classified.kind);
}

async function fetchTweetSuggestion(url) {
  const oembedUrl = `https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`;
  try {
    const res = await fetch(oembedUrl, {
      headers: { "User-Agent": "pons-api-launcher/1.0", Accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = stripHtml(data.html || "");
    const title = data.author_name ? `${data.author_name}` : "";
    const theme = pickTheme(text) || pickTheme(title) || "Meme";
    return {
      kind: "tweet",
      source_url: url,
      source_text: text.slice(0, 500),
      suggested_name: sanitizeName(theme) || "Meme Token",
      suggested_symbol: sanitizeSymbol(theme) || "MEME",
      image_url: null,
      notes: [
        "Tweet photos are often unavailable through oEmbed. If no image_url is returned, download or generate an original logo.",
        "Do not use a real person's name, face, handle, or a brand logo.",
        "The Launch API has no description field; tweet text is only used to suggest a name and ticker.",
      ],
    };
  } catch {
    return null;
  }
}

async function fetchWebsiteSuggestion(url, kind) {
  const res = await fetch(url, {
    redirect: "follow",
    headers: {
      "User-Agent": "pons-api-launcher/1.0",
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url} (${res.status})`);
  }
  const html = await res.text();
  const title =
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    tagText(html, "title") ||
    hostnameLabel(url);
  const description = meta(html, "og:description") || meta(html, "description") || "";
  const image =
    absolutize(url, meta(html, "og:image") || meta(html, "twitter:image") || meta(html, "twitter:image:src"));
  const theme = pickTheme(title) || hostnameLabel(url);
  return {
    kind,
    source_url: url,
    source_text: `${title}\n${description}`.trim().slice(0, 500),
    suggested_name: sanitizeName(theme) || "Meme Token",
    suggested_symbol: sanitizeSymbol(theme) || "MEME",
    image_url: image,
    notes: [
      "Review the suggested name, ticker, and image before launching.",
      "Do not use a real person's name or face, a brand logo, or a copycat ticker.",
      "The Launch API has no description field. Optional website/twitter links can be sent in socials.",
    ],
  };
}

function meta(html, property) {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escapeRegExp(property)}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escapeRegExp(property)}["']`, "i"),
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match?.[1]) return decodeEntities(match[1]).trim();
  }
  return "";
}

function tagText(html, tag) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, "i"));
  return match?.[1] ? decodeEntities(match[1]).trim() : "";
}

function pickTheme(text) {
  const words = String(text || "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w.toLowerCase()));
  return words.slice(0, 4).join(" ");
}

function hostnameLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").split(".")[0];
  } catch {
    return "Meme";
  }
}

function stripHtml(html) {
  return decodeEntities(String(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function decodeEntities(text) {
  return String(text)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function absolutize(base, maybe) {
  if (!maybe) return null;
  try {
    return new URL(maybe, base).toString();
  } catch {
    return null;
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "your",
  "you",
  "are",
  "was",
  "have",
  "has",
  "not",
  "but",
  "just",
  "about",
  "into",
  "over",
  "after",
  "https",
  "http",
  "www",
  "com",
  "status",
]);
