import { DurableObject } from "cloudflare:workers";
import { FONT_WOFF2_BASE64 } from "./font";

interface Env {
  COUNTER: DurableObjectNamespace<ViewCounter>;
}

const WIDTH = 880;
const HEIGHT = 62;
const LABEL = "SEEN BY";
const LABEL_SIZE = 11;
const LABEL_SPACING = 1.98;
const VALUE_SIZE = 22;
const CHAR_RATIO = 0.6;
const GAP = 18;

const LABEL_WIDTH = LABEL.length * LABEL_SIZE * CHAR_RATIO + (LABEL.length - 1) * LABEL_SPACING;
const LABEL_BASELINE = Number((HEIGHT / 2 + (LABEL_SIZE * 0.73) / 2).toFixed(2));
const VALUE_BASELINE = Number((HEIGHT / 2 + (VALUE_SIZE * 0.73) / 2).toFixed(2));

const THEMES = {
  dark: { border: "#30363d", muted: "#8b949e", accent: "#88c0d0" },
  light: { border: "#d1d9e0", muted: "#656d76", accent: "#0969da" },
} as const;

type ThemeName = keyof typeof THEMES;

const FONT_BASE_CSS =
  `@font-face{font-family:'JBM';src:url(data:font/woff2;base64,${FONT_WOFF2_BASE64}) format('woff2');font-weight:100 800;font-style:normal}` +
  `text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}`;

const AUTO_CSS =
  `${FONT_BASE_CSS}` +
  `.b{stroke:${THEMES.dark.border}}.m{fill:${THEMES.dark.muted}}.a{fill:${THEMES.dark.accent}}` +
  `@media(prefers-color-scheme:light){.b{stroke:${THEMES.light.border}}.m{fill:${THEMES.light.muted}}.a{fill:${THEMES.light.accent}}}`;

const SVG_DEFS_AUTO = `<defs><style>${AUTO_CSS}</style></defs><rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6" fill="none" class="b"/>`;
const SVG_DEFS_DARK = `<defs><style>${FONT_BASE_CSS}</style></defs><rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6" fill="none" stroke="${THEMES.dark.border}"/>`;
const SVG_DEFS_LIGHT = `<defs><style>${FONT_BASE_CSS}</style></defs><rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="6" fill="none" stroke="${THEMES.light.border}"/>`;

const RESPONSE_HEADERS = {
  "Content-Type": "image/svg+xml; charset=utf-8",
  "Cache-Control": "no-cache, no-store, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
} as const;

export class ViewCounter extends DurableObject {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS views (id INTEGER PRIMARY KEY CHECK (id = 1), count INTEGER NOT NULL)"
    );
  }

  bump(): number {
    const row = this.ctx.storage.sql
      .exec<{ count: number }>(
        "INSERT INTO views (id, count) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET count = count + 1 RETURNING count"
      )
      .one();
    return Number(row.count);
  }

  peek(): number {
    const rows = this.ctx.storage.sql
      .exec<{ count: number }>("SELECT count FROM views WHERE id = 1")
      .toArray();
    return rows.length ? Number(rows[0].count) : 0;
  }
}

function renderSvg(count: number, forcedTheme: ThemeName | null): string {
  const value = count.toLocaleString("en-US");
  const valueWidth = value.length * VALUE_SIZE * CHAR_RATIO;
  const xLabel = Number(((WIDTH - (LABEL_WIDTH + GAP + valueWidth)) / 2).toFixed(2));
  const xValue = Number((xLabel + LABEL_WIDTH + GAP).toFixed(2));

  const defsAndFrame =
    forcedTheme === "dark"
      ? SVG_DEFS_DARK
      : forcedTheme === "light"
        ? SVG_DEFS_LIGHT
        : SVG_DEFS_AUTO;

  const mutedAttr = forcedTheme ? ` fill="${THEMES[forcedTheme].muted}"` : ` class="m"`;
  const accentAttr = forcedTheme ? ` fill="${THEMES[forcedTheme].accent}"` : ` class="a"`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" fill="none" role="img" aria-label="Seen by ${value} visitors">` +
    defsAndFrame +
    `<text x="${xLabel}" y="${LABEL_BASELINE}" font-size="${LABEL_SIZE}" letter-spacing="${LABEL_SPACING}"${mutedAttr}>${LABEL}</text>` +
    `<text x="${xValue}" y="${VALUE_BASELINE}" font-size="${VALUE_SIZE}"${accentAttr}>${value}</text>` +
    `</svg>`
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const themeParam = url.searchParams.get("theme");
    const forcedTheme: ThemeName | null =
      themeParam === "dark" || themeParam === "light" ? themeParam : null;
    const isPeek = url.searchParams.get("peek") === "1" || request.method === "HEAD";

    const stub = env.COUNTER.get(env.COUNTER.idFromName("profile"));
    const count = isPeek ? await stub.peek() : await stub.bump();

    return new Response(request.method === "HEAD" ? null : renderSvg(count, forcedTheme), {
      status: 200,
      headers: RESPONSE_HEADERS,
    });
  },
};
