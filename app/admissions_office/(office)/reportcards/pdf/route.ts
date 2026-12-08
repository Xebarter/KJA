import { classSection, streamFromQuery, streamQuery } from "@/lib/academics";
import { pdfResponse } from "@/lib/accounts-pdf";
import { OFFICE_BASE, requireOffice } from "@/lib/office";
import { loadReportCardPhotos, loadStreamReportCards } from "@/lib/report-cards-pdf";
import { buildReportPrintHtml } from "@/lib/report-cards-print-html";
import { buildReportCardsPdfFromHtmlChunks, reportPdfChunkSize } from "@/lib/report-cards-print-pdf";
import { isCampusId } from "@/lib/campuses";
import { isClassCode, isUuid } from "@/lib/students";
import { serviceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const auth = await requireOffice("reportcards");
  if ("error" in auth) return new Response(auth.error, { status: 401 });
  const url = new URL(request.url);
  const classCode = url.searchParams.get("class") || "";
  const stream = streamFromQuery(url.searchParams.get("stream") ?? undefined);
  const requestedCampus = url.searchParams.get("campus");
  const termId = url.searchParams.get("term") || "";
  if (requestedCampus !== null && !isCampusId(requestedCampus)) return new Response("Choose a valid campus.", { status: 400 });
  if (requestedCampus && auth.campuses.length && !auth.campuses.includes(requestedCampus)) {
    return new Response("You can only download report cards for an assigned campus.", { status: 403 });
  }
  if (!isClassCode(classCode) || stream === null) return new Response("Choose a class.", { status: 400 });
  if (!isUuid(termId)) return new Response("Choose a term.", { status: 400 });

  const db = serviceClient() ?? auth.supabase;
  const termQuery = await db.from("fee_terms").select("id, label").eq("id", termId).maybeSingle();
  if (termQuery.error) return new Response(termQuery.error.message, { status: 500 });
  if (!termQuery.data) return new Response("That term could not be found.", { status: 404 });

  try {
    const cards = await loadStreamReportCards(db, {
      termId,
      classCode,
      stream,
      termLabel: termQuery.data.label,
      campus: requestedCampus ?? undefined,
    });
    if (!cards.length) return new Response("Generate the report cards before downloading them.", { status: 404 });
    const photos = await loadReportCardPhotos(cards);
    const nursery = classSection(classCode) === "nursery";
    const size = reportPdfChunkSize(cards.length);
    const slices: typeof cards[] = [];
    for (let index = 0; index < cards.length; index += size) slices.push(cards.slice(index, index + size));
    const [firstHtml, ...restHtml] = await Promise.all([
      buildReportPrintHtml({ origin: url.origin, nursery, cards: slices[0], photos }),
      ...slices.slice(1).map((slice) => buildReportPrintHtml({ origin: url.origin, nursery, cards: slice, photos })),
    ]);
    const bytes = await buildReportCardsPdfFromHtmlChunks([firstHtml, ...restHtml]);
    return pdfResponse(bytes, `${classCode}-${stream || "class"}-report-cards.pdf`, false);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't build the report cards.";
    if (/Chrome|Edge|browser|playwright/i.test(message)) {
      const print = new URL(`${OFFICE_BASE}/reportcards`, url.origin);
      print.searchParams.set("class", classCode);
      print.searchParams.set("stream", streamQuery(stream));
      print.searchParams.set("term", termId);
      if (requestedCampus) print.searchParams.set("campus", requestedCampus);
      return Response.redirect(print, 302);
    }
    return new Response(message, { status: 500 });
  }
}
