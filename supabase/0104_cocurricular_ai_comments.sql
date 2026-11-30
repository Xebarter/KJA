-- Remember the last co-curricular text written by the AI comment engine, so "Generate report cards"
-- can refresh engine-written co-curricular comments with AI while leaving comments typed or uploaded
-- by hand alone. Safe to re-run.

begin;

alter table public.report_cards
  add column if not exists ai_cocurricular_comment text;

comment on column public.report_cards.ai_cocurricular_comment is
  'Last overall co-curricular comment written by the comment engine (AI or template); a remark that no longer matches was edited by hand.';

do $$
begin
  if to_regclass('public.primary_activity_comments') is not null then
    alter table public.primary_activity_comments
      add column if not exists ai_comment text;
    comment on column public.primary_activity_comments.ai_comment is
      'Last activity comment written by the comment engine; a comment that no longer matches was typed or uploaded by hand.';
  end if;
end $$;

commit;
