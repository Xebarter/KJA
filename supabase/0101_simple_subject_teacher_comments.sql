-- Primary subject "Teacher's comment": short band remarks (1–2 words) instead of one phrase per mark.
-- Updates the active config only. Earlier migrations (0025, 0033) are not edited in place.
-- Safe to re-run.

do $$
declare
  cfg uuid;
begin
  select id into cfg from public.comment_engine_configs where status = 'active' limit 1;
  if cfg is null then
    raise notice 'No active comment_engine_configs row; skip simple subject teacher comments.';
    return;
  end if;

  -- Word window for subject teacher comments (replaces exact_words = 2).
  update public.comment_engine_configs
  set settings = jsonb_set(
        coalesce(settings, '{}'::jsonb),
        '{subject_teacher}',
        '{"min_words": 1, "max_words": 2}'::jsonb
      ),
      updated_at = now()
  where id = cfg;

  -- Insert the band remarks (group "band") once.
  insert into public.comment_templates (
    config_id, comment_type, template_group, band_code, template_text, min_words, max_words, status, sort_order
  )
  select cfg, 'subject_teacher', 'band', v.band_code, v.template_text, 1, 2, 'active', v.sort_order
  from (values
    ('excellent', 'Excellent', 1),
    ('excellent', 'Outstanding', 2),
    ('excellent', 'Excellent work', 3),
    ('very_good', 'Very good', 1),
    ('very_good', 'Commendable', 2),
    ('very_good', 'Well done', 3),
    ('good', 'Good work', 1),
    ('good', 'Good progress', 2),
    ('good', 'Good effort', 3),
    ('fair', 'Fair progress', 1),
    ('fair', 'Fair effort', 2),
    ('fair', 'Fair work', 3),
    ('needs_improvement', 'Needs improvement', 1),
    ('needs_improvement', 'Try harder', 2),
    ('needs_improvement', 'More effort', 3),
    ('weak', 'Needs support', 1),
    ('weak', 'Needs guidance', 2),
    ('weak', 'Keep trying', 3)
  ) as v(band_code, template_text, sort_order)
  where not exists (
    select 1 from public.comment_templates existing
    where existing.config_id = cfg
      and existing.comment_type = 'subject_teacher'
      and existing.template_group = 'band'
      and existing.band_code = v.band_code
      and existing.template_text = v.template_text
  );

  -- Retire the old per-mark (score_1 … score_100) and early band phrases.
  update public.comment_templates
  set status = 'archived',
      updated_at = now()
  where config_id = cfg
    and comment_type = 'subject_teacher'
    and status = 'active'
    and coalesce(template_group, '') <> 'band';
end $$;
