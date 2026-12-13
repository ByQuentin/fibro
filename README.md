# FiBro — V1

Application web progressive (PWA) en français pour techniciens fibre optique.

## Lancer en local
Le service worker et l'installation PWA nécessitent un serveur HTTP local. Depuis ce dossier :
- `python -m http.server 8000`
- ouvrir `http://localhost:8000`

Le fichier `index.html` peut aussi être ouvert directement pour tester les fonctions principales, mais le mode hors connexion/PWA ne sera pas actif.

## Déploiement GitHub Pages
1. Créer un dépôt GitHub.
2. Ajouter le contenu de ce dossier à la racine.
3. Dans Settings > Pages, choisir la branche et le dossier `/ (root)`.
4. Attendre la publication.

## Fonctions V1
- Navigation responsive et thèmes clair/sombre.
- 8 parcours de diagnostic guidé.
- Conversions dBm/mW, écart de puissance, atténuation et budget optique simplifié.
- Repères de longueurs d'onde et séquence de couleurs 12 fibres.
- 10 fiches documentaires.
- 4 modèles universels de documents avec impression / enregistrement PDF via le navigateur.
- 6 fiches de prévention et checklists.
- PWA et cache hors ligne des fichiers de l'application.

## Limites et précautions
- Aucun compte utilisateur, backend, synchronisation ou abonnement n'est activé dans cette V1.
- Les documents sont génériques et doivent être validés par l'entreprise utilisatrice avant usage officiel.
- Les seuils de puissance et budgets optiques ne sont pas codés comme valeurs universelles.
- Les contenus de sécurité sont des rappels généraux, pas des procédures d'autorisation de travail.
- La génération PDF utilise la fonction d'impression du navigateur : choisir « Enregistrer au format PDF ».
- Pour publier sous un sous-chemin GitHub Pages, vérifier le chemin du service worker selon le nom du dépôt.

## Structure
- `index.html` : structure et styles.
- `app.js` : navigation, modules et logique métier.
- `manifest.json` : métadonnées PWA.
- `sw.js` : cache hors ligne.
- `assets/icon-192.png, assets/icon-512.png` : icône.
