-- 7. The win rate: of the quotes that were decided (won or lost), the percentage won, rounded to 1 decimal place.
-- One row, one number. Careful: in SQLite 3 / 5 is 0, but 3.0 / 5 is 0.6.
SELECT ROUND(100.0 * SUM(status = 'won') / COUNT(*), 1) FROM quotes WHERE status IN ('won', 'lost');
