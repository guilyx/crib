// Bilingual UI. The source strings are French (the app was written for a French house), so the
// French text doubles as the translation key: `t('Pièces')` is 'Rooms' in English and a no-op in
// French. Keys live at the call site, which keeps the JSX readable and makes a missing translation
// fall back to something a user can still read.
import { useSyncExternalStore } from 'react'

export type Lang = 'fr' | 'en'

const EN: Record<string, string> = {
  // top bar & modes
  'Visite': 'Tour', 'Design': 'Design', 'Plan': 'Plan', 'Capture': 'Capture',
  'Projets': 'Projects', 'Panneau': 'Panel', 'Exporter': 'Export', 'Rendu': 'Render',
  'Enregistrer': 'Save', 'Annuler (Ctrl+Z)': 'Undo (Ctrl+Z)', 'Rétablir (Ctrl+Y)': 'Redo (Ctrl+Y)',
  'Ajouter un niveau': 'Add a level', 'enregistrement…': 'saving…', 'modifié': 'unsaved', 'enregistré': 'saved',
  // tools
  'Sélection (V)': 'Select (V)', 'Déplacer (G)': 'Move (G)', 'Tourner (R)': 'Rotate (R)',
  'Échelle (S)': 'Scale (S)', 'Mesurer (M)': 'Measure (M)',
  'Dessiner une pièce (P) — glissez un rectangle sur le plan': 'Draw a room (P) — drag a rectangle, or click its corners',
  'Tracer un mur (W) — cliquez deux points': 'Draw a wall (W) — click two points',
  'Percer une ouverture (O) — cliquez sur un mur': 'Cut an opening (O) — click on a wall',
  'Rendu photoréaliste de la vue courante (path tracing)': 'Photoreal render of the current view (path tracing)',
  // panel tabs
  'Pièces': 'Rooms', 'Meubles': 'Furniture', 'Objet': 'Inspector', 'Splats': 'Splats', 'Photos': 'Photos',
  // rooms panel
  'Plafonds': 'Ceilings', 'Toiture': 'Roof', 'Terrain': 'Terrain', 'Murs transparents': 'X-ray walls',
  'Soleil': 'Sun', 'Plafond': 'Ceiling', 'Sol': 'Floor', 'Murs': 'Walls', 'Type': 'Type',
  'Visiter': 'Visit', 'Visiter cette pièce': 'Walk into this room', 'pièces': 'rooms',
  'Niveau': 'Level', 'Hauteur': 'Height', 'Dalle': 'Slab', 'Longueur': 'Length', 'Épaisseur': 'Thickness',
  '+ Ajouter un niveau': '+ Add a level', 'Supprimer': 'Delete', 'Supprimer la pièce': 'Delete room',
  // reference drawing
  'Plan de référence': 'Reference plan', 'Importer une image de plan': 'Import a plan image',
  'envoi…': 'uploading…', 'Opacité': 'Opacity', 'Rotation': 'Rotation',
  'Calibrer l’échelle': 'Set the scale', 'Masquer': 'Hide', 'Afficher': 'Show',
  'Distance réelle': 'Real distance', '— aucun —': '— none —',
  'Dessinez ensuite les pièces par-dessus (outil Pièce) — le plan reste en fond.':
    'Then draw the rooms over it (Room tool) — the drawing stays underneath.',
  // rendering
  'Fluide': 'Fast', 'Équilibré': 'Balanced', 'Qualité': 'Quality', 'Exposition': 'Exposure',
  'Exposition automatique': 'Auto exposure',
  'rendu en cours': 'rendering', 'rendu terminé': 'render complete', 'préparation de la scène…': 'preparing the scene…',
  'aperçu · 150 (~45 s)': 'preview · 150 (~45 s)', 'standard · 500 (~2 min)': 'standard · 500 (~2 min)', 'fin · 1500 (~7 min)': 'fine · 1500 (~7 min)',
  'Enregistrer en PNG': 'Save as PNG', 'Quitter le rendu': 'Exit render',
  // inspector — walls & openings
  'Mur porteur': 'Load-bearing wall', 'Cloison': 'Partition', 'Ouverture': 'Opening',
  'Percer': 'Cut an opening', 'Porte': 'Door', 'Porte-fenêtre': 'French window', 'Fenêtre': 'Window',
  'Passage': 'Doorway', 'Pavé de verre': 'Glass block', 'Porte de garage': 'Garage door',
  'Largeur': 'Width', 'Allège': 'Sill', 'Position': 'Position',
  'Abattre le mur': 'Knock the wall through', 'Supprimer le mur': 'Delete the wall',
  'Murer / supprimer': 'Brick up / delete', 'Rétablir les dimensions du plan': 'Restore the surveyed size',
  'ajouté': 'added', 'ajoutée': 'added',
  'Mur porteur d’après le plan — à ne pas supprimer sans avis d’un professionnel.':
    'Load-bearing according to the plan — do not remove without professional advice.',
  // inspector — furniture
  'Déplacer': 'Move', 'Tourner': 'Rotate', 'Échelle': 'Scale', 'Taille': 'Size', 'Couleur': 'Colour',
  'Dupliquer': 'Duplicate', 'défaut': 'default',
  'Aligner contre le mur le plus proche': 'Align against the nearest wall',
  // rooms / types
  'Séjour': 'Living room', 'Chambre': 'Bedroom', 'Cuisine': 'Kitchen', 'Salle de bain': 'Bathroom',
  'WC': 'Toilet', 'Couloir': 'Hallway', 'Escalier': 'Stairs', 'Rangement': 'Storage',
  'Buanderie': 'Laundry', 'Garage': 'Garage', 'Extérieur': 'Outdoor', 'Pièce': 'Room',
  // projects
  'Nouveau projet': 'New project', 'Nom du nouveau projet': 'Name of the new project', 'Créer': 'Create',
  'Renommer': 'Rename', 'Nom du projet': 'Project name',
  'Aucun projet — créez-en un pour commencer.': 'No projects yet — create one to start.',
  'Un nouveau projet démarre sur un niveau vide : dessinez les pièces dans l’onglet Plan (outil Pièce), puis meublez.':
    'A new project starts with one empty level: draw the rooms in the Plan tab (Room tool), then furnish.',
  // welcome
  'Votre logement en 3D : dessinez-le, aménagez-le, rendez-le photoréaliste — en local, sur votre machine.':
    'Your home in 3D: draw it, furnish it, render it photoreal — locally, on your own machine.',
  'Partir d’un plan': 'Start from a plan',
  'Importez le plan de l’agence ou de l’architecte, calez l’échelle, dessinez par-dessus.':
    'Import the estate agent’s or architect’s plan, set the scale, draw over it.',
  'Partir de zéro': 'Start from scratch',
  'Tracez les pièces à la souris, en mètres, sur une grille de 5 cm.':
    'Draw the rooms with the mouse, in metres, on a 5 cm grid.',
  'Visiter la démo': 'Visit the demo',
  'Ce projet est vide — trois étapes :': 'This project is empty — three steps:',
  // splats & capture
  'Afficher les splats': 'Show splats', 'Afficher la maquette': 'Show the model',
  'Alignement sur la maquette': 'Align on the model', 'Réinit.': 'Reset', 'Gizmo': 'Gizmo',
  'Capture & reconstruction': 'Capture & reconstruction',
  // catalog categories and pieces
  'Salon': 'Lounge', 'Salle à manger': 'Dining', 'Bureau': 'Office', 'Déco': 'Decor', 'Technique': 'Utility',
  'Baignoire': 'Bathtub', 'Bibliothèque': 'Bookcase', 'Chaise de bureau': 'Desk chair', 'Chaudière': 'Boiler',
  'Cuisinière': 'Cooker', 'Douche 90': 'Shower 90', 'Étagère métal': 'Steel shelving', 'Évier': 'Sink unit',
  'Îlot central': 'Kitchen island', 'Jardinière': 'Planter', 'Lampadaire': 'Floor lamp', 'Lave-linge': 'Washing machine',
  'Meuble haut 120': 'Wall unit 120', 'Meuble haut 60': 'Wall unit 60', 'Meuble TV + écran 55"': 'TV unit + 55" screen',
  'Meuble vasque': 'Vanity unit', 'Miroir sur pied': 'Standing mirror', 'Plante verte': 'Houseplant',
  'Radiateur': 'Radiator', 'Réfrigérateur': 'Fridge', 'Sèche-serviettes': 'Towel radiator',
  'Table de jardin': 'Garden table', 'Tapis 2×3': 'Rug 2×3', 'Tapis rond': 'Round rug', 'Voiture': 'Car',
  // catalog & inspector
  'Ouvertures': 'Openings',
  'ouverture(s) dans ce mur': 'opening(s) in this wall',
  'Ce mur n’est pas sur le niveau courant.': 'This wall is not on the current level.',
  'Cette ouverture n’est pas sur le niveau courant.': 'This opening is not on the current level.',
  'Cette pièce n’est pas sur le niveau courant.': 'This room is not on the current level.',
  'Sélectionnez un meuble, un mur ou une ouverture dans la vue 3D.': 'Select a piece of furniture, a wall or an opening in the 3D view.',
  // exports
  'Modèle 3D (.glb)': '3D model (.glb)', 'Vue 3D (.png)': '3D view (.png)', 'Plan 2D (.svg)': '2D plan (.svg)',
  'Projet (.json)': 'Project (.json)', 'Blender, SketchUp, Twinmotion…': 'Blender, SketchUp, Twinmotion…',
  'la vue courante, pleine résolution': 'the current view, full resolution',
  'vectoriel, imprimable à l’échelle': 'vector, prints to scale', 'plan + aménagement': 'plan + design',
  // capture
  'Envoyer des médias': 'Upload media', 'Reconstruire': 'Reconstruct', 'Tâches': 'Jobs', 'Aucune tâche.': 'No jobs yet.',
  'Comment filmer :': 'How to film:', 'DUSt3R — quelques photos': 'DUSt3R — a handful of photos',
  'COLMAP — vidéos / séries denses': 'COLMAP — video / dense series', 'méthode': 'method',
  'pièce (placement auto)': 'room (auto placement)', 'degré SH': 'SH degree',
  'Astuce : utilisez l’outil Mesurer sur une porte (0,80 m) ou une pièce connue pour trouver l’échelle.':
    'Tip: measure a door (0.80 m) or a known room to work out the scale.',
  '(optionnel) Importez une image de plan dans le panneau, puis « Calibrer l’échelle ».':
    '(optional) Import a plan image in the panel, then “Set the scale”.',
  'Outil': 'Tool',
  ': glissez un rectangle par pièce (les murs suivent).': ': drag a rectangle per room (the walls follow).',
  'Passez en': 'Switch to', 'pour meubler, puis': 'to furnish, then',
  'pour une image photoréaliste.': 'for a photoreal image.',
  'P pièce · W mur · O ouverture · G/R/S déplacer, tourner, redimensionner · M mesurer · Ctrl+Z annuler':
    'P room · W wall · O opening · G/R/S move, rotate, scale · M measure · Ctrl+Z undo',
  'Générer le plan (murs, pièces, ouvertures)': 'Generate the plan (walls, rooms, openings)',
  'lecture du plan…': 'reading the plan…',
  'Détecte murs, pièces et ouvertures sur le plan importé': 'Detects walls, rooms and openings on the imported plan',
  'calibrez d’abord le plan de référence': 'calibrate the reference plan first',
  'Lumières': 'Lights', 'auto': 'auto', 'allumées': 'on', 'éteintes': 'off',
  // misc
  'Chargement…': 'Loading…', 'ok': 'ok', 'annuler': 'cancel', 'Rechercher': 'Search',
  'Aucune ouverture': 'No opening',
  // welcome
  'Dessinez votre logement.': 'Draw your home.', 'Meublez-le.': 'Furnish it.', 'Promenez-vous dedans.': 'Walk through it.',
  'Plans, meubles et rendus photoréalistes, sur votre propre machine. Sans compte, sans cloud.':
    'Plans, furniture and photoreal renders, on your own machine. No account, no cloud.',
  'Ouvrir « {name} » et s’y promener.': 'Open “{name}” and walk around it.',
  'Aucun projet existant.': 'No project yet.',
  'Mon logement': 'My home',
}

const KEY = 'crib:lang'
const stored = typeof localStorage !== 'undefined' ? (localStorage.getItem(KEY) as Lang | null) : null
const browserFr = typeof navigator !== 'undefined' && navigator.language.startsWith('fr')
let lang: Lang = stored ?? (browserFr ? 'fr' : 'en')
const listeners = new Set<() => void>()

export function getLang() { return lang }
export function setLang(l: Lang) {
  lang = l
  try { localStorage.setItem(KEY, l) } catch { /* private mode */ }
  for (const fn of listeners) fn()
}
/** Re-render components when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, getLang, () => 'fr')
}

/**
 * Translate a French source string. Unknown keys pass through unchanged. `{name}` placeholders are
 * filled from `vars`, in either language.
 */
export function t(fr: string, vars?: Record<string, string | number>): string {
  const s = lang === 'fr' ? fr : (EN[fr] ?? fr)
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

/** Every source string with an English translation (for the completeness test). */
export const TRANSLATED: ReadonlySet<string> = new Set(Object.keys(EN))
