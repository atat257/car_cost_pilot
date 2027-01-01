-- Kategorie „tuning“ (1.1.0). Eine Prüfregel lässt sich nur mit einer neuen Tabelle ändern; Spalten, Werte und
-- Reihenfolge bleiben. Der Posten wird zuerst ersetzt, sonst verletzt das Löschen von `regel` seinen Verweis.
CREATE TABLE regel_neu (
    id                  TEXT PRIMARY KEY,
    fahrzeug_id         TEXT NOT NULL REFERENCES fahrzeug(id) ON DELETE CASCADE,
    kategorie           TEXT NOT NULL CHECK (kategorie IN ('behoerde','versicherung','leasing_miete','pflege','wartung','tuning','sonstiges','dienstwagen','einnahme','einnahme_energie')),
    unterart            TEXT,
    bezeichnung         TEXT NOT NULL,
    betraege            TEXT NOT NULL CHECK (json_valid(betraege) AND json_type(betraege) = 'array'),
    intervall_monate    INTEGER NOT NULL CHECK (intervall_monate > 0),
    faelligkeitstag     INTEGER NOT NULL CHECK (faelligkeitstag BETWEEN 1 AND 31),
    start               TEXT NOT NULL CHECK (date(start) IS start),
    ende                TEXT CHECK (ende IS NULL OR date(ende) IS ende),
    modus               TEXT NOT NULL CHECK (modus IN ('automatisch','bestaetigung')),
    leistungszeitraum   INTEGER NOT NULL DEFAULT 1 CHECK (leistungszeitraum IN (0, 1)),
    erzeugt_bis         TEXT CHECK (erzeugt_bis IS NULL OR date(erzeugt_bis) IS erzeugt_bis),
    erstellt_am TEXT NOT NULL, erstellt_von TEXT, geaendert_am TEXT, geaendert_von TEXT,
    quelle TEXT NOT NULL DEFAULT 'manuell', geloescht_am TEXT
) STRICT;
INSERT INTO regel_neu SELECT * FROM regel;
CREATE TABLE kostenposten_neu (
    id                  TEXT PRIMARY KEY,
    fahrzeug_id         TEXT NOT NULL REFERENCES fahrzeug(id) ON DELETE CASCADE,
    datum               TEXT NOT NULL CHECK (date(datum) IS datum),
    kategorie           TEXT NOT NULL CHECK (kategorie IN ('behoerde','versicherung','leasing_miete','pflege','wartung','tuning','sonstiges','dienstwagen','einnahme','einnahme_energie')),
    unterart            TEXT,
    bezeichnung         TEXT NOT NULL,
    betrag_cent         INTEGER NOT NULL,                                -- negativ = Erstattung
    positionen          TEXT CHECK (positionen IS NULL OR (json_valid(positionen) AND json_type(positionen) = 'array')),
    km                  INTEGER,
    leistung_von        TEXT,
    leistung_bis        TEXT,
    durchgefuehrt_von   TEXT,
    material            TEXT,
    bemerkung           TEXT,
    tags                TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
    regel_id            TEXT REFERENCES regel_neu(id),
    regel_faellig_am    TEXT,
    status              TEXT NOT NULL DEFAULT 'gebucht' CHECK (status IN ('gebucht','offen')),
    erstellt_am TEXT NOT NULL, erstellt_von TEXT, geaendert_am TEXT, geaendert_von TEXT,
    quelle TEXT NOT NULL DEFAULT 'manuell', geloescht_am TEXT,
    UNIQUE (regel_id, regel_faellig_am),
    CHECK ((leistung_von IS NULL) = (leistung_bis IS NULL) AND (leistung_bis IS NULL OR leistung_bis >= leistung_von))
) STRICT;
INSERT INTO kostenposten_neu SELECT * FROM kostenposten;
DROP TABLE kostenposten;
DROP TABLE regel;
ALTER TABLE regel_neu RENAME TO regel;
ALTER TABLE kostenposten_neu RENAME TO kostenposten;
CREATE INDEX kostenposten_fz ON kostenposten(fahrzeug_id, datum);

-- Eine gespeicherte Kategorienliste muss jede Kategorie enthalten.
UPDATE einstellung
   SET wert = json_insert(wert, '$[#]', json('{"schluessel":"tuning","name":null,"aktiv":true}'))
 WHERE schluessel = 'auswahl_kategorien'
   AND NOT EXISTS (SELECT 1 FROM json_each(einstellung.wert) WHERE json_extract(value, '$.schluessel') = 'tuning');
