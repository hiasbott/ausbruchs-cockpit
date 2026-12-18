<?php
/* Vorlage: als config.php speichern und ausfüllen. Diese Datei liegt außerhalb des Webverzeichnisses. */
return [
    // MySQL-Datenbank aus dem Mittwald-Kundencenter (Datenbanken → MySQL)
    'db_dsn'  => 'mysql:host=DATENBANK-HOST;dbname=DATENBANK-NAME;charset=utf8mb4',
    'db_user' => 'DATENBANK-BENUTZER',
    'db_pass' => 'DATENBANK-PASSWORT',

    // Einmaliger Schlüssel für setup.php (mind. 20 Zeichen, zufällig). Nach der Einrichtung ohne Bedeutung.
    'setup_token' => 'HIER-ZUFAELLIGEN-SCHLUESSEL-EINTRAGEN',

    // ---------- Einrichtung (erscheint in Kopfzeile, Anmeldung, Bericht und Dateinamen) ----------
    'einrichtung'  => 'Muster-Einrichtung',
    'traeger'      => '',                        // optional, z. B. als Alternativtext des Kundenlogos
    'vorgang'      => 'Skabies-Ausbruch 2026',   // GA-Aktenzeichen, sobald vorhanden
    'vorgang_kurz' => 'Skabies-2026',            // für Dateinamen (nur Buchstaben, Ziffern, Bindestrich)
    'kunden_logo'  => '',                        // z. B. 'assets/kunde-logo.jpg' – leer = nur Hygiene-System-Logo
    'app_kurz'     => 'Ausbruchs-Cockpit',       // Name in der Authenticator-App
    'session_name' => 'cockpit',                 // je Instanz eindeutig, falls mehrere auf einer Domain laufen

    // Bereiche in dieser Reihenfolge (auch Farbreihenfolge der Grafiken). Der übergreifende Bereich
    // (Personal ohne festen Wohnbereich) zählt nicht als „betroffener Bereich“.
    'bereiche'              => ['Wohnbereich 1', 'Wohnbereich 2', 'Pflege übergreifend'],
    'bereich_uebergreifend' => 'Pflege übergreifend',

    // Abmeldung nach Inaktivität (Minuten)
    'session_idle_min' => 30,

    // Aufbewahrung der Tagessicherungen (Tage)
    'backup_days' => 30,
];
