-- Enable pg_cron and pg_net, and add central_url and central_cron_secret to Vault first.
select cron.schedule('central-delivery','* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='central_url') || '/api/dispatch',
    headers := jsonb_build_object('Content-Type','application/json','Authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='central_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 55000
  ) where exists (select from central.queue where due<=now() and attempts<5);
$job$);
