# Migrations

- If the system is flagged as **not** in production, do not create any data or code migrations. If you are unsure, ask the user first before creating migrations.
- If a schema or data migration is deemed necessary for backward compatibility, check if the system has a migration mechanism in place already. If it has, use it.
- If no migration mechanism is implemented yet, create one first so it can be reused in the future for other migrations.
- Create a rollback plan for migrations to allow reverting the changes during development and testing.
- Migrations handled via source-code that are needed only once must be removed as soon as the migration is confirmed to have been executed in production.
