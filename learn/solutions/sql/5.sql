-- 5. For each customer with more than one quote: name and number of quotes. A to Z.
-- New word: HAVING. It filters groups, the way WHERE filters rows.
SELECT customers.name, COUNT(*)
FROM quotes JOIN customers ON customers.id = quotes.customer_id
GROUP BY customers.id HAVING COUNT(*) > 1 ORDER BY customers.name;
