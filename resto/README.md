# Lili · Restaurant & fleurs

Caisse React + Vite destinée au restaurant et à la fleuristerie d’un même tenant. Ce projet reprend la structure de `front-end/` : `pages`, `features`, `components`, `layouts`, `hooks`, `stores`, `services` et `utils`. Les dépendances restent React 19, React Router, Zustand, Tailwind CSS 3, Lucide et les services existants.

## Démarrage local

Depuis `resto/` :

```powershell
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run dev
```

L’application démarre sur `http://localhost:5174`. Configurez `VITE_API_URL` et `VITE_SOCKET_URL` avec l’adresse du serveur POSapp. En local, le serveur utilise habituellement `http://localhost:5000`.

Connexion avec les comptes existants. Le compte doit avoir une boutique, une zone de stock et les droits de vente/caisse. Les identifiants locaux de cette application utilisent le préfixe `resto.` pour rester distincts des autres interfaces.

## Séparer les activités

Les produits de stock (composants) et les articles de vente partagent la même base et les mêmes catégories du tenant. Exemple : le produit banane plantain et l’article composé banane plantain frite appartiennent à **Restaurant** ; le produit marteau et son article de vente à **Quincaillerie** ; les roses et le bouquet composé à **Fleuristerie**.

1. Dans **adminpanel → Configurations → Articles → Catégorie**, créer les activités souhaitées.
2. Dans les formulaires **Produits** et **Articles**, affecter la catégorie correspondante. La fiche technique de l’article référence les produits composants ; leur catégorie de stock est renseignée séparément dans leur fiche produit.
3. La répartition des caisses est automatique : `resto` affiche uniquement la catégorie **Restaurant**, tandis que `front-end` affiche toutes les autres catégories, ainsi que les articles sans catégorie.

Aucune variable `VITE_SALES_CATEGORY_ID` ou `VITE_SALES_CATEGORY_NAME` n’est nécessaire. Les anciennes valeurs sont ignorées. Les noms sont comparés sans distinction de majuscules/minuscules.

Le catalogue, le panier et les ventes appliquent cette répartition. Le serveur conserve le filtrage par tenant et les catégories autorisées pour chaque utilisateur. Redéployer le serveur et les deux caisses après cette modification.

## Inventaires par activité

L’admin affiche initialement toutes les catégories. Utiliser **Activité / catégorie** dans l’inventaire pour limiter la liste aux produits de stock de Restaurant, Fleuristerie, Quincaillerie ou toute catégorie créée. Le filtre est transmis à l’API avant pagination et conservé pour les exports **Excel** et **PDF**. Dans une session de comptage, seuls les produits de la catégorie sélectionnée sont affichés/exportés ; les totaux globaux de la session restent ceux de l’inventaire complet.

## Vente et service

- Ouverture de la caisse avec le fonds initial via l’API existante.
- Ajout, retrait et quantité des articles, bornés par leur disponibilité.
- Plusieurs tickets, nommables par table ou client, avec modes Sur place / À emporter / Livraison.
- Les tickets non envoyés sont des brouillons locaux. Après envoi en cuisine, les commandes et leur état de service sont enregistrés sur le serveur et partagés par boutique.
- Paiement par espèces, carte ou Mobile Money via le composant de paiement existant, avec client, devises et points fidélité. Carte et Mobile Money enregistrent le moyen de paiement ; ils ne déclenchent pas un terminal bancaire ou une transaction opérateur.
- La vente est enregistrée par `POST /api/orders`. Le nom du ticket et le mode de service sont ajoutés à la référence du paiement.
- Le serveur conserve la validation des droits, des stocks, des montants et de la session de caisse.
- Impression dédiée : bons cuisine sur la destination Cuisine ; additions et factures sur la destination Caisse. Les erreurs restent en attente et n’annulent pas un paiement enregistré.
- Les photos affichées sont celles des articles. Une image manquante utilise un emplacement neutre, jamais une photo inventée d’un autre produit.

Les autres écrans du front d’origine (clients, ventes, commandes, paramètres, etc.) sont conservés avec la nouvelle navigation.

## Vérification

```powershell
node --test src/utils/restaurant.test.js src/stores/restaurantStore.test.js
npm.cmd run build
```

## Render

Créer un **Static Site** depuis le même dépôt :

| Paramètre | Valeur |
|---|---|
| Root Directory | `resto` |
| Build Command | `npm ci && npm run build` |
| Publish Directory | `dist` |

Configurer `VITE_API_URL` et `VITE_SOCKET_URL` avec l’URL publique du serveur. Ajouter `VITE_GOOGLE_CLIENT_ID` si la connexion Google est utilisée. Les variables Vite sont publiques : ne jamais y mettre les secrets JWT, Brevo ou la connexion PostgreSQL.

Ajouter la réécriture `/*` vers `/index.html` (Rewrite). Voir la configuration multi-origines ci-dessous pour les notifications des deux interfaces.

### Notifications des deux interfaces

Le serveur accepte maintenant `CLIENT_ORIGINS` : une liste d’origines Socket.IO séparées par des virgules. Exemple local : `http://localhost:5173,http://localhost:5174`. Exemple Render : `https://fleurs.onrender.com,https://resto.onrender.com`. `CLIENT_ORIGIN` reste compatible lorsque `CLIENT_ORIGINS` est absente. Ajoutez également ces origines dans Google Cloud si la connexion Google est utilisée. Redéployez le serveur pour bénéficier de cette configuration multi-origines.



### Validation et aperçu

`npm.cmd test` vérifie le filtrage par catégorie et famille, les limites de stock, l’immuabilité des tickets et la séparation des brouillons par tenant/utilisateur. Le parcours a également été contrôlé dans Edge sur ordinateur et mobile avec une API simulée : séparation des activités, restauration des tickets, refus d’un paiement et enregistrement d’une vente unique. Aucune vente réelle n’est créée par ces contrôles.

Les captures dans `previews/` montrent des données de test uniquement. Ces articles et photos ne sont pas injectés dans l’application.

L’ajout serveur autorise la lecture des catégories avec le droit `sales.create` pour que les vendeurs puissent utiliser le catalogue. La création et la modification de catégories conservent leurs droits d’administration.

Le déploiement de la mise à jour serveur est nécessaire pour autoriser un vendeur sans droit d’administration à lire les catégories de vente.

## Commandes restaurant et étapes « à suivre »

La commande de cuisine est distincte du paiement :

1. Ajouter les articles du premier service, puis cliquer sur **À suivre** avant d’ajouter les articles du service suivant. Répéter pour créer autant de suites que nécessaire. Les articles apparaissent sous des séparateurs dans le ticket ; il n’y a plus de cartes Entrée / Consistant / Dessert ni de sélecteur d’étape par ligne.
2. **Envoyer en cuisine** enregistre la commande. Le premier groupe est lancé ; les suivants restent **À suivre**. Le bon cuisine conserve les séparateurs et les instructions de chaque article, sans prix.
3. **Lancer la suite** est disponible directement sur le séparateur d’un groupe enregistré en attente. **Servi** confirme le service du groupe lancé. Ces actions conservent la permission `restaurant.courses`.
4. Avant lancement de l’addition, ajoutez ou corrigez les lignes, puis **Enregistrer l’addition**. La cuisine reçoit un bon de modification. Une ligne servie reste corrigeable selon les permissions accordées.
5. **Annuler la commande** est autorisé avec ou sans addition émise/imprimée tant que la commande ne contient aucun règlement. Le motif est obligatoire, y compris pour une nouvelle commande. **Caisse et vente → Commandes restaurant annulées** conserve les articles, la date, le responsable et le motif. Permissions : `restaurant.cancel` pour annuler et `sales.read` pour consulter cet historique. **Annuler l’addition** reste disponible pour réouvrir une addition avant correction sans annuler la commande.
6. **Addition** fige la commande et imprime une addition non réglée à la caisse. **Encaisser la commande** ouvre directement le paiement simple, sans exiger une addition préalable. La confirmation enregistre la vente et produit la facture réglée uniquement à la caisse. Le serveur verrouille la commande pendant le paiement et refuse une seconde vente ou une modification concurrente.

Les tickets non envoyés restent locaux. Après envoi, les commandes sont partagées entre les postes de la même boutique et actualisées périodiquement. Les modifications concurrentes sont détectées ; rechargez la version serveur avant de reprendre. Les ventes et règlements suivent le parcours restaurant décrit ci-dessous. Le stock est débité à la préparation, ou au premier règlement si celui-ci intervient avant la préparation.

### Configuration des deux imprimantes

Ouvrez **Imprimantes** dans l’en-tête de la caisse. Renseignez les noms exacts des files Windows et les URL des passerelles locales. Exemple avec deux imprimantes installées sur le PC caisse :

```dotenv
VITE_LOCAL_PRINTER_URL=http://127.0.0.1:3211
VITE_KITCHEN_PRINTER_URL=http://127.0.0.1:3211
VITE_KITCHEN_PRINTER_NAME=Cuisine
VITE_CASH_PRINTER_URL=http://127.0.0.1:3211
VITE_CASH_PRINTER_NAME=Caisse
```

Les valeurs dans l’écran Imprimantes sont enregistrées sur le poste et prennent priorité sur les valeurs initiales de `.env`. Utilisez les vrais noms Windows, pas les exemples si vos imprimantes portent d’autres noms. Deux services distincts sont également possibles ; chacun doit être accessible depuis le navigateur caisse. Les destinations identiques sont refusées et aucun document restaurant n’utilise l’imprimante Windows par défaut.

Les bons cuisine n’incluent jamais de prix. Les additions/factures vont exclusivement vers la destination **Caisse**, sans ouverture automatique d’une boîte de dialogue d’impression navigateur.

Si une impression échoue, la commande ou le paiement reste enregistré et le ticket demeure dans la file serveur. Utilisez **Impressions** pour reprendre les envois. Les anciennes instructions non imprimées sont remplacées par un bon à jour lors des modifications/annulations, afin de ne pas lancer une préparation périmée. La passerelle conserve un journal local pour éviter les doubles envois après une réponse HTTP perdue. Si le résultat d’un envoi Windows est incertain, elle demande une vérification de l’imprimante avant une réimpression manuelle. L’acceptation par Windows ne prouve pas la sortie physique du papier.

### Mise à jour requise

- Déployer le serveur avec la migration `20261125150000_restaurant_service`. Sur Render, `npm start` applique déjà `prisma migrate deploy`.
- En local, depuis `server/`, appliquer les migrations avec `npx.cmd prisma migrate deploy` sur la base souhaitée, puis redémarrer le serveur.
- Redémarrer la nouvelle version de `local-printer-service`. Si vous utilisez l’exécutable, le reconstruire et réinstaller la nouvelle version.
- Redéployer `resto` après configuration de ses variables Vite.

La migration crée les commandes restaurant, leur historique et leur file d’impression. Aucune migration n’est appliquée automatiquement à une base réelle pendant les tests de développement.

### Tests du service

```powershell
node --test server/restaurant-service.test.cjs server/restaurant-cashier.test.cjs local-printer-service/print-job-ledger.test.cjs
npm.cmd --prefix resto test
```

Ces tests n’utilisent ni la base réelle ni les imprimantes physiques.

## Fonctions caisse et permissions restaurant

Une nouvelle migration **20261125180000_restaurant_cashier_operations** complète la migration de service déjà appliquée. Depuis `server/`, exécuter `npx.cmd prisma migrate deploy` sur la base choisie, puis redéployer le serveur, `adminpanel` et `resto`. La migration de service précédente n’a pas été modifiée.

Dans l’admin, **Exploitation → Tables restaurant** permet de créer les numéros de table par boutique, avec libellé, capacité indicative et activation. La caisse sélectionne uniquement ces tables ; elle ne crée pas de numéro libre. Une table avec une addition impayée ne peut pas être désactivée ou renumérotée. Les commandes **À emporter** n’ont ni table ni couverts. Les anciennes commandes peuvent être rattachées à une table prédéfinie avant leur prochain enregistrement.

Les profils de permissions affichent le module **Restaurant - caisse et service**. Affecter explicitement les droits aux profils des caissiers ; les anciennes permissions `sales.create` et la propriété d’une commande ne donnent pas ces nouvelles autorisations.

| Action | Permissions |
|---|---|
| Consulter la caisse et les commandes | `restaurant.read` |
| Prendre une commande | `restaurant.create` |
| Corriger une commande ouverte | `restaurant.update` |
| Retirer ou diminuer une ligne enregistrée | `restaurant.update` + `restaurant.remove_item` |
| Annuler une commande non réglée, avant ou après addition | `restaurant.cancel` |
| Lancer et figer une addition | `restaurant.bill` |
| Annuler l’addition impayée avec motif | `restaurant.void_bill` |
| Choisir une table prédéfinie | `restaurant.tables` |
| Créer/configurer les tables dans l’admin | `restaurant.manage_tables` |
| Vente sans table | `restaurant.takeaway` |
| Renseigner les couverts | `restaurant.covers` |
| Réduction avec motif (montant en devise principale) | `restaurant.discount` |
| Article offert avec motif | `restaurant.gift` |
| Transférer des articles | `restaurant.transfer` |
| Partager une note | `restaurant.split` |
| Lancer une suite / marquer servi | `restaurant.courses` |
| Encaisser une commande ou une addition | `restaurant.pay` |
| Imprimer/reprendre bons et factures | `restaurant.print` |
| Ticket détaillé de clôture | `restaurant.closure_print` |

Conserver aussi les droits de caisse existants `cash_sessions.open` et `cash_sessions.close` selon le poste. La modification de couverts, de réduction ou d’articles offerts sur une commande enregistrée nécessite également `restaurant.update`. Les rôles administrateurs conservent les règles de priorité du RBAC existant.

**Transférer des articles** et **Partager la note** s’utilisent sur une commande enregistrée, sans modifications locales en attente, dont l’addition est ouverte. Choisir les quantités par destination : ticket impayé existant, nouveau ticket sur la même table, ou autre table prédéfinie. Ajouter plusieurs destinations pour partager en plusieurs tickets. Les quantités non réparties restent sur le ticket source. Le serveur traite toute la répartition dans une transaction, vérifie les versions de chaque ticket et conserve étapes, instructions et articles offerts. La réduction du ticket source est distribuée au prorata avec conservation du total au centime. Si tout est déplacé, le ticket source est fermé comme transféré et les couverts passent sur la première destination sur place ; sinon ils restent sur le ticket source. Ils restent ensuite ajustables avec le droit dédié. La cuisine reçoit les instructions de transfert sans relancer la préparation ; les bons précédents encore en attente restent dans leur ordre d’émission.

**Clôturer la caisse** enregistre le comptage et propose le ticket détaillé à la destination **Caisse** : articles vendus, quantités, prix, annulations de ventes, encaissements cash/non cash, fonds initial, mouvements, espèces théoriques/comptées, écart, couverts, réductions et articles offerts. Un échec d’impression conserve la clôture et propose **Imprimer la clôture en attente**, y compris après rechargement sur le même poste. Un duplicata demande confirmation. Les commandes restaurant annulées avant paiement restent dans l’historique des commandes ; elles ne constituent pas des ventes de la clôture.

Validation : tests Node de règles et tickets, migrations et transactions sur PostgreSQL isolé (PGlite), parcours Edge avec API et imprimantes simulées. Aucune migration réelle ni impression physique n’est exécutée par ces vérifications.

## Restaurant : salle, cuisine, règlements et clôture

La migration `20261126190000_restaurant_platform` complète les deux migrations restaurant précédentes. Elle ajoute les options et contrôles, les affectations d’activité, les validations responsables, le journal des règlements, les pertes et les rapports de clôture figés. Elle marque les anciennes ventes restaurant déjà payées comme consommées pour éviter un second débit de stock en cuisine.

Après déploiement du code, depuis `server/` :

```powershell
npm.cmd ci
npx.cmd prisma migrate deploy
npm.cmd run test:restaurant
```

Les tests restaurant utilisent une base PostgreSQL embarquée et des adaptateurs isolés ; ils ne se connectent pas à la base déclarée dans `.env`. Redéployer ensuite `adminpanel` et `resto`. Les anciennes interfaces restaurant doivent être mises à jour avec le serveur : leurs règlements passent désormais par `/api/restaurant/orders/:id/settlements`, et non par la création de vente générique.

### Configuration dans l’admin

- **Service restaurant** : choisir l’activité restaurant, définir le montant de remise nécessitant un responsable, activer les validations des offerts et des retraits de plats préparés.
- **Options des articles** : choisir l’article puis ajouter ses cuissons, accompagnements ou suppléments. Les groupes peuvent être obligatoires et n’autoriser qu’un choix. Les prix sont exprimés dans la devise de l’article. Les options modifient le prix et les instructions ; la consommation de stock suit la fiche technique de l’article.
- **Affectations** : choisir les catégories autorisées par utilisateur. Une liste vide conserve l’accès selon les autres droits ; une liste renseignée est contrôlée sur le serveur. La catégorie restaurant de la boutique complète ces affectations sur les routes restaurant. Les autres caisses continuent de sélectionner leur propre catégorie de déploiement.
- **Responsables** : attribuer la permission de validation, puis configurer un code de 6 à 12 chiffres. Le code est haché côté serveur et n’est jamais renvoyé à la caisse. Cinq tentatives échouées entraînent une attente de cinq minutes.
- **Tables restaurant** : renseigner salle, numéro, capacité et position sur le plan. La position 0/0 laisse le placement automatique. Sur mobile, le plan utilise une grille adaptée.

Le compte administrateur doit être rattaché à la boutique à configurer. Les nouvelles permissions du module Restaurant sont :

| Permission | Usage |
|---|---|
| `restaurant.configure` | Options, seuils, affectations et configuration restaurant |
| `restaurant.approve` | Autoriser les opérations sensibles ; nécessaire aussi pour gérer les codes responsables |
| `restaurant.kitchen` | Consulter la cuisine et faire avancer les préparations |
| `restaurant.reports` | Consulter les rapports de service |
| `restaurant.handover` | Clôturer avec passation explicite des additions ouvertes |

Les droits de prise de commande, modification, annulation, remise, offert, règlement, impression et clôture restent nécessaires selon les actions. Un responsable déjà autorisé peut effectuer directement ses opérations ; un caissier soumis au contrôle doit sélectionner un responsable et lui faire saisir son code. L’autorisation est limitée à l’action, la commande, la version et les valeurs demandées, pendant deux minutes et pour un usage unique.

### Parcours de service

1. **Tables & tickets** ouvre le plan de salle. Les tables indiquent disponibilité, couverts, serveur, temps écoulé, plats prêts et addition demandée. Cliquer une table ouvre son ticket ou prépare une nouvelle commande sur ce numéro.
2. Les favoris accélèrent la recherche. Les options apparaissent avant l’ajout au ticket ; leur prix est recalculé et validé sur le serveur. Le bouton **À suivre** sépare les services.
3. **Cuisine** affiche les groupes reçus et les suites en attente. Les états sont **Reçu → En préparation → Prêt → Servi**. Les suites sont lancées depuis la salle. Un changement de version impose l’actualisation, pour éviter les actions simultanées contradictoires.
4. Les ingrédients sont débités une seule fois lors du début de préparation, ou au premier règlement si le client paie avant la préparation. Les recettes utilisent les unités entières de stock existantes, par exemple les grammes. Le retrait d’une quantité déjà préparée exige un motif de perte : le stock n’est pas artificiellement restitué. Le transfert d’articles conserve leur consommation déjà enregistrée.
5. **Règlement** propose montant libre, part par personne, articles sélectionnés et plusieurs moyens de paiement. Les espèces reçues et la monnaie rendue sont distinguées du montant encaissé. La devise est celle de la caisse. Une addition reste impayée jusqu’au solde nul ; dès le premier règlement, elle est figée. Le paiement par article n’est plus proposé après un versement libre, car ce versement n’identifie pas les articles déjà réglés.
6. Après une réponse réseau incertaine, **Vérifier sur le serveur** recherche le règlement enregistré. La reprise conserve le même identifiant ; elle ne crée pas un second encaissement. Les bons de règlement partiel indiquent le reçu cumulé et le reste à payer. Les cartes et Mobile Money enregistrent ici le moyen choisi, sans déclencher un terminal bancaire ou un opérateur externe.
7. **Rapport de service** est provisoire pendant l’ouverture. Il montre encaissements, soldes ouverts, remises, offerts, pertes et contrôles. La clôture définitive fige son rapport. Le contrôle des additions ouvertes, le comptage et la capture du rapport font partie de la même transaction. Une passation nécessite le droit dédié et un motif. Les acomptes restent dans les encaissements de leur session ; la facture complète est rattachée à la session de son dernier règlement.

### Coupures et reprise

Après un premier chargement réussi, la version compilée conserve son interface, le dernier catalogue, les tables et les brouillons de l’opérateur sur ce poste. Les commandes peuvent être préparées hors connexion. Les stocks affichés restent les dernières valeurs connues.

**Envoyer en cuisine** sans confirmation réseau place la commande dans une file locale visible ; cela ne signifie pas que la cuisine l’a reçue. Au retour de la connexion, utiliser **Synchroniser**. Les identifiants stables empêchent un double enregistrement. Les conflits sont signalés et demandent un choix explicite avant d’abandonner la version locale. Les autorisations responsables sont redemandées si nécessaire.

L’encaissement et les actions cuisine exigent une confirmation du serveur. Aucune caisse ne marque un paiement réussi simplement parce qu’il a été saisi hors connexion. Les impressions conservent la séparation Cuisine/Caisse et le journal anti-doublon de la passerelle locale.

Le cache de l’interface est installé en production sur HTTPS ou en local sur localhost ; il n’est pas activé par le serveur de développement Vite. Une nouvelle version attend la fermeture des anciens onglets, afin de ne pas recharger une caisse pendant une saisie. Fermer puis rouvrir les onglets après une mise à jour en fin de service.

### Vérifications

Les tests permanents du serveur couvrent les règles de montants, les choix d’options, les signatures d’approbation, les versions concurrentes, les migrations, le stock consommé une fois, les pertes, les règlements partiels/mixtes, les reprises et la clôture atomique. Les tests de `resto` vérifient aussi les variantes d’articles et les tickets. Les parcours salle, cuisine, admin et coupure complète ont été contrôlés dans Edge avec des services simulés. Les imprimantes physiques restent à vérifier sur place.

### Éditeur visuel du plan de salle

Dans **Configurations → Autres services → Tables restaurant**, créer les tables avec leur boutique, salle, numéro et capacité, puis les placer dans l’éditeur par glisser-déposer (souris ou tactile). On peut aussi sélectionner une table puis cliquer une case, ou utiliser les flèches du clavier. Déposer sur une table échange les positions.

Le plan possède 6 colonnes et jusqu’à 21 lignes par salle. Les tables inactives ne sont pas placées sur le plan. Cliquer **Enregistrer le plan** pour sauvegarder toute la salle en une transaction. Une modification simultanée par un autre utilisateur exige de recharger le plan. Les anciennes tables superposées sont réparties automatiquement dans l’éditeur ; enregistrer cette répartition pour la conserver.

La caisse affiche chaque salle séparément avec les emplacements enregistrés, y compris sur mobile (défilement horizontal du plan). Un événement actualise les tables des caisses connectées ; le retour sur l’onglet les recharge aussi. Permission : `restaurant.manage_tables`. Aucune nouvelle migration nécessaire si les champs de la migration restaurant platform sont déjà appliqués.

### Fermer une table terminée

Dans **resto → Table et ticket**, le bouton **Fermer la table** apparaît lorsque toutes les commandes enregistrées sont réglées ou annulées. Une confirmation libère la table pour de nouveaux clients. Une commande impayée ou partiellement réglée bloque la fermeture ; les commandes locales non synchronisées doivent être enregistrées d’abord.

La fermeture conserve les commandes, paiements et annulations et ajoute une trace de l’utilisateur et de la date dans l’audit. Les éventuelles préparations déjà réglées restent suivies en cuisine. Permission à attribuer dans l’admin : `restaurant.close_table`.

Avant de déployer cette fonctionnalité, appliquer la migration `20261202120000_restaurant_table_closure` avec `npx.cmd prisma migrate deploy` depuis `server`, puis redéployer le serveur et `resto`. Les champs de fermeture sont nouveaux ; ne pas déployer le code serveur avec une ancienne base non migrée.

### Installer la caisse restaurant (PWA)

Après déploiement HTTPS, ouvrir `resto` puis cliquer **Installer l’application** dans la sidebar. Chrome et Edge proposent leur fenêtre d’installation lorsque le navigateur juge le site installable. Sinon, le bouton affiche les instructions du navigateur. Sur iPhone/iPad : Safari → Partager → Sur l’écran d’accueil → Ajouter.

Le manifeste utilise le nom **POSapp Resto**, les icônes 192/512 pixels et le mode autonome. Le cache hors connexion existant est conservé ; les requêtes API et paiements ne sont pas mis en cache. Le service worker est enregistré uniquement dans le build de production. Pour vérifier localement, lancer `npm.cmd run build` puis `npm.cmd run preview` et utiliser localhost. `npm.cmd run dev` ne suffit pas pour tester le service worker.


### Encaissement simplifié et fermeture automatique

Cliquer **Encaisser la commande**, choisir le moyen de paiement, puis **Encaisser**. Le montant exact est prérempli ; le montant reçu en espèces est facultatif si le client donne le montant exact. Les paiements partiels, par articles/personnes et multi-moyens restent accessibles derrière **Paiement partiel, partagé ou plusieurs moyens**.

Le paiement simple prépare la commande sans lancer une impression d’addition ni attendre l’imprimante. Le serveur peut émettre l’addition dans la même transaction que le premier paiement (permission `restaurant.pay`). Le bouton **Addition** et sa permission `restaurant.bill` restent dédiés à une addition émise séparément.

Au règlement complet, le ticket est retiré de l’affichage et le panneau revient à un ticket vierge. Le serveur ferme automatiquement la table si toutes ses notes sont réglées ou annulées, sans exiger la permission de fermeture manuelle. Une note impayée ou un règlement partiel garde la table ouverte. Le suivi cuisine des préparations non servies continue même après paiement.

Les impressions démarrent après la confirmation, en arrière-plan. Une erreur d’imprimante ne remet pas en cause la vente ni la libération de la table. Les travaux non confirmés restent accessibles dans **Caisse et vente → Impressions en attente**. Les mêmes identifiants de règlement sont réutilisés après une réponse réseau incertaine pour éviter un double paiement.

Redéployer le serveur et `resto` ensemble. Cette évolution utilise la migration de fermeture des tables `20261202120000_restaurant_table_closure` déjà fournie. Tests serveur : `npm.cmd run test:restaurant-checkout`.
