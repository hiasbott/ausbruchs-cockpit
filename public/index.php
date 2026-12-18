<?php
/* Ausbruchs-Cockpit – Oberfläche (nur nach vollständiger Anmeldung) */
declare(strict_types=1);
require __DIR__ . '/../app/lib.php';
start_session();
send_headers();
$u = current_user();
if (!$u) { header('Location: login.php'); exit; }
$csrf = e($_SESSION['csrf']);
$v = APP_VERSION;
$E = einr();
?><!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#0091A7">
<meta name="csrf" content="<?= $csrf ?>">
<title>Ausbruchs-Cockpit – <?= e($E['einrichtung']) ?></title>
<link rel="icon" href="assets/favicon.png">
<link rel="stylesheet" href="assets/fonts.css?v=<?= $v ?>">
<link rel="stylesheet" href="assets/app.css?v=<?= $v ?>">
</head>
<body>
<?= logo_row() ?>
<div class="hs-band"><div class="wrap">
  <div>
    <div class="sub"><?= e($E['vorgang']) ?> · Version <?= $v ?></div>
    <h1>Ausbruchs-Cockpit Skabies <span class="einr">– <?= e($E['einrichtung']) ?></span></h1>
  </div>
  <div class="ctrl">
    <span class="hint" id="me"></span>
    <span class="hint klar" id="klar" hidden>Klarnamen aktiv – nur auf diesem Rechner</span>
    <label class="desk"><input type="checkbox" id="gross"> Großansicht</label>
    <a class="hl" href="hilfe.php">Hilfe</a>
    <a class="hl desk" href="login.php?a=pw">Passwort ändern</a>
    <a class="hl" href="login.php?logout=<?= $csrf ?>">Abmelden</a>
  </div>
</div></div>
<div class="hs-band-edge"></div>
<nav class="tabs"><div class="wrap" id="tabs"></div></nav>
<div class="wrap"><div class="banner" id="banner" hidden></div></div>

<main class="wrap">
<section id="t-lage"><p class="muted">Daten werden geladen …</p></section>
<section id="t-verlauf"></section>
<section id="t-personen"></section>
<section id="t-massnahmen"></section>
<section id="t-termine"></section>
<section id="t-tagebuch"></section>
<section id="t-export"></section>
<section id="t-verwaltung"></section>
</main>

<footer><div class="wrap">
  <div><b>Ausbruchs-Cockpit</b> – Server in Deutschland, Zugriff nur mit Anmeldung und Zweitfaktor. Daten pseudonymisiert (Kennungen statt Namen). Jede Änderung wird mit Name und Zeit protokolliert.</div>
  <div>Hygienesystem M. Bott · always a clean solution</div>
</div></footer>

<div class="modal" id="modal"><div class="dlg" id="dlg"></div></div>
<div class="toast" id="toast"></div>
<input type="file" id="mapIn" accept=".json,application/json" hidden>
<script src="assets/app.js?v=<?= $v ?>"></script>
</body>
</html>
