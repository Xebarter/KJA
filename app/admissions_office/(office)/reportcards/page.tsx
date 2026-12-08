import { ReportsDesk } from "@/components/academics/ReportsDesk";
import { LoadErrorNotice, OfficeNotice } from "@/components/office/ui";
import { groupPupils } from "@/lib/academics";
import { loadRoll } from "@/lib/academics-roll";
import { loadTerms } from "@/lib/accounts";
import { OFFICE_BASE, requireOffice } from "@/lib/office";
import { serviceClient } from "@/lib/supabase/service";
import { supabaseConfigured } from "@/lib/supabase/server";
import { isUuid } from "@/lib/students";

export const metadata = { title: "Report cards" };

type Card = {
  id: string;
  student_id: string;
  status: string;
  class_code: string | null;
  stream: string | null;
  campus?: string | null;
  overall_score: number | null;
  report_title?: string | null;
};

type Search = { term?: string | string[] };

export default async function AdmissionsReportCardsPage({
  searchParams,
}: {
  searchParams?: Promise<Search>;
}) {
  if (!supabaseConfigured()) {
    return (
      <OfficeNotice title="Report cards" heading="Connect Supabase">
        <p>
          Add your Supabase keys to <code>.env.local</code>.
        </p>
      </OfficeNotice>
    );
  }

  const auth = await requireOffice("reportcards");
  if ("error" in auth) {
    return (
      <OfficeNotice title="Report cards" icon="fa-lock" heading="Not available">
        <p>{auth.error}</p>
      </OfficeNotice>
    );
  }

  const db = serviceClient() ?? auth.supabase;
  const termsPack = await loadTerms(db);
  if (termsPack.error) {
    return (
      <LoadErrorNotice
        title="Report cards"
        message={termsPack.error}
        fallbackHeading="Could not load terms"
      />
    );
  }

  const query = (await searchParams) || {};
  const asked = typeof query.term === "string" ? query.term : "";
  const terms = termsPack.terms.map((term) => ({ id: term.id, label: term.label, is_current: term.is_current }));
  let term =
    (asked && isUuid(asked) ? termsPack.terms.find((row) => row.id === asked) : null) ||
    termsPack.current ||
    termsPack.terms[0] ||
    null;

  // Prefer the newest term that already has cards when there is no current term and none was asked for.
  if (!asked && !termsPack.current && termsPack.terms.length) {
    const { data: recent } = await db
      .from("report_cards")
      .select("term_id")
      .in(
        "term_id",
        termsPack.terms.map((row) => row.id),
      )
      .limit(200);
    const withCards = new Set((recent || []).map((row) => String(row.term_id)));
    term = termsPack.terms.find((row) => withCards.has(row.id)) || term;
  }

  const [pupils, cardsQuery] = await Promise.all([
    loadRoll(db, auth.user.id, undefined, auth.campuses),
    term
      ? db
          .from("report_cards")
          .select("id, student_id, status, class_code, stream, campus, overall_score, report_title")
          .eq("term_id", term.id)
      : Promise.resolve({ data: [] as Card[], error: null }),
  ]);

  const cardsFallback =
    cardsQuery.error && /report_title/i.test(cardsQuery.error.message) && term
      ? await db
          .from("report_cards")
          .select("id, student_id, status, class_code, stream, campus, overall_score")
          .eq("term_id", term.id)
      : null;
  if ((cardsFallback || cardsQuery).error) {
    return (
      <LoadErrorNotice
        title="Report cards"
        message={((cardsFallback || cardsQuery).error as { message: string }).message}
        fallbackHeading="Could not load report cards"
      />
    );
  }

  const groups = groupPupils(pupils);
  const campusSet = auth.campuses.length ? new Set(auth.campuses) : null;
  const cards = (((cardsFallback || cardsQuery).data || []) as Card[]).filter((card) => {
    if (!campusSet) return true;
    if (!card.campus) return true;
    return campusSet.has(card.campus as (typeof auth.campuses)[number]);
  });

  return (
    <ReportsDesk
      termLabel={term?.label ?? null}
      termId={term?.id ?? null}
      terms={terms}
      groups={groups}
      cards={cards}
      sittingsByClass={{}}
      basePath={`${OFFICE_BASE}/reportcards`}
      mode="viewer"
    />
  );
}
