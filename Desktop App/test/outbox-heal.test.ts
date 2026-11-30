import { describe, expect, it } from "vitest";
import { urlWithoutNullColumn } from "../src/proxy/outbox";

const URL_IN =
  "https://x.supabase.co/rest/v1/assessment_scores?on_conflict=assessment_id%2Cstudent_id&columns=%22assessment_id%22%2C%22student_id%22%2C%22score%22%2C%22missed%22%2C%22skills%22";
const NULL_SKILLS = JSON.stringify({
  code: "23502",
  message: 'null value in column "skills" of relation "assessment_scores" violates not-null constraint',
});

describe("urlWithoutNullColumn", () => {
  it("drops the column a NOT NULL error names from columns=", () => {
    const next = urlWithoutNullColumn(URL_IN, NULL_SKILLS);
    expect(next).not.toBeNull();
    const params = new URL(next as string).searchParams;
    expect(params.get("columns")).toBe('"assessment_id","student_id","score","missed"');
    expect(params.get("on_conflict")).toBe("assessment_id,student_id");
  });

  it("leaves other failures alone", () => {
    expect(urlWithoutNullColumn(URL_IN, JSON.stringify({ code: "23505", message: "duplicate key" }))).toBeNull();
    expect(urlWithoutNullColumn(URL_IN, "not json")).toBeNull();
    expect(
      urlWithoutNullColumn(
        URL_IN.replace("%2C%22skills%22", ""),
        NULL_SKILLS,
      ),
    ).toBeNull();
  });
});
