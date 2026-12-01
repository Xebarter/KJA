/*
 * Keeps every primary report card on ONE A4 page.
 *
 * A card keeps its normal, generous spacing whenever it fits. Only a card taller than one A4 page is
 * trimmed, in steps: gentle spacing (fit-1), a slimmer masthead (fit-2), a tighter lower block (fit-3), tighter table rows (fit-4), and
 * finally a small uniform scale as a last resort. Steps are cumulative and stop at the first one that
 * fits, so short cards are never squeezed. The script runs inside the self-contained print HTML, so the
 * downloaded PDF, the print studio preview and the browser print dialog all agree.
 */
export const REPORT_FIT_SCRIPT = `
(function () {
  var PAGE_PX = 297 / 25.4 * 96;
  var TARGET_PX = PAGE_PX - 4;
  var MIN_SCALE = 0.55;
  var LEVELS = ["fit-1", "fit-2", "fit-3", "fit-4"];

  function setLevel(card, count) {
    for (var i = 0; i < LEVELS.length; i++) card.classList.toggle(LEVELS[i], i < count);
  }

  function reset(card, edge) {
    setLevel(card, 0);
    card.style.zoom = "";
    card.style.width = "";
    card.style.maxWidth = "";
    card.style.minHeight = "";
    if (edge) edge.style.minHeight = "";
  }

  function contentHeight(card, edge) {
    var previousCard = card.style.minHeight;
    var previousEdge = edge ? edge.style.minHeight : "";
    card.style.minHeight = "0";
    if (edge) edge.style.minHeight = "0";
    var height = card.getBoundingClientRect().height;
    card.style.minHeight = previousCard;
    if (edge) edge.style.minHeight = previousEdge;
    return height;
  }

  function applyScale(card, scale) {
    card.style.zoom = String(scale);
    card.style.maxWidth = "none";
    card.style.width = (210 / scale).toFixed(3) + "mm";
  }

  function fitCard(card) {
    var edge = card.querySelector(".acd-sheet-edge");
    reset(card, edge);

    for (var level = 0; level <= LEVELS.length; level++) {
      setLevel(card, level);
      if (contentHeight(card, edge) <= PAGE_PX - 1) return;
    }

    // Still too tall at the full squeeze: find the largest scale that fits (wider layout reflows text).
    var low = MIN_SCALE;
    var high = 1;
    for (var i = 0; i < 10; i++) {
      var mid = (low + high) / 2;
      applyScale(card, mid);
      if (contentHeight(card, edge) <= TARGET_PX) low = mid;
      else high = mid;
    }
    applyScale(card, low);
    var guard = 0;
    while (contentHeight(card, edge) > TARGET_PX && low > MIN_SCALE && guard < 20) {
      low = Math.max(MIN_SCALE, low - 0.01);
      applyScale(card, low);
      guard++;
    }
    var min = (296.5 / low).toFixed(3) + "mm";
    card.style.minHeight = min;
    if (edge) edge.style.minHeight = "calc(" + min + " - 3.5mm)";
  }

  function fitAll() {
    var cards = document.querySelectorAll("article.acd-sheet.is-primary");
    for (var i = 0; i < cards.length; i++) fitCard(cards[i]);
  }

  window.__kjaFitReportPages = fitAll;

  function schedule() {
    var run = function () { try { fitAll(); } catch (e) {} };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
    else run();
  }

  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule);
  window.addEventListener("beforeprint", fitAll);
  if (window.matchMedia) {
    var mql = window.matchMedia("print");
    if (mql.addEventListener) mql.addEventListener("change", fitAll);
    else if (mql.addListener) mql.addListener(fitAll);
  }
})();
`;
