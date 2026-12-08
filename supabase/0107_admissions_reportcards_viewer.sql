-- Admissions Report cards viewer: rename grant page id, allow Primary+Nursery reads,
-- and drop admissions write paths (prepare moved fully to academics).

begin;

-- Grant page id: report-cards → reportcards
update public.dashboard_access
set pages = (
  select coalesce(array_agg(distinct case when page = 'report-cards' then 'reportcards' else page end), '{}')
  from unnest(pages) as page
)
where dashboard = 'admissions'
  and 'report-cards' = any (pages);

-- Report cards: admissions may read every section; no longer write.
drop policy if exists report_cards_admissions_nursery_write on public.report_cards;
drop policy if exists report_cards_admissions_nursery_read on public.report_cards;
drop policy if exists report_cards_admissions_read on public.report_cards;
create policy report_cards_admissions_read on public.report_cards
  for select to authenticated
  using ((select public.is_admissions_staff()));

-- Related rows needed to open / download a card when the service role is unavailable.
drop policy if exists report_skill_lines_admissions_nursery on public.report_skill_lines;
drop policy if exists report_skill_lines_admissions_read on public.report_skill_lines;
create policy report_skill_lines_admissions_read on public.report_skill_lines
  for select to authenticated
  using (
    (select public.is_admissions_staff())
    and exists (
      select 1
      from public.report_cards card
      where card.id = report_skill_lines.report_card_id
    )
  );

drop policy if exists report_lines_admissions_read on public.report_lines;
create policy report_lines_admissions_read on public.report_lines
  for select to authenticated
  using (
    (select public.is_admissions_staff())
    and exists (
      select 1
      from public.report_cards card
      where card.id = report_lines.report_card_id
    )
  );

drop policy if exists report_line_parts_admissions_read on public.report_line_parts;
create policy report_line_parts_admissions_read on public.report_line_parts
  for select to authenticated
  using (
    (select public.is_admissions_staff())
    and exists (
      select 1
      from public.report_cards card
      where card.id = report_line_parts.report_card_id
    )
  );

drop policy if exists report_card_activities_admissions_read on public.report_card_activities;
create policy report_card_activities_admissions_read on public.report_card_activities
  for select to authenticated
  using (
    (select public.is_admissions_staff())
    and exists (
      select 1
      from public.report_cards card
      where card.id = report_card_activities.report_card_id
    )
  );

commit;
