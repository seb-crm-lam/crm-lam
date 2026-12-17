import { db } from "./db";
import type {
  Bien,
  BienPhoto,
  BonVisite,
  BonVisiteLigne,
  Contact,
  Demande,
  Document,
  Evenement,
  Prestation,
  Publication,
  Quartier,
  QuartierSansTexte,
  Recherche,
  Visite,
} from "./types";

// ---------------------------------------------------------------------------
// Mapping ligne SQLite -> objet typé
// ---------------------------------------------------------------------------

function toBool(v: unknown): boolean {
  return v === 1 || v === true;
}
function toBoolN(v: unknown): boolean | null {
  return v === null || v === undefined ? null : toBool(v);
}

function mapBien(row: any): Bien {
  return {
    ...row,
    transaction: row.transaction_,
    prixSurDemande: toBool(row.prixSurDemande),
    afficherPrixM2: toBool(row.afficherPrixM2),
    licenceExploitationTouristique: toBool(row.licenceExploitationTouristique),
    exclusivite: toBool(row.exclusivite),
    solutionCleEnMainChiffree: toBool(row.solutionCleEnMainChiffree),
    terrainViabilise: toBoolN(row.terrainViabilise),
    constructible: toBoolN(row.constructible),
    licenceAlcool: toBoolN(row.licenceAlcool),
    droitTerrasse: toBoolN(row.droitTerrasse),
    autorisationExploitation: toBoolN(row.autorisationExploitation),
    apporteurProcurationAuthentique: toBoolN(row.apporteurProcurationAuthentique),
    clesConfiees: toBoolN(row.clesConfiees),
    partageConfrere: toBoolN(row.partageConfrere),
    piecesFonds: toBoolN(row.piecesFonds),
    equipement: row.equipement ? JSON.parse(row.equipement) : null,
  } as Bien;
}

function mapContact(row: any): Contact {
  return {
    ...row,
    consentementProspection: toBool(row.consentementProspection),
    accordReponse: toBool(row.accordReponse),
    anonymise: toBool(row.anonymise),
  } as Contact;
}

// Quartiers d'une recherche : table RechercheQuartier (26 octobre 2026). Repli
// sur l'ancien champ quartierId pour les recherches créées avant ce changement ;
// à l'enregistrement, ce champ est vidé pour que le repli ne ressuscite pas un
// quartier décoché.
function mapRecherche(row: any): Recherche {
  let quartiers = db
    .prepare(
      `SELECT q.id, q.nom FROM RechercheQuartier rq
       JOIN Quartier q ON q.id = rq.quartierId
       WHERE rq.rechercheId = ? ORDER BY q.nom ASC`
    )
    .all(row.id) as { id: string; nom: string }[];
  if (quartiers.length === 0 && row.quartierId) {
    quartiers = db.prepare(`SELECT id, nom FROM Quartier WHERE id = ?`).all(row.quartierId) as { id: string; nom: string }[];
  }
  return {
    ...row,
    quartierIds: quartiers.map((q) => q.id),
    quartierNoms: quartiers.map((q) => q.nom),
  } as Recherche;
}

function mapDemande(row: any): Demande {
  return {
    ...row,
    lu: toBool(row.lu),
    alerteEnvoyee: toBool(row.alerteEnvoyee),
    exploite: toBoolN(row.exploite),
  } as Demande;
}

// ---------------------------------------------------------------------------
// Biens
// ---------------------------------------------------------------------------

const BIEN_SELECT = `
  SELECT b.*, b.transaction_ AS transaction_, q.nom AS quartierNom,
    TRIM(COALESCE(cp.prenom || ' ', '') || cp.nom) AS proprietaireNom,
    TRIM(COALESCE(ca.prenom || ' ', '') || ca.nom) AS apporteurNom
  FROM Bien b
  LEFT JOIN Quartier q ON q.id = b.quartierId
  LEFT JOIN Contact cp ON cp.id = b.proprietaireId
  LEFT JOIN Contact ca ON ca.id = b.apporteurId
`;

export function listBiens(): Bien[] {
  return db.prepare(`${BIEN_SELECT} ORDER BY b.createdAt DESC`).all().map(mapBien);
}

export function listQuartiers(): Quartier[] {
  return db
    .prepare(`SELECT * FROM Quartier ORDER BY nom ASC`)
    .all()
    .map((r: any) => ({ ...r, texteIntroductionPublie: toBool(r.texteIntroductionPublie) }));
}

export function listPrestations(): Prestation[] {
  return db.prepare(`SELECT * FROM Prestation ORDER BY rowid ASC`).all() as Prestation[];
}

export function getBien(id: string): Bien | undefined {
  const row = db.prepare(`${BIEN_SELECT} WHERE b.id = ?`).get(id);
  return row ? mapBien(row) : undefined;
}

export function getBienPhotos(bienId: string): BienPhoto[] {
  return db
    .prepare(`SELECT * FROM BienPhoto WHERE bienId = ? ORDER BY ordre ASC`)
    .all(bienId)
    .map((r: any) => ({ ...r, exifNettoye: toBool(r.exifNettoye) }));
}

export function getBienPrestations(bienId: string): Prestation[] {
  return db
    .prepare(
      `SELECT p.* FROM Prestation p
       JOIN BienPrestation bp ON bp.prestationId = p.id
       WHERE bp.bienId = ?
       ORDER BY p.rowid ASC`
    )
    .all(bienId) as Prestation[];
}

function mapDocument(row: any): Document {
  return { ...row, signe: toBool(row.signe) } as Document;
}

export function getBienDocuments(bienId: string): Document[] {
  return db
    .prepare(`SELECT * FROM Document WHERE bienId = ? ORDER BY dateGeneration DESC`)
    .all(bienId)
    .map(mapDocument);
}

export function getDocument(id: string): Document | undefined {
  const row = db.prepare(`SELECT * FROM Document WHERE id = ?`).get(id);
  return row ? mapDocument(row) : undefined;
}

// Feu vert de publication (cadrage §0 / A21) : titre, type, quartier,
// surface, prix (ou sur demande), statut juridique titré/melkia, ≥1 photo,
// mandat signé, autorisation de diffusion, certificat < 3 mois.
export interface FeuVert {
  total: number;
  obtenus: number;
  manquants: string[];
}

export function calculerFeuVert(bien: Bien): FeuVert {
  const photos = getBienPhotos(bien.id);
  const documents = getBienDocuments(bien.id);
  const mandatSigne = documents.some((d) => d.typeDocument === "mandat" && toBool(d.signe));

  const criteres: { label: string; ok: boolean }[] = [
    { label: "Titre", ok: !!bien.titre },
    { label: "Type de bien", ok: !!bien.typeBien },
    { label: "Quartier", ok: !!bien.quartierId },
    {
      label: "Surface",
      ok: !!(bien.surfaceSol || bien.surfaceHabitable || bien.surfaceTerrain),
    },
    { label: "Prix (ou sur demande)", ok: bien.prixSurDemande || !!bien.prixVente },
    {
      label: "Statut juridique (titré ou melkia)",
      ok: bien.statutJuridique === "titre_foncier" || bien.statutJuridique === "melkia" || bien.statutJuridique === "melkia_en_requisition",
    },
    { label: "Au moins une photo", ok: photos.length > 0 },
    { label: "Mandat signé par tous", ok: mandatSigne },
    { label: "Autorisation de diffusion", ok: mandatSigne },
    { label: "Certificat de propriété < 3 mois", ok: false }, // jamais simulé dans ce prototype
  ];

  return {
    total: criteres.length,
    obtenus: criteres.filter((c) => c.ok).length,
    manquants: criteres.filter((c) => !c.ok).map((c) => c.label),
  };
}

// ---------------------------------------------------------------------------
// Contacts et recherches
// ---------------------------------------------------------------------------

export function listContacts(): Contact[] {
  return db.prepare(`SELECT * FROM Contact ORDER BY dateDernierContact DESC`).all().map(mapContact);
}

// Pour l'écran liste : ajoute le signal « a une recherche active » sans
// obliger chaque appelant à recharger les recherches séparément.
export type BienPropose = { id: string; reference: string; titre: string | null };

export function listContactsAvecRechercheActive(): (Contact & { rechercheActive: boolean; biensProposes: BienPropose[] })[] {
  // « Biens proposés » : biens liés à un événement du contact (envoi WhatsApp,
  // visite…), hors envois annulés (« WhatsApp non parti »). Calculé, jamais saisi.
  const lignes = db
    .prepare(
      `SELECT DISTINCT e.contactId AS contactId, b.id AS id, b.reference AS reference, b.titre AS titre
         FROM Evenement e JOIN Bien b ON b.id = e.bienId
        WHERE e.contactId IS NOT NULL AND e.typeEvenement <> 'whatsapp_non_envoye'
          AND NOT EXISTS (SELECT 1 FROM Evenement a WHERE a.typeEvenement = 'whatsapp_non_envoye' AND a.evenementLieId = e.id)
        ORDER BY b.reference`
    )
    .all() as { contactId: string; id: string; reference: string; titre: string | null }[];
  const biensParContact = new Map<string, BienPropose[]>();
  for (const l of lignes) {
    const liste = biensParContact.get(l.contactId) ?? [];
    liste.push({ id: l.id, reference: l.reference, titre: l.titre });
    biensParContact.set(l.contactId, liste);
  }
  const idsAvecRecherche = new Set(
    (db.prepare(`SELECT DISTINCT contactId FROM Recherche WHERE statut = 'actif'`).all() as { contactId: string }[]).map(
      (r) => r.contactId
    )
  );
  return listContacts().map((c) => ({
    ...c,
    rechercheActive: idsAvecRecherche.has(c.id),
    biensProposes: biensParContact.get(c.id) ?? [],
  }));
}

// Biens déjà proposés à un contact (même définition que « Biens proposés » de
// la fiche contact : événement lié au bien, hors envois annulés). Renvoie, par
// bien, la date de la dernière proposition. Calculé, jamais saisi.
export function getBiensProposesPourContact(contactId: string): Map<string, string> {
  const lignes = db
    .prepare(
      `SELECT e.bienId AS bienId, MAX(e.dateEvenement) AS derniere
         FROM Evenement e
        WHERE e.contactId = ? AND e.bienId IS NOT NULL
          AND e.typeEvenement <> 'whatsapp_non_envoye'
          AND NOT EXISTS (SELECT 1 FROM Evenement a WHERE a.typeEvenement = 'whatsapp_non_envoye' AND a.evenementLieId = e.id)
        GROUP BY e.bienId`
    )
    .all(contactId) as { bienId: string; derniere: string }[];
  return new Map(lignes.map((l) => [l.bienId, l.derniere]));
}

// Sens inverse : contacts à qui un bien a déjà été proposé, avec la date de la
// dernière proposition (même règle que ci-dessus).
export function getContactsAyantRecuBien(bienId: string): Map<string, string> {
  const lignes = db
    .prepare(
      `SELECT e.contactId AS contactId, MAX(e.dateEvenement) AS derniere
         FROM Evenement e
        WHERE e.bienId = ? AND e.contactId IS NOT NULL
          AND e.typeEvenement <> 'whatsapp_non_envoye'
          AND NOT EXISTS (SELECT 1 FROM Evenement a WHERE a.typeEvenement = 'whatsapp_non_envoye' AND a.evenementLieId = e.id)
        GROUP BY e.contactId`
    )
    .all(bienId) as { contactId: string; derniere: string }[];
  return new Map(lignes.map((l) => [l.contactId, l.derniere]));
}

export function getContact(id: string): Contact | undefined {
  const row = db.prepare(`SELECT * FROM Contact WHERE id = ?`).get(id);
  return row ? mapContact(row) : undefined;
}

export function getRecherchesForContact(contactId: string): Recherche[] {
  return db
    .prepare(`SELECT * FROM Recherche WHERE contactId = ? ORDER BY createdAt DESC`)
    .all(contactId)
    .map(mapRecherche);
}

export function getEvenementsForContact(contactId: string): Evenement[] {
  return db
    .prepare(`SELECT * FROM Evenement WHERE contactId = ? ORDER BY dateEvenement DESC`)
    .all(contactId) as Evenement[];
}

// Envois WhatsApp du jour — correction possible depuis « Ma journée » (A8).
// Fenêtre retenue : la journée en cours (heure du Mac).
export type EnvoiDuJour = Evenement & {
  contactNom: string | null;
  contactPrenom: string | null;
  bienReference: string | null;
  annule: boolean;
};

function debutDeJourneeSqlite(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

export function getEnvoisWhatsappDuJour(): EnvoiDuJour[] {
  const rows = db
    .prepare(
      `SELECT e.*, c.nom AS contactNom, c.prenom AS contactPrenom, b.reference AS bienReference,
         EXISTS (SELECT 1 FROM Evenement a WHERE a.typeEvenement = 'whatsapp_non_envoye' AND a.evenementLieId = e.id) AS annule
       FROM Evenement e
       LEFT JOIN Contact c ON c.id = e.contactId
       LEFT JOIN Bien b ON b.id = e.bienId
       WHERE e.typeEvenement = 'whatsapp_envoye' AND julianday(e.dateEvenement) >= julianday(?)
       ORDER BY julianday(e.dateEvenement) DESC`
    )
    .all(debutDeJourneeSqlite()) as any[];
  return rows.map((r) => ({ ...r, annule: toBool(r.annule) }));
}

export function getEvenementsForBien(bienId: string): Evenement[] {
  return db
    .prepare(`SELECT * FROM Evenement WHERE bienId = ? ORDER BY dateEvenement DESC`)
    .all(bienId) as Evenement[];
}

// ---------------------------------------------------------------------------
// Rapprochement — schéma à paliers (cadrage §3 + précisions Seb du 19/09/2026) :
//   - surface : un bien sous la surface min. demandée
//       0 à 15 %   → « proche du critère »
//       15 à 30 %  → « élargi » (remonte quand même, mis en évidence à part)
//       > 30 %     → exclu
//   - prix : uniquement pour un bien plus grand que la surface min. demandée
//     (un bien plus grand coûte naturellement plus cher — ce n'est pas
//     éliminatoire si le budget reste globalement respecté), même paliers
//     au-dessus du budget max : 0-15 % proche, 15-30 % élargi, > 30 % exclu.
//     Un bien plus cher qui n'est PAS plus grand n'a droit à aucune
//     tolérance (dépassement direct = exclu).
// Le niveau retenu pour un bien est le plus défavorable des deux (surface,
// prix).
// ---------------------------------------------------------------------------

export type NiveauCorrespondance = "correspond" | "a_verifier" | "proche" | "elargi" | "hors_critere";

export interface MatchResult {
  bien: Bien;
  correspondance: NiveauCorrespondance;
  raison: string;
}

type Niveau = 0 | 1 | 2 | 3; // correspond / proche / elargi / exclu

function niveauEcart(ecart: number): Niveau {
  // ecart = fraction de dépassement (ex: 0.12 = 12 % en dessous / au-dessus)
  if (ecart <= 0) return 0;
  if (ecart <= 0.15) return 1;
  if (ecart <= 0.3) return 2;
  return 3;
}

const NIVEAU_LABEL: Record<Niveau, NiveauCorrespondance> = {
  0: "correspond",
  1: "proche",
  2: "elargi",
  3: "hors_critere",
};

interface EvaluationSurfacePrix {
  niveau: Niveau;
  raison: string;
}

function evaluerSurfacePrix(bien: Bien, recherche: Recherche): EvaluationSurfacePrix {
  let niveauSousMin: Niveau = 0;
  let niveauAuDessusMax: Niveau = 0;
  let bienPlusGrand = false;

  // Fourchette de surface (26 octobre 2026) : mêmes paliers de tolérance de
  // chaque côté — sous le minimum, au-dessus du maximum.
  if (bien.surfaceSol) {
    if (recherche.surfaceSolMin) {
      niveauSousMin = niveauEcart((recherche.surfaceSolMin - bien.surfaceSol) / recherche.surfaceSolMin);
      bienPlusGrand = bien.surfaceSol > recherche.surfaceSolMin;
    }
    if (recherche.surfaceSolMax) {
      niveauAuDessusMax = niveauEcart((bien.surfaceSol - recherche.surfaceSolMax) / recherche.surfaceSolMax);
      if (niveauAuDessusMax > 0) bienPlusGrand = false;
    }
  }
  const niveauSurface = Math.max(niveauSousMin, niveauAuDessusMax) as Niveau;

  let niveauPrix: Niveau = 0;
  if (recherche.budgetMax && bien.prixVente) {
    if (bienPlusGrand) {
      const ecart = (bien.prixVente - recherche.budgetMax) / recherche.budgetMax;
      niveauPrix = niveauEcart(ecart);
    } else if (bien.prixVente > recherche.budgetMax) {
      // Pas plus grand : aucune tolérance sur un dépassement de prix.
      niveauPrix = 3;
    }
  }

  const niveau = Math.max(niveauSurface, niveauPrix) as Niveau;

  const raisons: string[] = [];
  if (niveauSousMin >= 1) {
    raisons.push(
      niveauSousMin === 3
        ? "Surface insuffisante"
        : `Surface ${niveauSousMin === 2 ? "nettement " : "légèrement "}sous le minimum (${
            niveauSousMin === 2 ? "15-30 %" : "0-15 %"
          })`
    );
  }
  if (niveauAuDessusMax >= 1) {
    raisons.push(
      niveauAuDessusMax === 3
        ? "Surface trop grande"
        : `Surface ${niveauAuDessusMax === 2 ? "nettement " : "légèrement "}au-dessus du maximum (${
            niveauAuDessusMax === 2 ? "15-30 %" : "0-15 %"
          })`
    );
  }
  if (niveauPrix >= 1) {
    raisons.push(
      niveauPrix === 3
        ? "Prix au-dessus du budget"
        : `Bien plus grand, prix ${niveauPrix === 2 ? "nettement " : "légèrement "}au-dessus du budget (${
            niveauPrix === 2 ? "15-30 %" : "0-15 %"
          })`
    );
  }

  return {
    niveau,
    raison: raisons.length > 0 ? raisons.join(" · ") : "Correspond aux critères",
  };
}

// État du bien (26 octobre 2026) : le client souhaite « en exploitation » ou
// « autre » (à rénover, semi-fini, à démolir). Un bien sans état renseigné
// n'est pas écarté : il ressort « à vérifier ».
type EvaluationEtat = "ok" | "exclu" | "inconnu";

function evaluerEtat(bien: Bien, recherche: Recherche): EvaluationEtat {
  if (!recherche.etatBienRecherche) return "ok";
  if (!bien.etatBien) return "inconnu";
  const enExploitation = bien.etatBien === "en_exploitation";
  if (recherche.etatBienRecherche === "en_exploitation") return enExploitation ? "ok" : "exclu";
  return enExploitation ? "exclu" : "ok";
}

// Nombre de chambres (26 octobre 2026) : fourchette stricte, sans tolérance.
// Un bien dont le nombre de chambres n'est pas renseigné n'est pas écarté :
// il ressort « à vérifier ».
function evaluerChambres(bien: Bien, recherche: Recherche): EvaluationEtat {
  const chambresMin = recherche.chambresMin ?? null;
  const chambresMax = recherche.chambresMax ?? null;
  if (chambresMin === null && chambresMax === null) return "ok";
  if (bien.chambres === null || bien.chambres === undefined) return "inconnu";
  if (chambresMin !== null && bien.chambres < chambresMin) return "exclu";
  if (chambresMax !== null && bien.chambres > chambresMax) return "exclu";
  return "ok";
}

const RAISON_CHAMBRES_DIFFERENT = "Nombre de chambres hors fourchette";

// Combine l'évaluation surface/prix et celles de l'état et des chambres.
// Appelée seulement si aucune des deux n'est « exclu » (le bien est alors
// déjà écarté).
function conclure(
  evaluation: EvaluationSurfacePrix,
  etat: EvaluationEtat,
  chambres: EvaluationEtat = "ok"
): { correspondance: NiveauCorrespondance; raison: string } {
  const correspondance = NIVEAU_LABEL[evaluation.niveau];
  const inconnus: string[] = [];
  if (etat === "inconnu") inconnus.push("État du bien non renseigné");
  if (chambres === "inconnu") inconnus.push("Nombre de chambres non renseigné");
  if (inconnus.length === 0) return { correspondance, raison: evaluation.raison };
  const raisonInconnus = inconnus.join(" · ");
  if (evaluation.niveau === 0) return { correspondance: "a_verifier", raison: raisonInconnus };
  return { correspondance, raison: `${evaluation.raison} · ${raisonInconnus}` };
}

// Quartiers (plusieurs possibles) : aucun quartier choisi = tous. Un bien d'un
// sous-quartier correspond à la recherche de son quartier parent.
function quartierCorrespond(bien: Bien, recherche: Recherche): boolean {
  if (recherche.quartierIds.length === 0) return true;
  return recherche.quartierIds.some(
    (id) => bien.quartierId === id || isSousQuartierDe(bien.quartierId, id)
  );
}

const RAISON_ETAT_DIFFERENT = "État du bien différent du souhait";

export interface OptionsRapprochement {
  // Par défaut, les biens hors critère (type différent, hors quartier, ou
  // écart > 30 % en surface/prix) sont masqués. Seb peut demander à les voir.
  includeExclus?: boolean;
}

export function matchBiensPourRecherche(
  recherche: Recherche,
  options: OptionsRapprochement = {}
): MatchResult[] {
  // Décision de Seb du 3 décembre 2026 : seuls les biens « Disponible »
  // apparaissent dans le rapprochement (ni Vendu, ni Sous promesse, ni Loué, ni Retiré).
  const biens = listBiens().filter((b) => b.diffusionEtat !== "archive" && b.statutCommercial === "disponible");
  const results: MatchResult[] = [];

  for (const bien of biens) {
    if (recherche.typeBien && bien.typeBien !== recherche.typeBien) {
      if (options.includeExclus) {
        results.push({ bien, correspondance: "hors_critere", raison: "Type de bien différent" });
      }
      continue;
    }
    if (!quartierCorrespond(bien, recherche)) {
      if (options.includeExclus) {
        results.push({ bien, correspondance: "hors_critere", raison: "Hors quartier recherché" });
      }
      continue;
    }

    const etat = evaluerEtat(bien, recherche);
    if (etat === "exclu") {
      if (options.includeExclus) {
        results.push({ bien, correspondance: "hors_critere", raison: RAISON_ETAT_DIFFERENT });
      }
      continue;
    }

    const chambres = evaluerChambres(bien, recherche);
    if (chambres === "exclu") {
      if (options.includeExclus) {
        results.push({ bien, correspondance: "hors_critere", raison: RAISON_CHAMBRES_DIFFERENT });
      }
      continue;
    }

    const evaluation = evaluerSurfacePrix(bien, recherche);
    if (evaluation.niveau === 3 && !options.includeExclus) continue;

    results.push({ bien, ...conclure(evaluation, etat, chambres) });
  }
  const ordre: Record<NiveauCorrespondance, number> = { correspond: 0, a_verifier: 1, proche: 2, elargi: 3, hors_critere: 4 };
  return results.sort((a, b) => ordre[a.correspondance] - ordre[b.correspondance]);
}

export function matchRecherchesPourBien(
  bien: Bien,
  options: OptionsRapprochement = {}
): (MatchResult & { recherche: Recherche })[] {
  const recherches = db.prepare(`SELECT * FROM Recherche WHERE statut = 'actif'`).all().map(mapRecherche);
  const results: (MatchResult & { recherche: Recherche })[] = [];

  for (const recherche of recherches) {
    if (recherche.typeBien && bien.typeBien !== recherche.typeBien) {
      if (options.includeExclus) {
        results.push({ bien, recherche, correspondance: "hors_critere", raison: "Type de bien différent" });
      }
      continue;
    }

    let correspondance: NiveauCorrespondance = "correspond";
    let raison = "Correspond aux critères";
    let exclu = false;

    const etat = evaluerEtat(bien, recherche);
    if (!quartierCorrespond(bien, recherche)) {
      correspondance = "hors_critere";
      raison = "Hors quartier recherché";
      exclu = true;
    } else if (etat === "exclu") {
      correspondance = "hors_critere";
      raison = RAISON_ETAT_DIFFERENT;
      exclu = true;
    } else if (evaluerChambres(bien, recherche) === "exclu") {
      correspondance = "hors_critere";
      raison = RAISON_CHAMBRES_DIFFERENT;
      exclu = true;
    } else {
      const evaluation = evaluerSurfacePrix(bien, recherche);
      ({ correspondance, raison } = conclure(evaluation, etat, evaluerChambres(bien, recherche)));
      exclu = evaluation.niveau === 3;
    }
    if (exclu && !options.includeExclus) continue;
    results.push({ bien, recherche, correspondance, raison });
  }
  const ordre: Record<NiveauCorrespondance, number> = { correspond: 0, a_verifier: 1, proche: 2, elargi: 3, hors_critere: 4 };
  return results.sort((a, b) => ordre[a.correspondance] - ordre[b.correspondance]);
}

function isSousQuartierDe(quartierId: string | null, parentId: string): boolean {
  if (!quartierId) return false;
  const q = db.prepare(`SELECT quartierParentId FROM Quartier WHERE id = ?`).get(quartierId) as any;
  return !!q && q.quartierParentId === parentId;
}

// ---------------------------------------------------------------------------
// Ma journée
// ---------------------------------------------------------------------------

export function getDemandesSansReponse(): Demande[] {
  return db
    .prepare(`SELECT * FROM Demande WHERE dateReponse IS NULL ORDER BY dateReception ASC`)
    .all()
    .map(mapDemande);
}

// Quartiers à signaler dans « Ma journée » (décisions de Seb du 8 novembre 2026) :
// texte d'introduction non publié ET au moins un bien publié dans le quartier.
// Les brouillons, off-market et archivés ne comptent pas. La ligne reste
// affichée tant que Seb n'a pas cliqué sur « Texte publié ». Tout est calculé à
// l'affichage : rien n'est écrit ici (la date vient de la première publication).
export const ETATS_DIFFUSION_QUARTIER = ["publie"];

export function getQuartiersSansTexte(): QuartierSansTexte[] {
  const etats = ETATS_DIFFUSION_QUARTIER.map((e) => `'${e}'`).join(", ");
  return db
    .prepare(
      `SELECT q.*,
              COUNT(b.id) AS nbBiensPublies,
              COALESCE(MIN(b.siteDernierePublication), q.datePremierSignalement) AS depuis
       FROM Quartier q
       JOIN Bien b ON b.quartierId = q.id
       WHERE q.texteIntroductionPublie = 0
         AND b.diffusionEtat IN (${etats})
       GROUP BY q.id
       ORDER BY depuis ASC, q.nom ASC`
    )
    .all()
    .map((r: any) => ({ ...r, texteIntroductionPublie: toBool(r.texteIntroductionPublie) }));
}

export function getBiensRetiresARelancer(): Bien[] {
  return db
    .prepare(`${BIEN_SELECT} WHERE b.statutCommercial = 'retire' ORDER BY b.updatedAt ASC`)
    .all()
    .map(mapBien);
}

export interface ClientAbouti {
  contact: Contact;
  bien: Bien | null;
  dateVente: string | null;
}

export function getClientsAboutisARelancer(): ClientAbouti[] {
  const rows = db
    .prepare(
      `SELECT c.*, b.id as bienId2, b.reference as bienRef
       FROM Contact c
       LEFT JOIN Bien b ON b.acheteurId = c.id
       WHERE c.statut = 'abouti'`
    )
    .all() as any[];
  return rows.map((r) => ({
    contact: mapContact(r),
    bien: r.bienId2 ? (getBien(r.bienId2) ?? null) : null,
    dateVente: r.dateDernierContact,
  }));
}

export function heuresDepuis(dateIso: string): number {
  // Même règle que lib/format.ts : une date SQLite sans fuseau est en UTC.
  const texte = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(dateIso) ? dateIso.replace(" ", "T") + "Z" : dateIso;
  return (Date.now() - new Date(texte).getTime()) / 3_600_000;
}

// ---------------------------------------------------------------------------
// Bons de visite et visites (A30/A31 — claude/CRM_LAM_schema_donnees.md §8-10)
// ---------------------------------------------------------------------------

function mapBonVisite(row: any): BonVisite {
  return { ...row, signe: toBool(row.signe) } as BonVisite;
}

function mapVisite(row: any): Visite {
  return {
    ...row,
    pieceIdentiteVue: toBool(row.pieceIdentiteVue),
    motifs: row.motifs ? JSON.parse(row.motifs) : null,
  } as Visite;
}

export function getBonVisite(id: string): BonVisite | undefined {
  const row = db.prepare(`SELECT * FROM BonVisite WHERE id = ?`).get(id);
  return row ? mapBonVisite(row) : undefined;
}

export function getBonsVisitePourContact(contactId: string): BonVisite[] {
  return db
    .prepare(`SELECT * FROM BonVisite WHERE contactId = ? ORDER BY dateCreation DESC`)
    .all(contactId)
    .map(mapBonVisite);
}

export function getBonVisiteLignes(bonVisiteId: string): (BonVisiteLigne & { bien: Bien })[] {
  const rows = db
    .prepare(`SELECT * FROM BonVisiteLigne WHERE bonVisiteId = ? ORDER BY dateLigne ASC`)
    .all(bonVisiteId) as any[];
  return rows
    .map((r) => {
      const bien = getBien(r.bienId);
      if (!bien) return null;
      return { ...r, paraphe: toBool(r.paraphe), bien } as BonVisiteLigne & { bien: Bien };
    })
    .filter((l): l is BonVisiteLigne & { bien: Bien } => !!l);
}

export function getVisitesPourLigne(bonVisiteLigneId: string): Visite[] {
  return db
    .prepare(`SELECT * FROM Visite WHERE bonVisiteLigneId = ? ORDER BY dateVisite DESC`)
    .all(bonVisiteLigneId)
    .map(mapVisite);
}

// Toutes les visites d'un bien, tous bons de visite confondus — sert au
// compte rendu vendeur (A31 : « rendre compte des démarches », art. 6 du
// mandat V3.1). Le nom de l'acquéreur n'est jamais restitué au vendeur,
// mais on le garde ici pour l'écran interne.
export function getVisitesPourBien(
  bienId: string
): (Visite & { dateLigne: string; contactId: string; contactNom: string })[] {
  const rows = db
    .prepare(
      `SELECT v.*, bl.dateLigne, bv.contactId, c.prenom as contactPrenom, c.nom as contactNom
       FROM Visite v
       JOIN BonVisiteLigne bl ON bl.id = v.bonVisiteLigneId
       JOIN BonVisite bv ON bv.id = bl.bonVisiteId
       JOIN Contact c ON c.id = bv.contactId
       WHERE bl.bienId = ?
       ORDER BY v.dateVisite DESC`
    )
    .all(bienId) as any[];
  return rows.map((r) => ({
    ...mapVisite(r),
    dateLigne: r.dateLigne,
    contactId: r.contactId,
    contactNom: r.contactPrenom ? `${r.contactPrenom} ${r.contactNom}` : r.contactNom,
  }));
}


// ---------------------------------------------------------------------------
// Suivi des publications réseaux (1er novembre 2026)
// ---------------------------------------------------------------------------

export const SEUIL_ALERTE_PUBLICATION_JOURS = 14;

export function listPublicationsBien(bienId: string): Publication[] {
  return db
    .prepare(`SELECT * FROM Publication WHERE bienId = ? ORDER BY datePublication DESC, createdAt DESC`)
    .all(bienId) as Publication[];
}

export interface PublicationAgenda extends Publication {
  bienReference: string;
  bienTitre: string;
  bienDiffusionEtat: string;
}

export function listPublicationsPeriode(debut: string, fin: string): PublicationAgenda[] {
  return db
    .prepare(
      `SELECT p.*, b.reference AS bienReference, b.titre AS bienTitre, b.diffusionEtat AS bienDiffusionEtat
       FROM Publication p JOIN Bien b ON b.id = p.bienId
       WHERE p.datePublication >= ? AND p.datePublication <= ?
       ORDER BY p.datePublication ASC, p.createdAt ASC`
    )
    .all(debut, fin) as PublicationAgenda[];
}

export interface BienAPublier {
  bien: Bien;
  dernierePublication: string | null; // AAAA-MM-JJ, null = jamais publié
}

// Biens sans publication depuis plus de 14 jours (ou jamais publiés). Exclus :
// archivés, brouillons, retirés, vendus, loués. Off-market inclus depuis le
// 23 novembre 2026 (remplace l'exclusion du 1er novembre) : publication anonymisée,
// sans quartier ni prix, faite à la main par Seb.
export function getBiensAPublier(aujourdhui: string): BienAPublier[] {
  const seuil = SEUIL_ALERTE_PUBLICATION_JOURS;
  const rows = db
    .prepare(
      `SELECT b.id AS id, MAX(p.datePublication) AS derniere
       FROM Bien b LEFT JOIN Publication p ON p.bienId = b.id
       WHERE b.diffusionEtat IN ('publie', 'publie_hors_catalogue', 'off_market')
         AND b.statutCommercial IN ('disponible', 'sous_promesse')
       GROUP BY b.id`
    )
    .all() as { id: string; derniere: string | null }[];
  const jourMs = 86400000;
  const maintenant = new Date(aujourdhui + "T12:00:00Z").getTime();
  const resultat: BienAPublier[] = [];
  for (const r of rows) {
    const ecart = r.derniere ? Math.round((maintenant - new Date(r.derniere + "T12:00:00Z").getTime()) / jourMs) : Infinity;
    if (ecart > seuil) {
      const bien = getBien(r.id);
      if (bien) resultat.push({ bien, dernierePublication: r.derniere });
    }
  }
  // Jamais publiés d'abord, puis les plus anciens.
  return resultat.sort((a, b) => (a.dernierePublication ?? "").localeCompare(b.dernierePublication ?? ""));
}


// ---------------------------------------------------------------------------
// Biens présentés — vue calculée sur l'historique (envois WhatsApp, visites,
// saisies manuelles « bien_presente »), hors envois annulés. Rien n'est stocké
// en plus : une ligne par couple contact / bien.
// ---------------------------------------------------------------------------

export type Presentation = {
  bienId: string;
  reference: string;
  titre: string | null;
  contactId: string;
  contactNom: string;
  date: string;
  notes: string[];
  // Saisies manuelles (modifiables / supprimables), une par enregistrement.
  saisies: { id: string; date: string; note: string | null }[];
};

function presentations(filtreSql: string, param: string): Presentation[] {
  const lignes = db
    .prepare(
      `SELECT e.id AS id, e.typeEvenement AS type, e.dateEvenement AS date, e.detail AS detail,
              b.id AS bienId, b.reference AS reference, b.titre AS titre,
              c.id AS contactId, TRIM(COALESCE(c.prenom || ' ', '') || c.nom) AS contactNom
         FROM Evenement e
         JOIN Bien b ON b.id = e.bienId
         JOIN Contact c ON c.id = e.contactId
        WHERE ${filtreSql} AND e.typeEvenement <> 'whatsapp_non_envoye'
          AND NOT EXISTS (SELECT 1 FROM Evenement a WHERE a.typeEvenement = 'whatsapp_non_envoye' AND a.evenementLieId = e.id)
        ORDER BY e.dateEvenement DESC`
    )
    .all(param) as {
    id: string;
    type: string;
    date: string;
    detail: string | null;
    bienId: string;
    reference: string;
    titre: string | null;
    contactId: string;
    contactNom: string;
  }[];
  const parCouple = new Map<string, Presentation>();
  for (const l of lignes) {
    const cle = `${l.contactId}|${l.bienId}`;
    let p = parCouple.get(cle);
    if (!p) {
      p = { bienId: l.bienId, reference: l.reference, titre: l.titre, contactId: l.contactId, contactNom: l.contactNom, date: l.date, notes: [], saisies: [] };
      parCouple.set(cle, p);
    }
    if (l.type === "bien_presente") {
      if (l.detail) p.notes.push(l.detail);
      p.saisies.push({ id: l.id, date: l.date, note: l.detail });
    }
  }
  return Array.from(parCouple.values());
}

export function getPresentationsPourContact(contactId: string): Presentation[] {
  return presentations("e.contactId = ?", contactId);
}

export function getPresentationsPourBien(bienId: string): Presentation[] {
  return presentations("e.bienId = ?", bienId);
}
