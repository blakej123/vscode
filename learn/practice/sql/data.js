import { DatabaseSync } from 'node:sqlite';

export function openDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, town TEXT, joined TEXT);
    CREATE TABLE quotes (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers, job TEXT, amount_cents INTEGER, sent TEXT, status TEXT);
    CREATE TABLE touches (id INTEGER PRIMARY KEY, quote_id INTEGER REFERENCES quotes, day TEXT, kind TEXT);
    INSERT INTO customers VALUES
      (1, 'Bay Dental', 'Rye', '2025-11-02'), (2, 'Oak Cafe', 'Rye', '2025-12-10'), (3, 'Hill Street Flats', 'Harrison', '2026-01-04'),
      (4, 'Rosa''s Bakery', 'Mamaroneck', '2025-09-15'), (5, 'North Gym', 'Harrison', '2026-01-20');
    INSERT INTO quotes VALUES
      (1, 1, 'Weekly clean', 120000, '2026-01-06', 'won'), (2, 1, 'Carpets', 45000, '2026-01-20', 'sent'), (3, 2, 'Kitchen deep clean', 30000, '2026-01-12', 'sent'),
      (4, 3, 'Stairwells', 240000, '2026-01-15', 'sent'), (5, 3, 'Windows', 60000, '2026-01-18', 'lost'), (6, 4, 'Ovens', 45000, '2025-12-01', 'won'),
      (7, 4, 'Floors', 52000, '2026-01-22', 'won'), (8, 2, 'Patio', 18000, '2026-01-25', 'lost');
    INSERT INTO touches VALUES
      (1, 1, '2026-01-08', 'call'), (2, 1, '2026-01-10', 'email'), (3, 2, '2026-01-27', 'email'), (4, 5, '2026-01-21', 'call'), (5, 7, '2026-01-23', 'text');
  `);
  return db;
}
