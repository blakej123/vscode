-- 4. Customer name, job and amount_cents for every quote that was won. Biggest first.
SELECT customers.name, quotes.job, quotes.amount_cents
FROM quotes JOIN customers ON customers.id = quotes.customer_id
WHERE quotes.status = 'won' ORDER BY quotes.amount_cents DESC;
