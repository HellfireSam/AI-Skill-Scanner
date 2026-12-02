-- Runs once on first boot of the compose Postgres volume.
-- The application uses pfe_dev; the integration test resets pfe_test.
CREATE DATABASE pfe_test OWNER pfe;
