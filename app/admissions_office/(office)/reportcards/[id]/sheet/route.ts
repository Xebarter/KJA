import { classSection } from "@/lib/academics";
import { requireOffice } from "@/lib/office";
import { loadReportCardPhotos, loadReportCardsByIds } from "@/lib/report-cards-pdf";
import { buildReportPrintHtml } from "@/lib/report-cards-print-html";
import { isUuid } from "@/lib/students";
import { serviceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

/** Bare HTML for Print Studio — same markup as the PDF, without waiting on Playwright. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireOffice("reportcards");
  if ("error" in auth) return new Response(auth.error, { status: 401 });

  const { id } = await context.params;
  if (!isUuid(id)) return new Response("Report card not found.", { status: 404 });
  const db = serviceClient() ?? auth.supabase;

  try {
    const cards = await loadReportCardsByIds(db, { cardIds: [id] });
    const card = cards[0];
    if (!card) return new Response("Report card not found.", { status: 404 });
    if (auth.campuses.length && card.campus && !auth.campuses.includes(card.campus as (typeof auth.campuses)[number])) {
      return new Response("You can only open report cards for an assigned campus.", { status: 403 });
    }
    const photos = await loadReportCardPhotos(cards);
    const nursery = classSection(card.class_code) === "nursery";
    const html = await buildReportPrintHtml({
      origin: new URL(request.url).origin,
      nursery,
      cards,
      photos,
    });
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, max-age=30",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't prepare the print sheet.";
    return new Response(message, { status: 500 });
  }
}
