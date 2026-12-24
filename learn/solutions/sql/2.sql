-- 2. The job and amount_cents of quotes still waiting (status 'sent') worth $400 or more, biggest first.
SELECT job, amount_cents FROM quotes WHERE status = 'sent' AND amount_cents >= 40000 ORDER BY amount_cents DESC;
