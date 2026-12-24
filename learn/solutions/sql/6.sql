-- 6. Every customer's name and their total amount_cents won, 0 if none. Highest first, then A to Z.
-- A plain JOIN drops customers with no match. LEFT JOIN keeps them, with NULL in the gaps.
-- COALESCE(x, 0) turns a NULL into 0. Put the 'won' condition in the ON part, and ask yourself why.
SELECT customers.name, COALESCE(SUM(quotes.amount_cents), 0) AS won
FROM customers LEFT JOIN quotes ON quotes.customer_id = customers.id AND quotes.status = 'won'
GROUP BY customers.id ORDER BY won DESC, customers.name;
