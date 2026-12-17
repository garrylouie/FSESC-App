-- Warehouse item coding (17 Dec 2026, app v1.11.1).
-- Every warehouse item gets an internal ITEM CODE (type prefix + 4 digits, e.g. SP-0001), the key used by stock and PRs.
-- PART NO. stays on the item as the maker's (OEM) number for equipment / vehicle parts only. No items or entries existed yet.
alter table public.spare_parts add column if not exists item_code text;
alter table public.spare_parts add column if not exists brand text;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stock_moves' and column_name = 'part_no') then
    alter table public.stock_moves rename column part_no to item_code; end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pr_lines' and column_name = 'part_no') then
    alter table public.pr_lines rename column part_no to item_code; end if;
end $$;
drop index if exists public.stock_moves_part_idx;
create index if not exists stock_moves_item_idx on public.stock_moves (item_code);
create unique index if not exists spare_parts_item_code_uq on public.spare_parts (item_code) where item_code is not null;
