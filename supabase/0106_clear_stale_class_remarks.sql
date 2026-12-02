-- Clears stored primary Class Teacher remarks that still say results are incomplete.
-- supabase/0093 copied every existing P1-P7 class remark into primary_class_comments as if a teacher had written it,
-- so an "incomplete" remark from an earlier run was treated as a manual remark and written back on every regeneration.
-- Clearing those rows lets the comment engine write the current remark. Safe to re-run.

begin;

update public.primary_class_comments
set comment = null,
    updated_at = now()
where comment ilike '%are incomplete this term.%'
   or comment ilike '%will be completed once all subject results are recorded.%';

commit;
