"use client";

import { supprimerBien } from "@/lib/actions";

// Suppression d'un bien avec confirmation (irréversible). Le serveur refuse
// tout bien publié ou lié à un historique et renvoie le motif, affiché ici.
export default function SupprimerBien({ id, reference }: { id: string; reference: string }) {
  async function supprimer() {
    if (!window.confirm(`Supprimer ${reference} ? Cette action est irréversible.`)) return;
    const resultat = await supprimerBien(id);
    if (resultat && resultat.erreur) window.alert(resultat.erreur);
  }
  return (
    <button type="button" onClick={supprimer} className="btn-secondary text-red">
      Supprimer
    </button>
  );
}
