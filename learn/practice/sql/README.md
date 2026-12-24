# SQL practice

A small cleaning company's records. Three tables:

**customers**: `id`, `name`, `town`, `joined` (a day, like `2026-01-05`)

**quotes**: `id`, `customer_id` (points to a customer), `job`, `amount_cents`, `sent` (a day), `status` (`'sent'`, `'won'` or `'lost'`)

**touches**: `id`, `quote_id` (points to a quote), `day`, `kind` (`'call'`, `'email'` or `'text'`)

Each `.sql` file has a question at the top. Write your query below it and run:

```
node learn/practice/sql/check.js        # all of them
node learn/practice/sql/check.js 3      # only number 3, showing your rows
```

Text goes in 'single quotes'. Money is in whole cents. Nothing you do can damage the data, because it's rebuilt on every run.
