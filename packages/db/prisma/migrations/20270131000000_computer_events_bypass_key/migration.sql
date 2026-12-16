-- 20270130000000_computer_events checked app.rls_bypass alone, which any session can set, so SQL
-- that ran for one tenant could read and write every Space's computer events. Require the bypass
-- key as every other *_system policy does (see 20261114120000_rls_bypass_key). The previous
-- release already sends the key.
ALTER POLICY computer_events_system ON "computer_events"
  USING ((SELECT app_rls_bypass()));
