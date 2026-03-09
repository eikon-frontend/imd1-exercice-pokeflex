// Nom de la balise du web component.
const TILT_TAG = "hover-tilt";

// Charge le composant au démarrage.
loadHoverTiltComponent();

/**
 * Charge et enregistre le web component hover-tilt.
 * Les cartes créées depuis le template (déjà en <hover-tilt>)
 * deviennent alors interactives automatiquement.
 */
async function loadHoverTiltComponent() {
  try {
    await customElements.whenDefined(TILT_TAG);
  } catch (error) {
    console.error("Impossible de charger hover-tilt :", error);
  }
}
