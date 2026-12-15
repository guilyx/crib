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
  'aperçu rapide': 'quick preview', 'qualité standard': 'standard quality', 'qualité fine (3× plus long)': 'fine quality (3× longer)',
  'Image photoréaliste de cette vue, calculée une seule fois. Laissez-la finir, puis enregistrez-la.': 'A photoreal image of this view, computed once. Let it finish, then save it.',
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
  'Placard intégré 5 portes': 'Fitted closet, 5 doors', 'Meuble à chaussures 3 abattants': 'Shoe cabinet, 3 tilt-out drawers', 'Meuble à chaussures 4 abattants': 'Shoe cabinet, 4 tilt-out drawers',
  'TV murale 55"': 'Wall-mounted 55" TV', 'Banc TV': 'TV bench', 'Console de jeux': 'Games console', 'Figurine': 'Figurine', 'Casque sur support mural': 'Headset on a wall hook', 'Clavier et souris': 'Keyboard and mouse',
  'Écran ultralarge 34" incurvé': '34" curved ultrawide monitor', 'Écran vertical 27"': '27" portrait monitor', 'Tour PC suspendue sous le bureau': 'PC tower hung under the desk', 'Rig IA (2 DGX, 3 AGX, 10 Jetson)': 'AI rig (2 DGX, 3 AGX, 10 Jetson)',
  'Clavier exposé au mur': 'Keyboard on the wall', 'Manette sur crochet': 'Controller on a hook', 'Console rétro': 'Retro console', 'Cartouches de jeux': 'Game cartridges', 'Barre de son': 'Soundbar', 'Micro sur bras': 'Mic on a boom arm',
  'Pupitre de raccourcis': 'Stream deck', 'Repose-pieds': 'Footrest',
  'TV murale 75"': 'Wall-mounted 75" TV', 'Meuble TV suspendu': 'Floating TV unit', 'Console portable sur dock': 'Handheld console on its dock', 'Range-jeux et manettes': 'Games and controllers rack',
  'Descendre sur ce qui est dessous (ou le sol)': 'Drop onto what is under it (or the floor)', 'Poser plus bas': 'Drop down', 'Monter sur le meuble qui est à cet endroit': 'Lift onto the piece standing here', 'Poser dessus': 'Put on top',
  'Canapé d’angle convertible': 'L-shaped sofa bed', 'Canapé d’angle convertible, ouvert': 'L-shaped sofa bed, opened', 'Meuble mural autour de la TV': 'Wall unit around the TV',
  'Ouvert en lit': 'Opened as a bed', 'Angle à gauche': 'Chaise on the left', 'Angle à droite': 'Chaise on the right',
  'Luminaires': 'Lighting', 'Lampadaire arc': 'Arc floor lamp', 'Lampe à poser': 'Table lamp', 'Lampe de bureau': 'Desk lamp', 'Lanterne en papier': 'Paper lantern',
  'Barre lumineuse d’angle': 'Corner light bar', 'Ruban LED 1 m': 'LED strip 1 m', 'Applique murale': 'Wall sconce', 'Néon mural': 'Neon sign', 'Suspension': 'Pendant light',
  'Lustre': 'Chandelier', 'Spot de plafond': 'Ceiling spotlight', 'Rail de spots': 'Spotlight track',
  'Écran 27"': '27" monitor', 'Ordinateur portable': 'Laptop', 'Tour PC': 'PC tower', 'Imprimante': 'Printer', 'Panneau perforé': 'Pegboard', 'Baie informatique': 'Server rack',
  'Enceinte': 'Speaker', 'Pouf poire': 'Bean bag', 'Cheminée': 'Fireplace', 'Piano droit': 'Upright piano', 'Guitare sur pied': 'Guitar on a stand', 'Aquarium': 'Aquarium',
  'Tableau': 'Wall art', 'Horloge murale': 'Wall clock', 'Rideau': 'Curtain', 'Étagère murale': 'Wall shelf', 'Vase': 'Vase', 'Pile de livres': 'Stack of books',
  'Arbre à chat': 'Cat tree', 'Tapis de course': 'Treadmill', 'Vélo d’appartement': 'Exercise bike', 'Vélo': 'Bicycle', 'Panier à linge': 'Laundry basket', 'Poubelle': 'Bin',
  'Micro-ondes': 'Microwave', 'Machine à café': 'Coffee machine', 'Chaise haute': 'High chair',
  'Ampoule': 'Bulb', 'chaud': 'warm', 'neutre': 'neutral', 'froid': 'cool', 'Puissance': 'Brightness', 'selon l’heure': 'follows the day', 'toujours allumée': 'always on', 'éteinte': 'off',
  'Plafonnier': 'Ceiling light',
  'Salon': 'Lounge', 'Salle à manger': 'Dining', 'Bureau': 'Office', 'Déco': 'Decor', 'Technique': 'Utility',
  'Baignoire': 'Bathtub', 'Bibliothèque': 'Bookcase', 'Desserte d’artiste': 'Artist taboret', 'Chevalet de peintre': 'Painter’s easel', 'Claustra bois': 'Wooden slat partition', 'Chaise de bureau': 'Desk chair', 'Chaudière': 'Boiler',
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
  'le niveau affiché, à l’échelle 1:50': 'the level on screen, at 1:50', 'plan + aménagement': 'plan + design',
  'Fiche projet (PDF)': 'Project sheet (PDF)', 'plans, vue 3D, meubles et budget, à imprimer': 'plans, 3D view, furniture and budget, to print',
  'Plan DAO (.dxf)': 'CAD plan (.dxf)', 'Maquette BIM (.ifc)': 'BIM model (.ifc)', 'Réalité augmentée (.usdz)': 'Augmented reality (.usdz)',
  'iPhone et iPad : la maison en taille réelle chez vous': 'iPhone and iPad: the house, life size, in your room',
  'Les exports 3D se font depuis Visite ou Design.': '3D exports work from Tour or Design.',
  '{n} meubles de ce fichier sont inconnus de cette version de Crib : mettez Crib à jour pour les voir': '{n} pieces in this file are unknown to this version of Crib: update Crib to see them',
  '{n} pièces · {area} m²': '{n} rooms · {area} m²', '{n} pièces de mobilier': '{n} pieces', 'Qté': 'Qty', 'L × P × H (cm)': 'W × D × H (cm)',
  'Prix': 'Price', 'Total estimé': 'Estimated total', '{n} niveaux · {area} m² habitables': '{n} levels · {area} m² of living space', '{area} m² habitables': '{area} m² of living space',
  'Plans à l’échelle 1:50 en SVG ; cotes en mètres. Prix indicatifs.': 'SVG plans at 1:50; dimensions in metres. Prices are estimates.',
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
  '{w} murs, {r} pièces, {o} ouvertures trouvés.': '{w} walls, {r} rooms, {o} openings found.',
  'Aucun mur trouvé : vérifiez l’échelle, ou le plan est peut-être trop pâle.': 'No walls found: check the scale, or the drawing may be too faint.',
  'lecture du plan…': 'reading the plan…',
  'Détecte murs, pièces et ouvertures sur le plan importé': 'Detects walls, rooms and openings on the imported plan',
  'calibrez d’abord le plan de référence': 'calibrate the reference plan first',
  'Lumières': 'Lights', 'auto': 'auto', 'allumées': 'on', 'éteintes': 'off',
  'entiers': 'up', 'en coupe': 'cutaway', 'abaissés': 'down', 'Tous les murs debout': 'All walls up',
  'Les murs devant vous s’abaissent, ceux du fond restent': 'Walls in front of you drop, the ones behind stay up', 'Tous les murs abaissés': 'All walls down',
  'Dérouler la journée': 'Play the day', 'Heure': 'Time', 'Mois': 'Month', 'Ensoleillement': 'Sunshine',
  'couvert': 'overcast', 'voilé': 'hazy', 'ciel dégagé': 'clear sky', 'Le haut du plan regarde vers': 'Top of the plan faces',
  'Latitude': 'Latitude', 'Soleil direct par pièce': 'Direct sun per room', 'Aucune fenêtre ne reçoit le soleil.': 'No window gets direct sun.',
  'Sans compter ce qui fait de l’ombre dehors (immeuble voisin, balcon).': 'Not counting shade from outside (the building opposite, a balcony).',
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
  // usability pass: menus, empty states, errors, shortcuts
  'Affichage': 'View', 'Réglages': 'Settings', 'Langue': 'Language', 'Qualité de la vue 3D': '3D view quality',
  '« Fluide » pour un portable ou un téléphone, « Qualité » pour une capture.': '“Smooth” for a laptop or phone, “Quality” for a screenshot.',
  'Vos projets restent sur cette machine.': 'Your projects stay on this machine.',
  'Enregistrer (Ctrl+S)': 'Save (Ctrl+S)', 'export…': 'exporting…', 'Fermer': 'Close', 'Annuler': 'Cancel',
  'Sélection': 'Selection', 'Plans': 'Plans', 'Projet': 'Project', 'Nom': 'Name', 'Rafraîchir': 'Refresh',
  'Rechercher…': 'Search…', 'Rien dans cette catégorie.': 'Nothing in this category.',
  'Aucun meuble ne correspond à « {q} ».': 'No furniture matches “{q}”.',
  'Aucune pièce sur ce niveau. Outil Pièce (P) dans le plan : glissez un rectangle.': 'No room on this level. Use the Room tool (P) in the plan: drag a rectangle.',
  'Aucune photo. Les plans importés et les photos rangées par pièce apparaissent ici.': 'No photos. Imported plans and photos sorted by room show up here.',
  'Aucune reconstruction. Une vidéo d’une pièce devient un nuage 3D (splat) que vous posez dans la maquette.': 'No reconstruction yet. A video of a room becomes a 3D splat you can place in the model.',
  'Toutes les pièces': 'All rooms', '{level} — {n} pièces · {area} m²': '{level} — {n} rooms · {area} m²',
  'Altitude {z} m — les niveaux s’empilent automatiquement.': 'Elevation {z} m — levels stack automatically.',
  'Cliquez sur un sol pour poser « {name} » (Maj = plusieurs).': 'Click a floor to place “{name}” (Shift = several).',
  'Placer « {name} » : cliquez sur un sol (Échap pour annuler)': 'Place “{name}”: click a floor (Esc to cancel)',
  'Poser sur {level}': 'Put on {level}', 'Pose le sol estimé du splat sur le sol du niveau courant': 'Sets the splat’s estimated floor on the current level’s floor',
  'Cliquez le premier point d’une longueur connue sur le plan.': 'Click the first point of a known length on the plan.',
  'Cliquez le second point.': 'Click the second point.',
  'cliquez les angles': 'click the corners', 'Entrée ou 1er point pour fermer': 'Enter or the first point to close',

  'Plan non enregistré : {msg}': 'Plan not saved: {msg}', 'Aménagement non enregistré : {msg}': 'Furniture not saved: {msg}',
  'Supprimer « {name} » et tout son contenu ?': 'Delete “{name}” and everything in it?',
  '{name} (copie)': '{name} (copy)', 'niveau': 'level', '{n}k gaussiennes': '{n}k gaussians',
  'Ouvrir Capture': 'Open Capture',
  'Outils': 'Tools',
  'Annuler l’action': 'Undo',
  'Impossible d’ouvrir les projets : {msg}': 'Can’t open projects: {msg}', 'Maison exemple': 'Sample house',
  'ce fichier n’est pas un projet Crib': 'this file is not a Crib project', 'Projet importé': 'Imported project',
  'Une petite maison meublée, prête à visiter.': 'A small furnished house, ready to walk through.',
  'Plans, meubles et rendus photoréalistes, dans votre navigateur. Sans compte, sans cloud.': 'Plans, furniture and photoreal renders, in your browser. No account, no cloud.',
  'dans ce navigateur': 'in this browser',
  'Les projets restent dans ce navigateur. Exportez-les en .json pour les sauvegarder ou les ouvrir ailleurs.': 'Projects stay in this browser. Export them as .json to back them up or open them elsewhere.',
  'La capture photo (Gaussian splats) tourne dans le serveur Crib, sur votre machine : lancez « pnpm api » puis rouvrez cette page.': 'Photo capture (Gaussian splats) runs in the Crib server on your machine: start it with “pnpm api”, then reload this page.',
  'Partager': 'Share', 'Lien copié': 'Link copied', 'Partagé': 'Shared',
  'Copier un lien vers une copie du projet': 'Copy a link to a copy of this project',
  'Le projet voyage dans le lien lui-même : rien n’est envoyé à un serveur. Qui l’ouvre en reçoit sa propre copie.': 'The project travels inside the link itself: nothing is sent to a server. Whoever opens it gets their own copy.',
  'Lien de partage illisible : {msg}': 'Can’t read this share link: {msg}',
  '{n} autre(s) personne(s) sur ce projet : vos modifications apparaissent chez elles en direct': '{n} other people on this project: your edits show up on their screens live',
  'Prix unitaire (€)': 'Unit price (€)', 'Total (€)': 'Total (€)', 'Lien': 'Link', 'Total': 'Total', 'Hors pièce': 'Not in a room',
  'Chambre 1': 'Bedroom 1', 'Chambre 2': 'Bedroom 2',
  'Rez-de-chaussée': 'Ground floor', 'Pièce {n}': 'Room {n}', 'Niveau {n}': 'Level {n}',
  // features: phone link, styles, catalog, furniture list
  'Ouvrir sur un téléphone': 'Open on a phone', 'Serveur injoignable.': 'Can’t reach the server.',
  'Le serveur n’écoute que sur cette machine. Relancez-le avec CRIB_HOST=0.0.0.0 pour l’ouvrir depuis un téléphone.':
    'The server only listens on this machine. Restart it with CRIB_HOST=0.0.0.0 to open it from a phone.',
  'Scannez avec l’appareil photo d’un téléphone connecté au même Wi-Fi : la visite de ce projet s’ouvre.':
    'Scan with the camera of a phone on the same Wi-Fi: it opens the walk-through of this project.',
  'Copier le lien': 'Copy link',
  'Nordique': 'Nordic', 'Chaleureux': 'Warm', 'Sauge': 'Sage', 'Bord de mer': 'Coastal', 'Loft': 'Loft', 'Minéral': 'Mineral',
  'Un style pour tout le niveau (salles d’eau carrelées) :': 'One style for the whole level (wet rooms get tiles):',
  'Liste des meubles (.csv)': 'Furniture list (.csv)', 'pièce par pièce, avec quantités et dimensions': 'room by room, with quantities and sizes',
  'Meuble': 'Piece', 'Quantité': 'Quantity', 'Largeur (m)': 'Width (m)', 'Profondeur (m)': 'Depth (m)', 'Hauteur (m)': 'Height (m)',
  // shortcuts sheet
  'Raccourcis clavier': 'Keyboard shortcuts', 'Cette aide': 'This help', 'Modes': 'Modes', 'Dessiner': 'Draw',
  'Mur : cliquez deux points': 'Wall: click two points', 'Pièce : glissez un rectangle': 'Room: drag a rectangle',
  'Ouverture : cliquez sur un mur': 'Opening: click a wall', 'Mesurer': 'Measure', 'Copier / coller': 'Copy / paste',
  'Rétablir': 'Redo', 'Marcher': 'Walk', 'Courir': 'Run', 'Vol libre (E/Q monter, descendre)': 'Free flight (E/Q up, down)',
  'Libérer la souris': 'Release the mouse', 'Maj': 'Shift', 'Suppr': 'Del', 'Échap': 'Esc', 'h': 'h',
  'Cliquez dans la vue pour marcher': 'Click the view to walk',
  'W A S D ou flèches · Maj courir · F vol libre · Échap pour reprendre la souris · ? toutes les touches':
    'W A S D or arrows · Shift run · F free flight · Esc to get the mouse back · ? all keys',
  // capture
  'une vidéo par pièce, lente et régulière, en tournant sur soi-même puis en longeant les murs, appareil tenu à hauteur d’œil, lumière constante, sans zoom. 30 à 60 s par pièce suffisent (méthode COLMAP). Avec seulement quelques photos par pièce, choisissez DUSt3R.':
    'one slow, steady video per room: turn on the spot, then walk along the walls, camera at eye level, constant light, no zoom. 30 to 60 s per room is enough (COLMAP method). With only a few photos per room, pick DUSt3R.',
  'GPU : {gpu}': 'GPU: {gpu}', 'Pas de GPU CUDA détecté': 'No CUDA GPU found', 'gsplat prêt': 'gsplat ready',
  'entraînement avec Brush (sans CUDA)': 'training with Brush (no CUDA needed)',
  'installez gsplat (uv sync --extra gpu) ou, sans CUDA, Brush': 'install gsplat (uv sync --extra gpu) or, without CUDA, Brush',
  'nom du lot (ex. salon)': 'batch name (e.g. living room)', 'nom de la scène (ex. salon)': 'scene name (e.g. living room)',
  'Fichiers': 'Files', '{n} fichiers': '{n} files', '— aucune —': '— none —',
  'images/s (vidéo)': 'frames/s (video)', 'taille max (px)': 'max size (px)', 'itérations': 'iterations',
  'Lancer la reconstruction · {n} lot(s)': 'Start reconstruction · {n} batch(es)', 'journal': 'log',
  'en cours': 'running', 'terminé': 'done', 'échec': 'failed', 'annulé': 'cancelled',
  // floors
  'Parquet chêne': 'Oak parquet', 'Stratifié clair': 'Light laminate', 'Carrelage gris': 'Grey tiles',
  'Carrelage noir': 'Black tiles', 'Carrelage rétro': 'Patterned tiles', 'Béton': 'Concrete', 'Moquette': 'Carpet', 'Pierre': 'Stone',
  // catalog
  'Canapé 2 places': '2-seat sofa', 'Canapé 3 places': '3-seat sofa', 'Fauteuil': 'Armchair', 'Chaise': 'Chair',
  'Table basse': 'Coffee table', 'Bout de canapé': 'Side table', 'Table ronde': 'Round table', 'Table 6 pers.': 'Table for 6',
  'Table de chevet': 'Bedside table', 'Commode': 'Chest of drawers', 'Buffet': 'Sideboard', 'Vaisselier': 'Dresser',
  'Armoire 2 portes': '2-door wardrobe', 'Armoire 3 portes': '3-door wardrobe',
  'Lit simple 90': 'Single bed 90', 'Lit double 140': 'Double bed 140', 'Lit queen 160': 'Queen bed 160', 'Lit king 180': 'King bed 180',
  'Meuble bas 60': 'Low cabinet 60', 'Meuble bas 120': 'Low cabinet 120',
  // precise editing
  'Ne laisse que {cm} cm pour passer (60 au minimum, 75 pour être à l’aise)': 'Leaves only {cm} cm to walk through (60 at the least, 75 to be comfortable)',
  'Ne peut pas s’ouvrir en grand : un mur à moins de 50 cm devant': 'Cannot open fully: a wall less than 50 cm in front',
  'Ne peut pas s’ouvrir en grand : « {name} » est à moins de 50 cm devant': 'Cannot open fully: “{name}” is less than 50 cm in front',
  'Écran trop près du canapé : {cm} cm': 'Screen too close to the sofa: {cm} cm', 'Écran trop loin du canapé : {cm} cm': 'Screen too far from the sofa: {cm} cm',
  'Modèle précédent': 'Previous model', 'Modèle suivant': 'Next model', 'Remplacer': 'Swap',
  'Verrouillé : un clic dans la vue le traverse': 'Locked: a click in the view goes through it', 'Verrouillé': 'Locked', 'Verrouiller': 'Lock',
  'Masqué : gardé dans le projet et le budget, pas dessiné': 'Hidden: kept in the project and the budget, not drawn', 'Masqué': 'Hidden',
  'Verrouillés et masqués': 'Locked and hidden', 'Par boutique': 'By shop', 'Sans lien d’achat': 'No shop link', 'Boutique': 'Shop',
  'Empiète sur « {name} »': 'Overlaps “{name}”', 'Traverse un mur': 'Goes through a wall', 'Gêne le passage d’une porte': 'Blocks a doorway',
  'Profondeur': 'Depth', 'Taille d’origine': 'Original size',
  'Aligner à gauche': 'Align left', 'Centrer horizontalement': 'Centre horizontally', 'Aligner à droite': 'Align right',
  'Aligner en haut': 'Align top', 'Centrer verticalement': 'Centre vertically', 'Aligner en bas': 'Align bottom',
  '{n} meubles sélectionnés': '{n} pieces selected', '{n} mal placé(s) : sélectionnez-les un par un pour voir pourquoi': '{n} badly placed: select them one at a time to see why',
  'Aligner': 'Align', 'Espacer en largeur': 'Space out across', 'Espacer en hauteur': 'Space out down',
  '90° à gauche': '90° left', '90° à droite': '90° right',
  'Flèches : décaler · [ et ] : tourner · Maj+clic : ajouter ou retirer': 'Arrows: nudge · [ and ]: turn · Shift+click: add or remove',
  'Escalier droit': 'Straight stair', 'Marches': 'Steps', 'Hauteur de marche': 'Riser height', 'Giron': 'Going',
  'Confortable : 2 hauteurs + 1 giron = {v} cm': 'Comfortable: 2 risers + 1 going = {v} cm',
  'Peu confortable : 2 hauteurs + 1 giron = {v} cm, visez 60 à 65 (allongez ou raccourcissez la volée)': 'Uncomfortable: 2 risers + 1 going = {v} cm, aim for 60 to 65 (make the flight longer or shorter)',
  'Supprimer l’escalier': 'Delete the stair', '{n} marches de {rise} cm': '{n} steps of {rise} cm',
  'Escalier : glissez la volée': 'Stair: drag the flight', 'clic': 'click', 'Sélection multiple': 'Select several', 'Tout sélectionner': 'Select all',
  'Décaler de 5 cm (Maj 50 cm, Alt 1 cm)': 'Nudge 5 cm (Shift 50 cm, Alt 1 cm)', 'Tourner de 15° (Maj 90°)': 'Turn 15° (Shift 90°)',
  'Escalier (E) — glissez du bas vers le haut de la volée': 'Stair (E): drag from the bottom to the top of the flight',
  // smart plans
  'Importer un projet ou un scan (.json)': 'Import a project or a scan (.json)',
  'Un projet Crib exporté, ou une pièce scannée avec un iPhone (export RoomPlan)': 'An exported Crib project, or a room scanned with an iPhone (RoomPlan export)',
  'ce scan ne contient aucun mur': 'this scan holds no walls', 'Scan importé': 'Imported scan',
  'Meubler cette pièce': 'Furnish this room', 'Meubler les pièces vides': 'Furnish the empty rooms',
  '{n} meubles posés.': '{n} pieces placed.', 'Pas la place pour : {list}.': 'No room for: {list}.',
  'Rien n’a trouvé sa place ici.': 'Nothing found a place here.', 'Toutes les pièces ont déjà des meubles.': 'Every room already has furniture.',
  // furniture
  'Mes modèles': 'My models', 'Importer un meuble 3D (.glb)': 'Import a 3D piece (.glb)', 'lecture du modèle…': 'reading the model…',
  'Le modèle d’un magasin, de Sketchfab, de Polycam ou de Blender ; sa taille est relevée à l’import.': 'A model from a shop, Sketchfab, Polycam or Blender; its size is measured on import.',
  'Retirer ce modèle et ses meubles': 'Remove this model and its pieces', 'Budget': 'Budget',
  'Prix catalogue indicatifs : mettez le vôtre et le lien d’achat dans l’inspecteur du meuble.': 'Catalogue prices are estimates: put in your own, and where to buy it, in the piece’s inspector.',
  'Prix (€)': 'Price (€)', 'Lien d’achat': 'Where to buy', 'Ouvrir': 'Open',
  'Lit bébé': 'Baby cot', 'Lit superposé': 'Bunk bed', 'Canapé d’angle': 'Corner sofa', 'Pouf': 'Pouf', 'Console': 'Console table',
  'Meuble à chaussures': 'Shoe cabinet', 'Banc d’entrée': 'Hall bench', 'Porte-manteau': 'Coat stand', 'Tabouret de bar': 'Bar stool',
  'Lave-vaisselle': 'Dishwasher', 'Colonne four': 'Oven tower', 'Sèche-linge': 'Tumble dryer',
  // ---- local AI (the rest of its strings load with it: i18n.ai.ts)
  'Assistant : dites ce que vous voulez (/ ou Ctrl+K)': 'Assistant: say what you want (/ or Ctrl+K)',
  'Restyler la vue avec l’IA, murs et fenêtres en place': 'Restyle the view with AI, walls and windows kept in place',
  'lecture des noms…': 'reading names…',
  'lecture des noms… {d}/{n}': 'reading names… {d}/{n}',
  '{n} nom(s) lu(s) sur {total} pièces.': '{n} name(s) read in {total} rooms.',
  'Une IA locale (Ollama, modèle vision) lit le nom écrit dans chaque pièce': 'A local AI (Ollama, vision model) reads the name written in each room',
  'Lire les noms des pièces (IA locale)': 'Read room names (local AI)',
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

/**
 * Marks a source string kept in a constant and translated later with t(variable). It returns the
 * string unchanged; it exists so the completeness test can find the key.
 */
export const tk = (fr: string) => fr

/** Features loaded later bring their own English (e.g. i18n.ai.ts), so the first load carries only
 *  the strings it shows. */
export const addEnglish = (dict: Record<string, string>) => { Object.assign(EN, dict) }
/** Whether a source string has an English translation (for the completeness test). */
export const isTranslated = (fr: string) => fr in EN
/** The English of a French UI string, whatever the language shown (the assistant reads both). */
export const english = (fr: string): string | undefined => EN[fr]
