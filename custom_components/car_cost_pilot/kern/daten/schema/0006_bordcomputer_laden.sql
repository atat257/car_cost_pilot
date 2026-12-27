-- Bordcomputer beim Laden (AP7d).
-- anzeige_reset_km: Kilometerstand, bei dem der Zähler „ab Reset“ zurückgesetzt wurde; leer = kein Reset eingetragen.
ALTER TABLE ladung ADD COLUMN anzeige_reset_km INTEGER
    CHECK (anzeige_reset_km IS NULL OR (anzeige_reset_km >= 0 AND anzeige_reset_km <= km));
-- anzeige_ab_laden: Verbrauch „ab Laden“ in kWh/100 km als Dezimal-Text, abgelesen vor dieser Ladung.
ALTER TABLE ladung ADD COLUMN anzeige_ab_laden TEXT;
