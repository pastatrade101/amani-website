-- Designed email signatures (CMS → Mail → Mailboxes → Designed signature).
-- The card is stored as fields; the API builds the HTML with every value escaped.
-- Additive and safe to run more than once.
alter table mail_accounts add column if not exists signature_card jsonb;
