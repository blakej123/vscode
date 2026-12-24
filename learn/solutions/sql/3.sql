-- 3. For each status: the status, how many quotes, and the total amount_cents. A to Z by status.
SELECT status, COUNT(*), SUM(amount_cents) FROM quotes GROUP BY status ORDER BY status;
