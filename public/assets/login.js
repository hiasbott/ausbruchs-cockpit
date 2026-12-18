/* QR-Code für die Einrichtung des Zweitfaktors (wird nur auf dem Gerät erzeugt) */
(function () {
  var el = document.getElementById('qr');
  if (el && window.QRCode) new QRCode(el, { text: el.getAttribute('data-uri'), width: 200, height: 200, correctLevel: QRCode.CorrectLevel.M });
})();
