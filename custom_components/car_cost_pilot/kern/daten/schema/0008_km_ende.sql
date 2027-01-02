-- Kilometerstand bei Verkauf oder Rückgabe (1.1.0).
ALTER TABLE besitz ADD COLUMN km_ende INTEGER CHECK (km_ende IS NULL OR km_ende >= 0);
