<?php
/* Optional als Mittwald-Cronjob (täglich, z. B. 02:00): erzeugt die Tagessicherung auch an Tagen ohne Zugriff.
   Nur über die Kommandozeile aufrufbar. */
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(403); exit; }
require __DIR__ . '/lib.php';
$f = daily_backup();
echo $f ? "Sicherung erstellt: $f\n" : "Sicherung für heute existiert bereits.\n";
