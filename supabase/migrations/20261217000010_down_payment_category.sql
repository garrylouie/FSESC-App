-- Expense category "Down payment" (17 Dec 2026, app v1.12.1, Owner request).
-- Type Capital: part of the asset's cost (account 1510 Heavy Equipment), so it is shown as a memo line on the income
-- statement instead of an expense, and still counted as cash paid out. Final treatment to be confirmed by the accountant.
insert into public.expense_categories (category, account_code, category_type, needs_unit, active, notes)
select 'Down payment', '1510', 'Capital', false, true,
       'Down payment on equipment or other assets (part of asset cost, not an expense). Link the unit if already enrolled. Treatment: accountant to confirm.'
where not exists (select 1 from public.expense_categories where lower(category) = 'down payment');
