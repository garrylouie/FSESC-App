-- Daily gap job at 08:05 Asia/Manila (00:05 UTC): regenerates unlogged-time gaps for the last 3 closed operational days.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('fsesc-daily-gaps', '5 0 * * *', $job$
  select net.http_post(
    url := 'https://niepsmuvcvpsdafmmgcr.supabase.co/functions/v1/fsesc-api',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select value from public.app_private where key = 'cron_secret')),
    body := '{"fn":"dailyGapJob","args":[]}'::jsonb)
$job$);
