/** DOM and host helpers for the self-contained Vela MCP Apps. */
import type { App, McpUiHostContext } from "@modelcontextprotocol/ext-apps";

export type ToolResult = {
  structuredContent?: unknown;
  content?: Array<{ type?: string; text?: string }>;
  isError?: boolean;
};

export const USAGE_URL = "https://app.luxalgo.com/account/usage";
export const UPGRADE_URL = "https://app.luxalgo.com/account/plan";
const SVG_NS = "http://www.w3.org/2000/svg";

// Official Vela Morning Star V paths (matches LuxAlgo/app logos/vela.tsx)
const VELA_V_PATHS = [
  "M0 -140L32.91 -140L77.52 -62.73L61.06 -34.24Z",
  "M161.66 -140L128.75 -140L84.14 -62.73L100.59 -34.24Z",
  "M80.83 -52.04L95.85 -26.02L80.83 0L65.81 -26.02Z",
];

export function applyHostContext(ctx: Partial<McpUiHostContext>) {
  if (ctx.theme === "light" || ctx.theme === "dark") document.documentElement.dataset.theme = ctx.theme;
  const mode = ctx.displayMode;
  if (mode === "inline" || mode === "fullscreen" || mode === "pip") document.documentElement.dataset.displayMode = mode;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function velaMarkSvg(): SVGSVGElement {
  const svg = svgEl("svg", { viewBox: "0 -142 161.66 148", "aria-hidden": "true" });
  const g = svgEl("g", { fill: "currentColor" });
  for (const d of VELA_V_PATHS) g.append(svgEl("path", { d }));
  svg.append(g);
  return svg;
}

export function velaMark(): HTMLElement {
  const wrap = el("span", "vela-mark");
  wrap.append(velaMarkSvg());
  return wrap;
}

function externalIcon(): SVGSVGElement {
  const svg = svgEl("svg", { width: 12, height: 12, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" });
  svg.append(
    svgEl("path", {
      d: "M6.5 3.5H3.5A1.5 1.5 0 0 0 2 5v7.5A1.5 1.5 0 0 0 3.5 14H11a1.5 1.5 0 0 0 1.5-1.5v-3M9.5 2H14m0 0v4.5M14 2L7.5 8.5",
      stroke: "currentColor",
      "stroke-width": "1.5",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }),
  );
  return svg;
}

// Tool-provided links may also reach legacy hosts without the MCP host CSP.
export function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return;
    if (!/^(?:dev\.)?(?:vela|app)\.luxalgo\.com$/.test(url.hostname)) return;
    return url.href;
  } catch {
    return;
  }
}

async function openExternal(app: App, url: string) {
  if (!safeUrl(url)) return;
  try {
    const res = await app.openLink({ url });
    if (!res.isError) return;
  } catch {
    // fall through
  }
  const openai = (window as unknown as { openai?: { openExternal?: (args: { href: string }) => void } }).openai;
  if (typeof openai?.openExternal === "function") {
    try {
      openai.openExternal({ href: url });
      return;
    } catch {
      // fall through
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function formatTimeframeShort(tf: number | string | undefined): string {
  if (tf === undefined || tf === null) return "";
  if (typeof tf === "string") return tf.trim().replace(/(\d)m$/i, "$1m");
  if (tf === 1440) return "1D";
  if (tf === 10080) return "1W";
  if (tf > 1440 && tf % 1440 === 0) return `${tf / 1440}D`;
  if (tf >= 60 && tf % 60 === 0) return `${tf / 60}H`;
  return `${tf}m`;
}

const paths = {
  check: "M4 12l5 5L20 6",
  bookmark: "M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z",
  warning: "M12 3 1.5 21h21L12 3Zm0 6v5m0 3v.2",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 6v6l4 2",
  chart: "M5 4v4m0 8v4m-2-12h4v8H3zM12 2v3m0 9v4m-2-13h4v9h-4zM19 6v5m0 6v5m-2-11h4v6h-4z",
  grid: "M3 4h18v16H3zM3 9h18M9 9v11m6-11v11",
  chevron: "m6 9 6 6 6-6",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  folder: "M3 19V5h6l2 3h10v11H3z",
  stop: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM9 9l6 6m-6 0 6-6",
  timer: "M9 2h6M12 6a8 8 0 1 0 .001 16A8 8 0 0 0 12 6ZM12 14l3-3M18 8l2-2",
  attempts: "M20 12a8 8 0 1 0-2 5.3M16 8l4 4 3-4",
  target: "M12 2a10 10 0 1 0 .01 20A10 10 0 0 0 12 2ZM12 7a5 5 0 1 0 .01 10A5 5 0 0 0 12 7ZM12 12h.01",
  pause: "M8 5v14M16 5v14",
  lock: "M7 10V7a5 5 0 1 1 10 0v3M5 10h14v11H5ZM12 14v3",
  minus: "M6 12h12",
  search: "M10 3a7 7 0 1 0 .01 14A7 7 0 0 0 10 3ZM15 15l6 6",
};

export type WidgetIcon = keyof typeof paths;

export function icon(name: WidgetIcon, size = 15) {
  const svg = svgEl("svg", {
    width: size, height: size, viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": 1.75, "stroke-linejoin": "round", "stroke-linecap": "round", "aria-hidden": "true",
  });
  svg.append(svgEl("path", { d: paths[name] }));
  return svg;
}

export function button(label: string, cls: string, onClick: () => void) {
  const node = el("button", cls, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function linkButton(app: App, label: string, url: string, primary = true) {
  const node = button(label, primary ? "open-vela" : "outline", () => void openExternal(app, url));
  node.dataset.focus = label;
  node.append(externalIcon());
  return node;
}
