import { classSection } from "@/lib/academics";
import { pdfResponse } from "@/lib/accounts-pdf";
import { requireOffice } from "@/lib/office";
import { loadReportCardPhotos, loadReportCardsByIds } from "@/lib/report-cards-pdf";
import { buildReportPrintHtml } from "@/lib/report-cards-print-html";
import { buildReportCardsPdfFromHtml } from "@/lib/report-cards-print-pdf";
import { isUuid } from "@/lib/students";
import { serviceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** One pupil's report card PDF for admissions (view / download only). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireOffice("reportcards");
  if ("error" in auth) return new Response(auth.error, { status: 401 });

  const { id } = await context.params;
  if (!isUuid(id)) return new Response("Report card not found.", { status: 404 });
  const url = new URL(request.url);
  const db = serviceClient() ?? auth.supabase;

  try {
    const cards = await loadReportCardsByIds(db, { cardIds: [id] });
    const card = cards[0];
    if (!card) return new Response("Report card not found.", { status: 404 });
    if (auth.campuses.length && card.campus && !auth.campuses.includes(card.campus as (typeof auth.campuses)[number])) {
      return new Response("You can only download report cards for an assigned campus.", { status: 403 });
    }
    const photos = await loadReportCardPhotos(cards);
    const nursery = classSection(card.class_code) === "nursery";
    const html = await buildReportPrintHtml({
      origin: url.origin,
      nursery,
      cards,
      photos,
    });
    const bytes = await buildReportCardsPdfFromHtml(html);
    const safeName = (card.pupil_name || "report-card").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "report-card";
    const download = url.searchParams.get("download") === "1";
    return pdfResponse(bytes, `${safeName}.pdf`, !download);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't build the report card.";
    return new Response(message, { status: 500 });
  }
}
