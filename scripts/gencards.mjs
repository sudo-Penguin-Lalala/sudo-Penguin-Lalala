import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(__dirname);
const CARDS_DIR = join(ROOT, "cards");
const FONT_PATH = join(__dirname, "fonts", "jetbrains-mono-latin.woff2");

const OWNER = "sudo-Penguin-Lalala";

const LANG_COLORS = {
  Go: "#00ADD8",
  JavaScript: "#f1e05a",
  CSS: "#563d7c",
  Python: "#3572A5",
  Dockerfile: "#384d54",
  HTML: "#e34c26",
  Shell: "#89e051",
};

const THEMES = {
  dark: {
    border: "#30363d",
    divider: "#21262d",
    title: "#e6edf3",
    body: "#adbac7",
    muted: "#8b949e",
    subtle: "#7d8590",
    dimDay: "#484f58",
    accent: "#88c0d0",
    green: "#3fb950",
    orange: "#d29922",
    icon: "#adbac7",
    toolIcon: "#8b949e",
  },
  light: {
    border: "#d1d9e0",
    divider: "#d8dee4",
    title: "#1f2328",
    body: "#424a53",
    muted: "#656d76",
    subtle: "#8c959f",
    dimDay: "#afb8c1",
    accent: "#0969da",
    green: "#1a7f37",
    orange: "#9a6700",
    icon: "#424a53",
    toolIcon: "#656d76",
  },
};

function escapeXml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatRelativeTime(iso) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d`;
  return `${Math.floor(days / 30)}mo`;
}

function formatShortRange(days) {
  if (!days.length) return "last 14 days";
  const fmt = (iso) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };
  return `${fmt(days[0].date)} – ${fmt(days[days.length - 1].date)}`;
}

const fontBase64 = readFileSync(FONT_PATH).toString("base64");
const ICONS = JSON.parse(readFileSync(join(__dirname, "icons.json"), "utf8"));
const SVG_DEFS = `<defs><style>@font-face{font-family:'JBM';src:url(data:font/woff2;base64,${fontBase64})format('woff2');font-weight:100 800;font-style:normal}text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}.cursor{animation:blink 1.1s step-end infinite}@media(prefers-reduced-motion:reduce){.cursor{animation:none}}</style></defs>`;

async function ghFetch(path) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "nnt-profile-gencards",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) throw new Error(`GitHub API ${path} -> ${res.status}`);
  return res.json();
}

async function ghGraphql(query) {
  const headers = {
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "nnt-profile-gencards",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers,
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL -> ${res.status}`);
  return res.json();
}

async function fetchStats() {
  const repos = await ghFetch(`/users/${OWNER}/repos?per_page=100&type=owner`);
  const ownRepos = repos.filter((r) => !r.fork && r.name !== OWNER);
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  const langTotals = {};
  for (const repo of ownRepos) {
    const langs = await ghFetch(`/repos/${OWNER}/${repo.name}/languages`);
    for (const [lang, bytes] of Object.entries(langs)) {
      langTotals[lang] = (langTotals[lang] || 0) + bytes;
    }
  }

  const totalBytes = Object.values(langTotals).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(langTotals)
    .map(([name, bytes]) => ({
      name,
      pct: Math.round((bytes / totalBytes) * 100),
      color: LANG_COLORS[name] || "#8b949e",
    }))
    .filter((l) => l.pct >= 1 && l.name !== "TypeScript")
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 5);

  let totalContributions = 0;
  let activeDays = 0;
  let last14 = [];
  if (process.env.GITHUB_TOKEN) {
    const gql = await ghGraphql(`{
      user(login: "${OWNER}") {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks { contributionDays { date contributionCount weekday } }
          }
        }
      }
    }`);
    const cal = gql?.data?.user?.contributionsCollection?.contributionCalendar;
    if (cal) {
      totalContributions = cal.totalContributions || 0;
      const allDays = cal.weeks.flatMap((w) => w.contributionDays);
      activeDays = allDays.filter((d) => d.contributionCount > 0).length;
      last14 = allDays.slice(-14);
    }
  }

  const rawEvents = await ghFetch(`/users/${OWNER}/events/public?per_page=30`);
  const events = [];
  const seen = new Set();
  for (const ev of rawEvents) {
    if (ev.type === "DeleteEvent" || ev.type === "ForkEvent") continue;
    const fullRepo = ev.repo?.name || "";
    const rel = formatRelativeTime(ev.created_at);
    let verb = ev.type.replace("Event", "").toLowerCase();
    let kind = "neutral";
    if (ev.type === "PushEvent") {
      const count = ev.payload?.size || 1;
      verb = `pushed ${count}`;
      kind = "green";
    } else if (ev.type === "ReleaseEvent") {
      verb = "released";
      kind = "accent";
    } else if (ev.type === "CreateEvent") {
      verb = "created";
      kind = "accent";
    } else if (ev.type === "WatchEvent") {
      verb = "starred";
      kind = "orange";
    } else if (ev.type === "PublicEvent") {
      verb = "published";
      kind = "green";
    } else if (ev.type === "PullRequestEvent") {
      verb = `${ev.payload?.action || "pr"} pr`;
      kind = "accent";
    }
    const key = `${fullRepo}:${verb}:${rel}`;
    if (!seen.has(key) && fullRepo) {
      seen.add(key);
      events.push({ rel, repo: fullRepo, verb, kind });
    }
    if (events.length >= 6) break;
  }

  return {
    languages,
    repoCount: ownRepos.length,
    totalStars,
    totalContributions,
    activeDays,
    last14,
    events,
  };
}

function renderHeader(themeName) {
  const t = THEMES[themeName];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="264" viewBox="0 0 880 264" fill="none">`,
    SVG_DEFS,
    `<rect x="0.5" y="0.5" width="879" height="263" rx="6" stroke="${t.border}"/>`,
    `<text x="32" y="36" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ whoami --verbose<tspan class="cursor" fill="${t.accent}">_</tspan></text>`,
    `<text x="848" y="36" font-size="10" fill="${t.subtle}" text-anchor="end">nnt@reactor:~$</text>`,
    // Centered hero wordmark: [NNT_] matching website BrandHeader
    `<text x="440" y="106" font-size="42" font-weight="700" fill="${t.title}" text-anchor="middle" letter-spacing="2"><tspan fill="${t.subtle}" font-weight="500">[</tspan>NNT<tspan class="cursor" fill="${t.accent}">_</tspan><tspan fill="${t.subtle}" font-weight="500">]</tspan></text>`,
    `<text x="440" y="148" font-size="12" fill="${t.muted}" text-anchor="middle" letter-spacing="0.5">linux  ·  networking  ·  docker  ·  open source</text>`,
    `<rect x="32" y="168" width="816" height="1" fill="${t.divider}"/>`,
    `<text x="440" y="202" font-size="13" fill="${t.body}" text-anchor="middle">I self-host everything just so I have someone to blame when it breaks at 2 AM.</text>`,
    `<text x="440" y="226" font-size="13" fill="${t.body}" text-anchor="middle">Spoiler: it's always me. (and somehow always DNS.)</text>`,
    `</svg>`,
  ].join("");
}

function renderStack(themeName) {
  const t = THEMES[themeName];
  const serverIcon = `<g transform="translate(24 58) scale(1.2)"><rect x="3" y="4" width="18" height="6" rx="1.5" stroke="${t.accent}" stroke-width="1.6"/><rect x="3" y="14" width="18" height="6" rx="1.5" stroke="${t.accent}" stroke-width="1.6"/><circle cx="7" cy="7" r="1" fill="${t.accent}"/><circle cx="7" cy="17" r="1" fill="${t.accent}"/></g>`;
  const cachyIcon = `<g transform="translate(454 58) scale(1.2)"><path fill="${t.accent}" d="${ICONS.cachyos}"/></g>`;

  const fishLogo = `<path fill="${t.toolIcon}" fill-rule="evenodd" d="M3.4 7.2h4.2c.6 0 1.1.3 1.4.8l2.5 3.4c.3.4.3.8 0 1.2L9 16c-.3.5-.8.8-1.4.8H3.4c-.4 0-.6-.4-.4-.7l2.9-4.1L3 7.9c-.2-.3 0-.7.4-.7Zm7.7 0h5.4c.6 0 1.1.3 1.5.8l2.9 3.4c.3.4.3.8 0 1.2L18 16c-.4.5-.9.8-1.5.8h-5.4c-.5 0-1-.3-1.3-.7l-.5-.7 2.8-3.4-2.8-3.4.5-.7c.3-.4.8-.7 1.3-.7Zm4.5 2.1a.95.95 0 1 0 0 1.9.95.95 0 0 0 0-1.9Z"/>`;

  const toolItems = [
    `<g transform="translate(-7.2 -3.6) scale(1.3)"><g clip-path="url(#go-letters)"><path fill="${t.toolIcon}" d="${ICONS.go}"/></g></g>`,
    `<path fill="${t.toolIcon}" d="${ICONS.javascript}"/>`,
    fishLogo,
    `<path fill="${t.toolIcon}" d="${ICONS.zenbrowser}"/>`,
    `<path fill="${t.toolIcon}" d="${ICONS.docker}"/>`,
    `<path fill="${t.toolIcon}" d="${ICONS.cloudflare}"/>`,
    `<path fill="${t.toolIcon}" d="${ICONS.git}"/>`,
    `<path fill="${t.toolIcon}" d="${ICONS.github}"/>`,
    `<path d="M2 19.5V4.5H5.25L9.45 14.35V4.5H12.35V19.5H9.1L4.9 9.65V19.5H2Z" fill="${t.toolIcon}"/><rect x="14.2" y="16.4" width="7.8" height="3.1" rx="0.7" fill="${t.toolIcon}"/>`,
    `<g transform="translate(2 2) scale(0.039)"><path fill="${t.toolIcon}" d="M199.1 75.5c-71.5 1.7-112.4 4.1-130.4 7.8-41.6 8.3-59.4 29.1-66.5 77.2C0 175.1-.9 273.4.8 312.5c1.7 40.1 4.5 58.4 11.4 74.6 10.6 24.7 28.5 36.9 63.5 43.2 22.9 4.2 75.8 6.7 143.4 6.8 41.5 0 165.6-2.8 184.4-4.1 29.1-2.1 54.5-7.4 68.6-14 23.2-11.1 34.9-38.1 38.9-90.4 1.3-17.1 1.3-122.8 0-142.6-2.2-33.9-5.5-50-13.4-66.3-8.9-18.2-21.8-28.6-42.1-33.8-13.1-3.4-44.6-6.8-86.9-9.3-24-1.6-123.7-2.1-169.5-1.1m134.7 97.9c0 .3-17.3 30-38.4 66-21.1 35.9-38.4 65.7-38.4 66s17.3.6 38.4.6h38.4v32.8H178.2V306h38.5c31.7 0 38.4-.2 38-1.3-.3-.8-17.6-30.5-38.5-66.1s-38-64.8-38-65.1 35-.6 77.8-.6 77.8.2 77.8.5"/></g>`,
    `<path fill="${t.toolIcon}" d="${ICONS.jellyfin}"/>`,
    `<path fill="${t.toolIcon}" d="${ICONS.internetarchive}"/>`,
    `<circle cx="12" cy="12" r="9.5" stroke="${t.toolIcon}" stroke-width="2"/><path d="M12 7v5l3.5 2" stroke="${t.toolIcon}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  ];

  const toolRow = toolItems
    .map((inner, i) => {
      const x = 24 + i * 38;
      return `<g transform="translate(${x} 144) scale(0.9)">${inner}</g>`;
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="188" viewBox="0 0 880 188" fill="none">`,
    SVG_DEFS.replace("</defs>", `<clipPath id="go-letters"><rect x="5.4" y="0" width="19" height="24"/></clipPath></defs>`),
    `<rect x="0.5" y="0.5" width="879" height="187" rx="6" stroke="${t.border}"/>`,
    `<text x="24" y="34" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ cat /etc/os-release --fleet</text>`,
    `<text x="856" y="34" font-size="10" fill="${t.subtle}" text-anchor="end">homelab · cachyos</text>`,
    serverIcon,
    `<text x="68" y="72" font-size="13" font-weight="600" fill="${t.title}">Self-hosted Homelab</text>`,
    `<text x="68" y="92" font-size="11.5" fill="${t.muted}">I host my own stuff so big tech can't.</text>`,
    `<text x="68" y="109" font-size="11.5" fill="${t.muted}">Chaotic, questionable, and 100% MINE.</text>`,
    cachyIcon,
    `<text x="498" y="72" font-size="13" font-weight="600" fill="${t.title}">CachyOS (Arch Linux)</text>`,
    `<text x="498" y="92" font-size="11.5" fill="${t.muted}">I use Arch btw (the fast lazy version).</text>`,
    `<text x="498" y="109" font-size="11.5" fill="${t.muted}">Running pacman -Syu and praying daily.</text>`,
    `<rect x="24" y="128" width="832" height="1" fill="${t.divider}"/>`,
    toolRow,
    `</svg>`,
  ].join("");
}

function renderLanguages(themeName, languages) {
  const t = THEMES[themeName];
  const maxPct = Math.max(1, ...languages.map((l) => l.pct));
  const rows = languages
    .map((lang, i) => {
      const y = 72 + i * 32;
      const barW = Math.max(10, Math.round((lang.pct / maxPct) * 200));
      return [
        `<text x="24" y="${y}" font-size="12" fill="${t.body}">${escapeXml(lang.name)}</text>`,
        `<rect x="128" y="${y - 10}" width="${barW}" height="12" rx="1" fill="${lang.color}"/>`,
        `<text x="408" y="${y}" font-size="12" fill="${t.muted}" text-anchor="end">${lang.pct}%</text>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="242" viewBox="0 0 440 242" fill="none">`,
    SVG_DEFS,
    `<rect x="0.5" y="0.5" width="431" height="241" rx="6" stroke="${t.border}"/>`,
    `<text x="24" y="34" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ lang --stat --public</text>`,
    `<text x="408" y="34" font-size="10" fill="${t.subtle}" text-anchor="end">by bytes</text>`,
    rows,
    `</svg>`,
  ].join("");
}

function renderActivityChart(themeName, last14, totalContributions) {
  const t = THEMES[themeName];
  const dayNames = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const days = last14.length
    ? last14
    : Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, "0")}`, contributionCount: 0, weekday: i % 7 }));
  const sum14 = days.reduce((acc, d) => acc + d.contributionCount, 0);
  const avg14 = (sum14 / 14).toFixed(1);
  const maxCount = Math.max(1, ...days.map((d) => d.contributionCount));

  const chartBottom = 200;
  const maxBarH = 56;
  const barW = 22.5;
  const gap = 5.1;

  const bars = days
    .map((d, i) => {
      const x = 24 + i * (barW + gap);
      const isWeekend = d.weekday === 0 || d.weekday === 6;
      const h = d.contributionCount === 0 ? 3 : Math.max(6, Math.round((d.contributionCount / maxCount) * maxBarH));
      const y = chartBottom - h;
      const opacity = d.contributionCount === 0 ? "0.18" : isWeekend ? "0.45" : "1";
      const lblColor = isWeekend ? t.dimDay : t.subtle;
      return [
        `<rect x="${x.toFixed(2)}" y="${y}" width="${barW}" height="${h}" rx="1" fill="${t.accent}" opacity="${opacity}"/>`,
        `<text x="${(x + barW / 2).toFixed(2)}" y="218" font-size="9" fill="${lblColor}" text-anchor="middle">${dayNames[d.weekday ?? 0]}</text>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="242" viewBox="0 0 440 242" fill="none">`,
    SVG_DEFS,
    `<g transform="translate(8 0)">`,
    `<rect x="0.5" y="0.5" width="431" height="241" rx="6" stroke="${t.border}"/>`,
    `<text x="24" y="34" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ git log --last-14-days</text>`,
    `<text x="408" y="34" font-size="10" fill="${t.subtle}" text-anchor="end">${escapeXml(formatShortRange(days))}</text>`,
    `<text x="24" y="88" font-size="34" font-weight="500" fill="${t.title}">${sum14} commits</text>`,
    `<text x="24" y="116" font-size="12" fill="${t.muted}">last 14 days  ·  ${avg14}/day avg</text>`,
    bars,
    `</g>`,
    `</svg>`,
  ].join("");
}

function renderSummary(themeName, { totalContributions, totalStars, repoCount, activeDays }) {
  const t = THEMES[themeName];
  const metrics = [
    [String(totalContributions), "CONTRIBUTIONS / YR"],
    [String(totalStars), "TOTAL STARS"],
    [String(repoCount), "PUBLIC REPOS"],
    [String(activeDays), "ACTIVE DAYS / YR"],
  ];

  const cols = metrics
    .map(([val, lbl], i) => {
      const x = 24 + i * 214;
      return [
        `<text x="${x}" y="82" font-size="26" font-weight="500" fill="${t.title}">${escapeXml(val)}</text>`,
        `<text x="${x}" y="102" font-size="10" fill="${t.muted}" letter-spacing="1.2">${escapeXml(lbl)}</text>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="122" viewBox="0 0 880 122" fill="none">`,
    SVG_DEFS,
    `<rect x="0.5" y="0.5" width="879" height="121" rx="6" stroke="${t.border}"/>`,
    `<text x="24" y="34" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ github --stats --summary</text>`,
    `<text x="856" y="34" font-size="10" fill="${t.subtle}" text-anchor="end">updated daily</text>`,
    cols,
    `</svg>`,
  ].join("");
}

function renderRecent(themeName, events) {
  const t = THEMES[themeName];
  const kindColor = (k) =>
    k === "green" ? t.green : k === "accent" ? t.accent : k === "orange" ? t.orange : t.muted;

  const rows = events
    .map((ev, i) => {
      const y = 68 + i * 28;
      const slash = ev.repo.indexOf("/");
      const repoOwner = slash >= 0 ? ev.repo.slice(0, slash) : OWNER;
      const repoName = slash >= 0 ? ev.repo.slice(slash + 1) : ev.repo;
      return [
        `<text x="24" y="${y}" font-size="12" fill="${kindColor(ev.kind)}">${escapeXml(ev.verb)}</text>`,
        `<text x="148" y="${y}" font-size="12" fill="${t.body}">${escapeXml(repoOwner)}/<tspan fill="${t.title}">${escapeXml(repoName)}</tspan></text>`,
        `<text x="856" y="${y}" font-size="12" fill="${t.subtle}" text-anchor="end">${escapeXml(ev.rel)}</text>`,
      ].join("");
    })
    .join("");

  const height = 50 + Math.max(1, events.length) * 28 + 14;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="${height}" viewBox="0 0 880 ${height}" fill="none">`,
    SVG_DEFS,
    `<rect x="0.5" y="0.5" width="879" height="${height - 1}" rx="6" stroke="${t.border}"/>`,
    `<text x="24" y="34" font-size="11" fill="${t.muted}" letter-spacing="1.8">$ git log --author=nnt --public -n 6</text>`,
    `<text x="856" y="34" font-size="10" fill="${t.subtle}" text-anchor="end">updated daily</text>`,
    rows,
    `</svg>`,
  ].join("");
}

function renderLinkTile(themeName, label) {
  const t = THEMES[themeName];
  const icons = {
    web: `<circle cx="19" cy="19" r="8" stroke="${t.icon}" stroke-width="1.65"/><path d="M11 19h16M19 11a12 12 0 0 1 0 16M19 11a12 12 0 0 0 0 16" stroke="${t.icon}" stroke-width="1.45"/>`,
    netcheck: `<g transform="translate(8 8) scale(0.92)"><path d="M2 19.5V4.5H5.25L9.45 14.35V4.5H12.35V19.5H9.1L4.9 9.65V19.5H2Z" fill="${t.icon}"/><rect x="14.2" y="16.4" width="7.8" height="3.1" rx="0.7" fill="${t.accent}"/></g>`,
    metube: `<g transform="translate(9 9) scale(0.039)"><path fill="${t.icon}" d="M199.1 75.5c-71.5 1.7-112.4 4.1-130.4 7.8-41.6 8.3-59.4 29.1-66.5 77.2C0 175.1-.9 273.4.8 312.5c1.7 40.1 4.5 58.4 11.4 74.6 10.6 24.7 28.5 36.9 63.5 43.2 22.9 4.2 75.8 6.7 143.4 6.8 41.5 0 165.6-2.8 184.4-4.1 29.1-2.1 54.5-7.4 68.6-14 23.2-11.1 34.9-38.1 38.9-90.4 1.3-17.1 1.3-122.8 0-142.6-2.2-33.9-5.5-50-13.4-66.3-8.9-18.2-21.8-28.6-42.1-33.8-13.1-3.4-44.6-6.8-86.9-9.3-24-1.6-123.7-2.1-169.5-1.1m134.7 97.9c0 .3-17.3 30-38.4 66-21.1 35.9-38.4 65.7-38.4 66s17.3.6 38.4.6h38.4v32.8H178.2V306h38.5c31.7 0 38.4-.2 38-1.3-.3-.8-17.6-30.5-38.5-66.1s-38-64.8-38-65.1 35-.6 77.8-.6 77.8.2 77.8.5"/></g>`,
    discord: `<g transform="translate(8 8) scale(0.92)"><path fill="${t.icon}" d="m20.317 4.36639c-1.5297-.70188-3.17-1.219-4.8851-1.51517-.0312-.00572-.0624.00857-.0785.03714-.211.37521-.4447.86471-.6083 1.24945-1.8447-.27616-3.6799-.27616-5.48678 0-.16367-.39329-.40584-.87424-.61775-1.24945-.01609-.02762-.04729-.0419-.07852-.03714-1.71414.29523-3.35449.81234-4.88511 1.51517-.01326.00571-.02461.01524-.03215.02762-3.111398 4.64836-3.96374 9.18249-3.5456099 13.66039.0018919.0219.0141899.0428.0312179.0561 2.052812 1.5076 4.041312 2.4228 5.992882 3.0294.03123.0096.06433-.0019.0842-.0276.46165-.6304.87316-1.2951 1.226-1.9942.02082-.0409.00094-.0895-.04162-.1057-.65273-.2476-1.27426-.5495-1.87213-.8923-.04729-.0276-.05108-.0953-.00757-.1277.12581-.0942.25166-.1923.37179-.2914.02174-.0181.05203-.0219.07758-.0105 3.92775 1.7933 8.17997 1.7933 12.06147 0 .0255-.0123.0558-.0085.0785.0096.1201.099.246.1981.3727.2923.0435.0324.0407.1001-.0066.1277-.5979.3495-1.2194.6447-1.8731.8914-.0425.0162-.0615.0657-.0407.1066.3605.6981.772 1.3628 1.2251 1.9933.0189.0266.053.0381.0842.0285 1.961-.6066 3.9495-1.5218 6.0023-3.0294.018-.0133.0294-.0333.0313-.0552.5004-5.1769-.8382-9.67385-3.5485-13.66035-.0066-.01332-.0179-.02285-.0312-.02856zm-12.29698 10.96141c-1.18252 0-2.15689-1.0856-2.15689-2.4189s.95547-2.419 2.15689-2.419c1.21085 0 2.17578 1.0952 2.15688 2.419 0 1.3333-.95549 2.4189-2.15688 2.4189zm7.97468 0c-1.1824 0-2.1568-1.0856-2.1568-2.4189s.9554-2.419 2.1568-2.419c1.2109 0 2.1758 1.0952 2.1569 2.419 0 1.3333-.946 2.4189-2.1569 2.4189z"/></g>`,
    steam: `<g transform="translate(8 8) scale(0.92)"><path fill="${t.icon}" d="m24 12c0 6.629-5.3806 12-12.0194 12-5.50641 0-10.14189-3.6919-11.564471-8.729l4.606451 1.9016c.30968 1.5532 1.68871 2.729 3.33387 2.729 1.89675 0 3.47905-1.5677 3.39675-3.5564l4.0887-2.9129c2.521.0629 4.6355-1.9791 4.6355-4.52424 0-2.49677-2.0322-4.52419-4.5339-4.52419-2.5016 0-4.5338 2.03226-4.5338 4.52419v.05807l-2.86454 4.14677c-.75-.0435-1.48548.1645-2.10484.5855l-6.44032-2.6613c.493548-6.17904 5.66613-11.0371 11.9806-11.0371 6.6388 0 12.0194 5.37097 12.0194 12zm-16.46613 6.2081-1.47581-.6097c.2712.5631.73946 1.0073 1.31613 1.2484 1.30162.5419 2.79681-.0774 3.33871-1.3742.2613-.6291.2661-1.321.0048-1.95-.2612-.6291-.74996-1.1226-1.37899-1.3839-.62419-.2613-1.29194-.2516-1.88226-.029l1.5242.629c.95806.3968 1.41285 1.4952 1.01129 2.4532-.40162.9629-1.5 1.4129-2.45807 1.0162zm8.40963-6.2855c-1.6645 0-3.0193-1.3549-3.0193-3.01454 0-1.65967 1.3548-3.01451 3.0193-3.01451 1.6646 0 3.0194 1.35484 3.0194 3.01451 0 1.65964-1.35 3.01454-3.0194 3.01454zm.0049-.7549c1.2532 0 2.2693-1.0161 2.2693-2.26447 0-1.25323-1.0161-2.26452-2.2693-2.26452s-2.2694 1.01613-2.2694 2.26452c.0049 1.24837 1.021 2.26447 2.2694 2.26447z"/></g>`,
    mail: `<rect x="10" y="13" width="18" height="12" rx="2" stroke="${t.icon}" stroke-width="1.75"/><path d="m11 14 8 6 8-6" stroke="${t.icon}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`,
  };
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 38 38" fill="none">`,
    `<rect x="0.5" y="0.5" width="37" height="37" rx="6" stroke="${t.border}"/>`,
    icons[label],
    `</svg>`,
  ].join("");
}

async function main() {
  mkdirSync(CARDS_DIR, { recursive: true });
  const { languages, repoCount, totalStars, totalContributions, activeDays, last14, events } = await fetchStats();

  for (const theme of ["dark", "light"]) {
    writeFileSync(join(CARDS_DIR, `header-${theme}.svg`), renderHeader(theme));
    writeFileSync(join(CARDS_DIR, `stack-${theme}.svg`), renderStack(theme));
    writeFileSync(join(CARDS_DIR, `languages-${theme}.svg`), renderLanguages(theme, languages));
    writeFileSync(join(CARDS_DIR, `activity-${theme}.svg`), renderActivityChart(theme, last14, totalContributions));
    writeFileSync(join(CARDS_DIR, `summary-${theme}.svg`), renderSummary(theme, { totalContributions, totalStars, repoCount, activeDays }));
    writeFileSync(join(CARDS_DIR, `recent-${theme}.svg`), renderRecent(theme, events));
    for (const name of ["web", "netcheck", "metube", "discord", "steam", "mail"]) {
      writeFileSync(join(CARDS_DIR, `link-${name}-${theme}.svg`), renderLinkTile(theme, name));
    }
  }

  console.log(`Generated cards for ${OWNER}: ${languages.length} langs, ${repoCount} repos, ${totalStars} stars, ${events.length} events, ${totalContributions} contribs.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
