// Thème sombre, clair ou auto. Script classique chargé dans le head : le thème est posé avant le premier affichage, sans éclair blanc.
(() => {
  const CLE = "assistant-tp:theme", CHOIX = ["sombre", "clair", "auto"];
  const NOMS = { sombre: "Thème sombre", clair: "Thème clair", auto: "Thème auto" };
  const systeme = matchMedia("(prefers-color-scheme: light)");
  let choix = "sombre";
  try { const lu = localStorage.getItem(CLE); if (CHOIX.includes(lu)) choix = lu; } catch { /* navigation privée */ }

  function appliquer() {
    const theme = choix === "auto" ? (systeme.matches ? "clair" : "sombre") : choix;
    const change = document.documentElement.dataset.theme !== theme;
    document.documentElement.dataset.theme = theme;
    for (const b of document.querySelectorAll("[data-theme-bouton]")) {
      b.querySelector("use")?.setAttribute("href", `icons/interface.svg#theme-${choix}`);
      b.querySelector("span").textContent = choix === "auto" ? "Auto" : choix === "clair" ? "Clair" : "Sombre";
      b.setAttribute("aria-label", `${NOMS[choix]}. Changer de thème`);
    }
    // La barre du navigateur prend la couleur du fond de la page.
    if (document.body) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.body).backgroundColor);
    if (change) document.dispatchEvent(new Event("themechange"));
  }

  appliquer();
  systeme.addEventListener("change", appliquer);
  document.addEventListener("DOMContentLoaded", appliquer);
  addEventListener("load", appliquer);
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest?.("[data-theme-bouton]")) return;
    choix = CHOIX[(CHOIX.indexOf(choix) + 1) % CHOIX.length];
    try { localStorage.setItem(CLE, choix); } catch { /* navigation privée */ }
    appliquer();
  });
})();
