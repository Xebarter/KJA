import { readdir, readFile } from "fs/promises";
import path from "path";
import type { ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import { ReportQrMark, buildReportQrSvg } from "@/components/academics/ReportQr";
import { ReportSheet, reportPortraitFromBytes, type SheetCard } from "@/components/academics/ReportSheet";
import { gradeBandSection } from "@/lib/academics";
import { reportOnlineUrl } from "@/lib/report-link";
import { REPORT_FIT_SCRIPT } from "@/lib/report-sheet-fit";
import type { StreamReportCard } from "@/lib/report-cards-pdf";

/** Next.js stubs legacy renderToStaticMarkup - use the stream API instead. */
async function renderMarkup(element: ReactElement) {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return new Response(stream).text();
}

let cachedCss: string | null = null;
let cachedCrest: string | null = null;
let cachedNurseryArt: Map<string, string> | null = null;
let cachedLowerPrimaryArt: Map<string, string> | null = null;
let cachedUpperPrimaryArt: Map<string, string> | null = null;
let cachedSignatures: Map<string, string> | null = null;
let cssReady: Promise<string> | null = null;
let crestReady: Promise<string> | null = null;
let nurseryArtReady: Promise<Map<string, string>> | null = null;
let lowerPrimaryArtReady: Promise<Map<string, string>> | null = null;
let upperPrimaryArtReady: Promise<Map<string, string>> | null = null;
let signaturesReady: Promise<Map<string, string>> | null = null;

async function inlineFontUrls(css: string) {
  const publicDir = path.join(process.cwd(), "public");
  const found = [...css.matchAll(/url\((\/fonts\/[^)]+\.woff2?)\)/g)].map((match) => match[1]);
  const unique = [...new Set(found)];
  if (!unique.length) return css;
  const dataUris = new Map<string, string>();
  await Promise.all(
    unique.map(async (fileUrl) => {
      try {
        const bytes = await readFile(path.join(publicDir, fileUrl.replace(/^\//, "")));
        const mime = fileUrl.endsWith(".woff") ? "font/woff" : "font/woff2";
        dataUris.set(fileUrl, `data:${mime};base64,${bytes.toString("base64")}`);
      } catch {
        // Leave the original URL; the PDF offline router will abort it.
      }
    }),
  );
  return css.replace(/url\((\/fonts\/[^)]+\.woff2?)\)/g, (full, fileUrl: string) => {
    const data = dataUris.get(fileUrl);
    return data ? `url(${data})` : full;
  });
}

async function printStyles() {
  if (cachedCss) return cachedCss;
  if (cssReady) return cssReady;
  cssReady = (async () => {
    const root = process.cwd();
    const [sheet, fonts] = await Promise.all([
      readFile(path.join(root, "components/academics/report-sheet.css"), "utf8"),
      readFile(path.join(root, "public/css/fonts.css"), "utf8"),
    ]);
    const inlinedFonts = await inlineFontUrls(fonts);
    cachedCss = [
      inlinedFonts,
      sheet,
      `.rpt-print-sheets .acd-sheet + .acd-sheet { break-before: page; page-break-before: always; }`,
      `.rpt-print-sheets { display: grid; gap: 0; }`,
      `html, body { margin: 0; padding: 0; width: 100%; }`,
      `.rpt-print-pack, .rpt-print-sheets { margin: 0; padding: 0; width: 100%; }`,
      `@media print { .rpt-print-pack .acd-sheet { max-width: 100%; margin: 0 auto; } }`,
      `@media print { .rpt-print-pack .acd-sheet.is-nursery-dsba { height: auto; overflow: visible; } }`,
    ].join("\n");
    return cachedCss;
  })().finally(() => {
    cssReady = null;
  });
  return cssReady;
}

async function crestDataUri() {
  if (cachedCrest) return cachedCrest;
  if (crestReady) return crestReady;
  crestReady = (async () => {
    try {
      const bytes = await readFile(path.join(process.cwd(), "public/images/icon.png"));
      cachedCrest = `data:image/png;base64,${bytes.toString("base64")}`;
    } catch {
      cachedCrest = "/images/icon.png";
    }
    return cachedCrest;
  })().finally(() => {
    crestReady = null;
  });
  return crestReady;
}

/** Inline campus head signatures and the principal's signature for offline PDF print. */
async function signatureDataUris() {
  if (cachedSignatures) return cachedSignatures;
  if (signaturesReady) return signaturesReady;
  signaturesReady = (async () => {
    const map = new Map<string, string>();
    const dir = path.join(process.cwd(), "public/signatures");
    const names = (await readdir(dir)).filter((name) => /\.png$/i.test(name));
    await Promise.all(
      names.map(async (name) => {
        try {
          const bytes = await readFile(path.join(dir, name));
          const data = `data:image/png;base64,${bytes.toString("base64")}`;
          map.set(`/signatures/${name}`, data);
        } catch {
          // Files are supplied by the school; skip if missing.
        }
      }),
    );
    cachedSignatures = map;
    return map;
  })().finally(() => {
    signaturesReady = null;
  });
  return signaturesReady;
}

/** Inline nursery domain illustrations so offline Playwright PDF does not miss them. */
async function nurseryArtDataUris() {
  if (cachedNurseryArt) return cachedNurseryArt;
  if (nurseryArtReady) return nurseryArtReady;
  nurseryArtReady = (async () => {
    const map = new Map<string, string>();
    const dir = path.join(process.cwd(), "public/nursery_report");
    try {
      const files = await readdir(dir);
      await Promise.all(
        files
          .filter((name) => /\.(png|jpe?g|webp|gif)$/i.test(name))
          .map(async (name) => {
            try {
              const bytes = await readFile(path.join(dir, name));
              const lower = name.toLowerCase();
              const mime = lower.endsWith(".jpg") || lower.endsWith(".jpeg")
                ? "image/jpeg"
                : lower.endsWith(".webp")
                  ? "image/webp"
                  : lower.endsWith(".gif")
                    ? "image/gif"
                    : "image/png";
              const data = `data:${mime};base64,${bytes.toString("base64")}`;
              map.set(`/nursery_report/${name}`, data);
              map.set(`/nursery_report/${encodeURIComponent(name)}`, data);
            } catch {
              // Skip unreadable assets.
            }
          }),
      );
    } catch {
      // Folder may be empty or missing in some environments.
    }
    cachedNurseryArt = map;
    return map;
  })().finally(() => {
    nurseryArtReady = null;
  });
  return nurseryArtReady;
}

async function lowerPrimaryArtDataUris() {
  if (cachedLowerPrimaryArt) return cachedLowerPrimaryArt;
  if (lowerPrimaryArtReady) return lowerPrimaryArtReady;
  lowerPrimaryArtReady = (async () => {
    const dir = path.join(process.cwd(), "public/lower_primary_report");
    const names = ["left.png", "right.png", "bottom.png"];
    const entries = await Promise.all(
      names.map(async (name) => {
        const bytes = await readFile(path.join(dir, name));
        return [`/lower_primary_report/${name}`, `data:image/png;base64,${bytes.toString("base64")}`] as const;
      }),
    );
    cachedLowerPrimaryArt = new Map(entries);
    return cachedLowerPrimaryArt;
  })().finally(() => {
    lowerPrimaryArtReady = null;
  });
  return lowerPrimaryArtReady;
}

async function upperPrimaryArtDataUris() {
  if (cachedUpperPrimaryArt) return cachedUpperPrimaryArt;
  if (upperPrimaryArtReady) return upperPrimaryArtReady;
  upperPrimaryArtReady = (async () => {
    const dir = path.join(process.cwd(), "public/upper_primary_report");
    const names = ["bottom.png"];
    const entries = await Promise.all(
      names.map(async (name) => {
        const bytes = await readFile(path.join(dir, name));
        return [`/upper_primary_report/${name}`, `data:image/png;base64,${bytes.toString("base64")}`] as const;
      }),
    );
    cachedUpperPrimaryArt = new Map(entries);
    return cachedUpperPrimaryArt;
  })().finally(() => {
    upperPrimaryArtReady = null;
  });
  return upperPrimaryArtReady;
}

function inlineImageAssets(html: string, art: Map<string, string>) {
  let next = html;
  for (const [fileUrl, data] of art) {
    next = next.replaceAll(`src="${fileUrl}"`, `src="${data}"`);
    // Style/background url() forms (quoted, HTML-escaped, or bare).
    next = next.replaceAll(`url("${fileUrl}")`, `url("${data}")`);
    next = next.replaceAll(`url('${fileUrl}')`, `url('${data}')`);
    next = next.replaceAll(`url(&quot;${fileUrl}&quot;)`, `url(&quot;${data}&quot;)`);
    next = next.replaceAll(`url(${fileUrl})`, `url(${data})`);
  }
  return next;
}

/** Self-contained HTML for Playwright - same ReportSheet look, no office shell. */
export async function buildReportPrintHtml(input: {
  origin: string;
  nursery: boolean;
  cards: StreamReportCard[];
  photos: Map<string, Uint8Array>;
}): Promise<string> {
  const [css, crest, nurseryArt, schoolSigns, lowerPrimaryArt, upperPrimaryArt] = await Promise.all([
    printStyles(),
    crestDataUri(),
    input.nursery ? nurseryArtDataUris() : Promise.resolve(new Map<string, string>()),
    signatureDataUris(),
    !input.nursery && input.cards.some((card) => gradeBandSection(card.class_code) === "lower")
      ? lowerPrimaryArtDataUris()
      : Promise.resolve(new Map<string, string>()),
    !input.nursery && input.cards.some((card) => gradeBandSection(card.class_code) === "upper")
      ? upperPrimaryArtDataUris()
      : Promise.resolve(new Map<string, string>()),
  ]);
  const qrs = await Promise.all(
    input.cards.map(async (card) => {
      const href = reportOnlineUrl(card.id);
      return [card.id, { href, svg: await buildReportQrSvg(href) }] as const;
    }),
  );
  const qrById = new Map(qrs);

  const body = await renderMarkup(
    <div className="rpt-print-pack" data-report-print-pack="1">
      <div className="rpt-print-sheets">
        {input.cards.map((card) => {
          const qr = qrById.get(card.id);
          const sheetCard = card as SheetCard;
          return (
            <ReportSheet
              key={card.id}
              nursery={input.nursery}
              card={sheetCard}
              portrait={reportPortraitFromBytes(input.photos.get(card.id), card.pupil_name)}
              qr={qr ? <ReportQrMark href={qr.href} svg={qr.svg} /> : null}
            />
          );
        })}
      </div>
    </div>,
  );

  // Crest / nursery art / signature paths in the sheet markup stay as public URLs - rewrite to data URIs.
  const withCrest = body.replaceAll('src="/images/icon.png"', `src="${crest}"`);
  const withArt = inlineImageAssets(withCrest, nurseryArt);
  const withSigns = inlineImageAssets(withArt, schoolSigns);
  const withLowerPrimaryArt = inlineImageAssets(withSigns, lowerPrimaryArt);
  const withEdgeArt = inlineImageAssets(withLowerPrimaryArt, upperPrimaryArt);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>${css}</style>
</head>
<body>${withEdgeArt}<script>${REPORT_FIT_SCRIPT}</script></body>
</html>`;
}
