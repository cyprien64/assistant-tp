// Calcul des simulations hors du fil principal. Piloté par simulateur.js.
import { analyser } from "./circuit.js";
self.onmessage = ({ data: { numero, montage, analyses } }) => self.postMessage({ numero, resultat: analyser(montage, analyses) });
