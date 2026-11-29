-- Seasonal theme per puzzle. 'christmas' on the festive rows, NULL (empty) on
-- every other row, which means "the normal Cabinet look".
--
-- It is a plain text column rather than a true/false "is_christmas" flag so a
-- later season (Halloween, Easter...) is just a new value, with no new column.
--
-- Adding a nullable column with no default is instant: Postgres does not have
-- to rewrite the existing rows, it just treats them all as NULL.
--
-- Safe to run twice ("if not exists"). Run once in the Supabase SQL editor,
-- then fill it with: node scripts/tag-christmas.mjs --commit

alter table public.puzzles add column if not exists theme text;

comment on column public.puzzles.theme is
  'Seasonal look for this puzzle, e.g. ''christmas''. NULL = normal Cabinet theme.';
