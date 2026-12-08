-- Trigger functions run on their own; signed-in users never need to call them.
revoke execute on function public.sync_profile_email(), public.stamp_service(), public.log_service_change()
  from public, anon, authenticated;
