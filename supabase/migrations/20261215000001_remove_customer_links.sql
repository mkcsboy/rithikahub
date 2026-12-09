-- The owner dropped customer tracking links (REQUIREMENTS.md 3.4). Nothing in the app calls these.
-- The tracking links themselves are the only data removed; tickets, history and files stay.
drop function public.share_ticket(uuid, boolean);
drop function public.current_link(uuid);
drop function public.track_add_file(text, bigint, text);
drop function public.track_can_upload(text, bigint);
drop function public.track_consent(text);
drop function public.track_ticket(text);
drop function public.linked_ticket(text);
drop table public.ticket_links;
