"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Bien } from "@/lib/types";
import { formatDh, formatM2, TYPE_BIEN_LABELS, STATUT_JURIDIQUE_LABELS, DIFFUSION_LABELS, STATUT_COMMERCIAL_LABELS } from "@/lib/format";

function diffusionPill(etat: string) {
  const cls = etat === "publie" ? "pill-green" : etat === "archive" ? "pill-red" : "pill-neutral";
  return <span className={`pill ${cls}`}>{DIFFUSION_LABELS[etat] ?? etat}</span>;
}

// Mode d'entrée du bien : « via » s'il y a un apporteur lié, « direct » s'il n'y a que le propriétaire.
function modeEntree(b: Bien): "direct" | "via" | null {
  if (b.apporteurId) return "via";
  if (b.proprietaireId) return "direct";
  return null;
}

function origineTexte(b: Bien): string {
  const mode = modeEntree(b);
  if (mode === "via") {
    return b.proprietaireNom
      ? `Via ${b.apporteurNom} · Prop. : ${b.proprietaireNom}`
      : `Via ${b.apporteurNom}`;
  }
  if (mode === "direct") return `Direct · ${b.proprietaireNom}`;
  return "—";
}

export default function BiensTable({ biens }: { biens: Bien[] }) {
  const [recherche, setRecherche] = useState("");
  const [typeBien, setTypeBien] = useState("");
  const [statutCommercial, setStatutCommercial] = useState("");
  const [quartier, setQuartier] = useState("");
  const [etat, setEtat] = useState("");
  const [statutJuridique, setStatutJuridique] = useState("");
  const [surfaceMin, setSurfaceMin] = useState("");
  const [surfaceMax, setSurfaceMax] = useState("");
  const [prixMin, setPrixMin] = useState("");
  const [prixMax, setPrixMax] = useState("");
  const [chambresMin, setChambresMin] = useState("");
  const [chambresMax, setChambresMax] = useState("");

  // 29 novembre 2026 : le menu des types liste toujours les cinq types, présents ou non.
  const typesListe = Object.keys(TYPE_BIEN_LABELS);
  const statutsPresents = useMemo(() => Array.from(new Set(biens.map((b) => b.statutCommercial))), [biens]);
  const quartiersPresents = useMemo(
    () => Array.from(new Set(biens.map((b) => b.quartierNom).filter((q): q is string => !!q))).sort(),
    [biens]
  );

  const resultats = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    const min = surfaceMin.trim() === "" ? null : Number(surfaceMin.replace(",", "."));
    const max = surfaceMax.trim() === "" ? null : Number(surfaceMax.replace(",", "."));
    const pmin = prixMin.trim() === "" ? null : Number(prixMin.replace(/[\s\u00a0]/g, "").replace(",", "."));
    const pmax = prixMax.trim() === "" ? null : Number(prixMax.replace(/[\s\u00a0]/g, "").replace(",", "."));
    const cmin = chambresMin.trim() === "" ? null : Number(chambresMin);
    const cmax = chambresMax.trim() === "" ? null : Number(chambresMax);
    const cminOk = cmin !== null && !Number.isNaN(cmin);
    const cmaxOk = cmax !== null && !Number.isNaN(cmax);
    // 6 décembre 2026 : dès qu'un filtre est rempli, seuls les biens « Disponible » ressortent.
    // Sans filtre, tout s'affiche. Si Seb choisit lui-même un statut dans le menu « Tous statuts »,
    // son choix prime (sinon « Vendu » ne donnerait jamais rien). Affichage seulement.
    const filtreActif =
      q !== "" || typeBien !== "" || statutJuridique !== "" || quartier !== "" || etat !== "" ||
      (min !== null && !Number.isNaN(min)) || (max !== null && !Number.isNaN(max)) ||
      (pmin !== null && !Number.isNaN(pmin)) || (pmax !== null && !Number.isNaN(pmax)) || cminOk || cmaxOk;
    return biens.filter((b) => {
      if (filtreActif && !statutCommercial && b.statutCommercial !== "disponible") return false;
      if (q) {
        const correspond =
          b.reference.toLowerCase().includes(q) || b.titre.toLowerCase().includes(q);
        if (!correspond) return false;
      }
      if (typeBien && b.typeBien !== typeBien) return false;
      if (statutCommercial && b.statutCommercial !== statutCommercial) return false;
      if (statutJuridique && b.statutJuridique !== statutJuridique) return false;
      if (quartier && b.quartierNom !== quartier) return false;
      // 23 novembre 2026 — filtre « État » (affichage seulement). « À rénover ou à démolir » = à_renover + a_demolir ;
      // « Semi-fini » reste à part. Un bien sans état ne ressort que sous « Tous ».
      if (etat === "en_exploitation" && b.etatBien !== "en_exploitation") return false;
      if (etat === "a_renover_demolir" && b.etatBien !== "a_renover" && b.etatBien !== "a_demolir") return false;
      if (etat === "semi_fini" && b.etatBien !== "semi_fini") return false;
      // Surface au sol : un bien sans surface au sol est écarté dès qu'une borne est saisie.
      if ((min !== null && !Number.isNaN(min)) || (max !== null && !Number.isNaN(max))) {
        if (b.surfaceSol === null || b.surfaceSol === undefined) return false;
        if (min !== null && !Number.isNaN(min) && b.surfaceSol < min) return false;
        if (max !== null && !Number.isNaN(max) && b.surfaceSol > max) return false;
      }
      // Prix de vente : un bien « sur demande » (sans prix) est écarté dès qu'une borne est saisie.
      if ((pmin !== null && !Number.isNaN(pmin)) || (pmax !== null && !Number.isNaN(pmax))) {
        if (b.prixSurDemande || b.prixVente === null || b.prixVente === undefined) return false;
        if (pmin !== null && !Number.isNaN(pmin) && b.prixVente < pmin) return false;
        if (pmax !== null && !Number.isNaN(pmax) && b.prixVente > pmax) return false;
      }
      // Chambres (6 décembre 2026) : fourchette stricte. Riad, villa et appartement sans nombre renseigné
      // restent dans la liste (pastille « à vérifier ») ; terrain et fonds de commerce sont écartés.
      if (cminOk || cmaxOk) {
        if (b.typeBien === "terrain" || b.typeBien === "fonds_commerce") return false;
        if (b.chambres !== null && b.chambres !== undefined) {
          if (cminOk && b.chambres < (cmin as number)) return false;
          if (cmaxOk && b.chambres > (cmax as number)) return false;
        }
      }
      return true;
    });
  }, [biens, recherche, typeBien, statutCommercial, quartier, etat, statutJuridique, surfaceMin, surfaceMax, prixMin, prixMax, chambresMin, chambresMax]);

  const chambresFiltre = chambresMin.trim() !== "" || chambresMax.trim() !== "";
  const chambresAVerifier = (b: Bien) => chambresFiltre && (b.chambres === null || b.chambres === undefined);
  const pastilleChambres = <span className="pill pill-neutral">Chambres à vérifier</span>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center md:gap-3">
        <input
          type="text"
          placeholder="Rechercher une référence, un titre…"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          className="input col-span-2 md:flex-1 md:min-w-[220px]"
        />
        <select value={typeBien} onChange={(e) => setTypeBien(e.target.value)} className="input md:w-auto">
          <option value="">Tous types</option>
          {typesListe.map((t) => (
            <option key={t} value={t}>
              {TYPE_BIEN_LABELS[t] ?? t}
            </option>
          ))}
        </select>
        <select value={statutCommercial} onChange={(e) => setStatutCommercial(e.target.value)} className="input md:w-auto">
          <option value="">Tous statuts</option>
          {statutsPresents.map((s) => (
            <option key={s} value={s}>
              {STATUT_COMMERCIAL_LABELS[s] ?? s}
            </option>
          ))}
        </select>
        <select
          value={statutJuridique}
          onChange={(e) => setStatutJuridique(e.target.value)}
          className="input md:w-auto"
          aria-label="Statut juridique"
        >
          <option value="">Tous statuts juridiques</option>
          {Object.entries(STATUT_JURIDIQUE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={quartier} onChange={(e) => setQuartier(e.target.value)} className="input md:w-auto">
          <option value="">Tous quartiers</option>
          {quartiersPresents.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
        <select value={etat} onChange={(e) => setEtat(e.target.value)} className="input md:w-auto" aria-label="État">
          <option value="">Tous états</option>
          <option value="en_exploitation">En exploitation</option>
          <option value="a_renover_demolir">À rénover ou à démolir</option>
          <option value="semi_fini">Semi-fini</option>
        </select>
        {/* Surface au sol : deux champs vides, saisis à la main (liste déroulante vide, valeurs libres). */}
        <input
          type="text"
          inputMode="decimal"
          list="surfaces-min"
          placeholder="Surface à partir de (m²)"
          aria-label="Surface à partir de"
          value={surfaceMin}
          onChange={(e) => setSurfaceMin(e.target.value)}
          className="input md:w-auto md:min-w-[200px]"
        />
        <datalist id="surfaces-min" />
        <input
          type="text"
          inputMode="decimal"
          list="surfaces-max"
          placeholder="Surface jusqu'à (m²)"
          aria-label="Surface jusqu'à"
          value={surfaceMax}
          onChange={(e) => setSurfaceMax(e.target.value)}
          className="input md:w-auto md:min-w-[200px]"
        />
        <datalist id="surfaces-max" />
        {/* Chambres : deux champs vides, entiers, saisis à la main, comme la surface. */}
        <input
          type="text"
          inputMode="numeric"
          placeholder="Chambres : au moins"
          aria-label="Chambres : au moins"
          value={chambresMin}
          onChange={(e) => setChambresMin(e.target.value.replace(/\D/g, ""))}
          className="input md:w-auto md:min-w-[200px]"
        />
        <input
          type="text"
          inputMode="numeric"
          placeholder="Chambres : jusqu'à"
          aria-label="Chambres : jusqu'à"
          value={chambresMax}
          onChange={(e) => setChambresMax(e.target.value.replace(/\D/g, ""))}
          className="input md:w-auto md:min-w-[200px]"
        />
        {/* Prix de vente (DH) : deux champs vides, saisis à la main, comme la surface. */}
        <input
          type="text"
          inputMode="decimal"
          placeholder="Prix à partir de (DH)"
          aria-label="Prix à partir de"
          value={prixMin}
          onChange={(e) => setPrixMin(e.target.value)}
          className="input md:w-auto md:min-w-[200px]"
        />
        <input
          type="text"
          inputMode="decimal"
          placeholder="Prix jusqu'à (DH)"
          aria-label="Prix jusqu'à"
          value={prixMax}
          onChange={(e) => setPrixMax(e.target.value)}
          className="input md:w-auto md:min-w-[200px]"
        />
      </div>

      <div className="label-sm">
        {resultats.length} bien{resultats.length > 1 ? "s" : ""}
        {resultats.length !== biens.length ? ` sur ${biens.length}` : ""}
      </div>

      {/* iPhone : une carte par bien */}
      <ul className="md:hidden space-y-2">
        {resultats.length === 0 ? (
          <li className="card px-4 py-6 text-center text-sm text-muted">Aucun bien ne correspond.</li>
        ) : (
          resultats.map((b) => (
            <li key={b.id}>
              <Link href={`/biens/${b.id}`} className="card block p-4 active:bg-bg">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-accent">{b.reference}</div>
                    <div className="text-sm">{b.titre}</div>
                    <div className="text-xs text-muted">{origineTexte(b)}</div>
                  </div>
                  {diffusionPill(b.diffusionEtat)}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="font-medium text-text">
                    {b.prixSurDemande ? "Sur demande" : formatDh(b.prixVente)}
                  </span>
                  {b.surfaceSol ? <span>{formatM2(b.surfaceSol)}</span> : null}
                  <span>{TYPE_BIEN_LABELS[b.typeBien] ?? b.typeBien}</span>
                  {b.quartierNom && <span>{b.quartierNom}</span>}
                  {b.statutJuridique && <span>{STATUT_JURIDIQUE_LABELS[b.statutJuridique] ?? b.statutJuridique}</span>}
                  <span>{STATUT_COMMERCIAL_LABELS[b.statutCommercial] ?? b.statutCommercial}</span>
                  {chambresAVerifier(b) && pastilleChambres}
                </div>
              </Link>
            </li>
          ))
        )}
      </ul>

      <div className="card overflow-hidden hidden md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left label-sm border-b border-border">
              <th className="px-4 py-3 font-medium">Référence</th>
              <th className="px-4 py-3 font-medium">Titre</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Quartier</th>
              <th className="px-4 py-3 font-medium">Statut juridique</th>
              <th className="px-4 py-3 font-medium">Prix</th>
              <th className="px-4 py-3 font-medium">Diffusion</th>
              <th className="px-4 py-3 font-medium">Statut</th>
            </tr>
          </thead>
          <tbody>
            {resultats.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-muted">
                  Aucun bien ne correspond.
                </td>
              </tr>
            ) : (
              resultats.map((b) => (
                <tr key={b.id} className="border-b border-border last:border-0 hover:bg-bg">
                  <td className="px-4 py-3">
                    <Link href={`/biens/${b.id}`} className="font-medium text-accent hover:underline">
                      {b.reference}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {b.titre}
                    <div className="text-xs text-muted">{origineTexte(b)}</div>
                    {chambresAVerifier(b) && <div className="mt-1">{pastilleChambres}</div>}
                  </td>
                  <td className="px-4 py-3">{TYPE_BIEN_LABELS[b.typeBien] ?? b.typeBien}</td>
                  <td className="px-4 py-3">{b.quartierNom ?? "—"}</td>
                  <td className="px-4 py-3">
                    {b.statutJuridique ? STATUT_JURIDIQUE_LABELS[b.statutJuridique] ?? b.statutJuridique : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {b.prixSurDemande ? "Sur demande" : formatDh(b.prixVente)}
                    {b.surfaceSol ? <span className="label-sm"> · {formatM2(b.surfaceSol)}</span> : null}
                  </td>
                  <td className="px-4 py-3">{diffusionPill(b.diffusionEtat)}</td>
                  <td className="px-4 py-3">
                    <span className="pill pill-neutral">
                      {STATUT_COMMERCIAL_LABELS[b.statutCommercial] ?? b.statutCommercial}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
