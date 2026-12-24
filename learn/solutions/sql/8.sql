-- 8. The one your product is built on: customer name, job and amount_cents of every quote that's still 'sent'
-- and has never been followed up (no touches at all). Biggest first.
SELECT customers.name, quotes.job, quotes.amount_cents
FROM quotes JOIN customers ON customers.id = quotes.customer_id
LEFT JOIN touches ON touches.quote_id = quotes.id
WHERE quotes.status = 'sent' AND touches.id IS NULL ORDER BY quotes.amount_cents DESC;
