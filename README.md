# FiBro — V1

Application web progressive (PWA) en français pour techniciens fibre optique.

## Lancer en local
Le service worker et l'installation PWA nécessitent un serveur HTTP local. Depuis ce dossier :
- `python -m http.server 8000`
- ouvrir `http://localhost:8000`

Le fichier `index.html` peut aussi être ouvert directement pour tester les fonctions principales, mais le mode hors connexion/PWA ne sera pas actif.

## Configuration du compte utilisateur (Supabase)
La rubrique « Mon espace » utilise Supabase pour l'authentification (e-mail / mot de passe).
1. Créer un projet sur [supabase.com](https://supabase.com).
2. Authentication → Providers : l'inscription par e-mail/mot de passe est activée par défaut.
3. Authentication → URL Configuration : renseigner l'URL du site déployé (ex. `https://tonpseudo.github.io/ton-depot/`) pour que les liens envoyés par e-mail (confirmation, réinitialisation) redirigent correctement.
4. Project Settings → API Keys : copier l'« URL » du projet et la **publishable key** (`sb_publishable_...`). Ne jamais utiliser la **secret key** (`sb_secret_...`) ici : elle a tous les droits sur la base de données et ne doit jamais apparaître dans du code public.
5. Ouvrir `config.js` et remplacer `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEY` par ces valeurs.
Tant que `config.js` garde ses valeurs par défaut, la page affiche un message « compte non disponible » mais le reste de l'application (diagnostic, outils, documentation, documents, sécurité) continue de fonctionner normalement, y compris hors ligne.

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
- Mon espace : création de compte, connexion, réinitialisation de mot de passe (Supabase).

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
- `config.js` : clés publiques Supabase (à compléter, voir ci-dessus).
- `manifest.json` : métadonnées PWA.
- `sw.js` : cache hors ligne.
- `assets/icon-192.png, assets/icon-512.png` : icône.