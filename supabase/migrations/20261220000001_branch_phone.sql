-- The shop's phone number, shown on the branches page.
alter table public.branches add column phone text check (phone ~ '^[0-9]{10}$');
