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
3. Rattacher chaque déploiement de caisse à une catégorie dans son environnement Vite. Les caisses ne créent plus de catégories et ne permettent plus de changer d’activité depuis l’écran de vente.

Exemple pour `resto/.env` :

```dotenv
VITE_SALES_CATEGORY_ID=
VITE_SALES_CATEGORY_NAME=Restaurant
```

Exemple pour `front-end/.env` :

```dotenv
VITE_SALES_CATEGORY_ID=
VITE_SALES_CATEGORY_NAME=Fleuristerie
```

Pour une troisième caisse, déployer `front-end` avec `VITE_SALES_CATEGORY_NAME=Quincaillerie`. Aucun nouveau serveur ni nouvelle base n’est nécessaire.

**Recommandé :** renseigner `VITE_SALES_CATEGORY_ID` avec l’identifiant de la catégorie du tenant. L’identifiant a priorité sur le nom et reste stable si la catégorie est renommée. Avec le nom seul, celui-ci doit correspondre au nom créé dans l’admin, sans distinction de majuscules/minuscules. Une catégorie inconnue ne renvoie aucun article ; la caisse ne bascule jamais sur toutes les activités.

Redémarrer Vite après une modification du `.env`. Sur Render, définir ces variables dans chaque Static Site et reconstruire le site. Les variables Vite sont intégrées au build. Les noms par défaut sont Restaurant pour `resto` et Fleuristerie pour `front-end`.

La requête catalogue contient la catégorie et reste limitée au tenant connecté. Les paiements transmis par les caisses sont vérifiés sur cette même catégorie. Ce rattachement de déploiement filtre le parcours caisse ; les variables publiques Vite ne remplacent pas les permissions RBAC de l’utilisateur.

### Inventaires par activité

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
5. **Annuler** est autorisé tant que l’addition n’a pas été lancée, y compris après service. Un motif est obligatoire pour une commande enregistrée. Après lancement, **Annuler l’addition** avec un motif et le droit dédié réouvre les corrections avant règlement.
6. **Addition** fige la commande et imprime une addition non réglée à la caisse. **Encaisser la commande** utilise le paiement existant et produit la facture réglée uniquement à la caisse. Le serveur verrouille la commande pendant le paiement et refuse une seconde vente ou une modification concurrente.

Les tickets non envoyés restent locaux. Après envoi, les commandes sont partagées entre les postes de la même boutique et actualisées périodiquement. Les modifications concurrentes sont détectées ; rechargez la version serveur avant de reprendre. Les ventes et consommations de stock sont enregistrées au règlement selon le fonctionnement existant ; l’envoi cuisine ne réserve pas le stock.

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
| Annuler une commande avant addition | `restaurant.cancel` |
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
| Encaisser l’addition lancée | `restaurant.pay` |
| Imprimer/reprendre bons et factures | `restaurant.print` |
| Ticket détaillé de clôture | `restaurant.closure_print` |

Conserver aussi les droits de caisse existants `cash_sessions.open` et `cash_sessions.close` selon le poste. La modification de couverts, de réduction ou d’articles offerts sur une commande enregistrée nécessite également `restaurant.update`. Les rôles administrateurs conservent les règles de priorité du RBAC existant.

**Transférer des articles** et **Partager la note** s’utilisent sur une commande enregistrée, sans modifications locales en attente, dont l’addition est ouverte. Choisir les quantités par destination : ticket impayé existant, nouveau ticket sur la même table, ou autre table prédéfinie. Ajouter plusieurs destinations pour partager en plusieurs tickets. Les quantités non réparties restent sur le ticket source. Le serveur traite toute la répartition dans une transaction, vérifie les versions de chaque ticket et conserve étapes, instructions et articles offerts. La réduction du ticket source est distribuée au prorata avec conservation du total au centime. Si tout est déplacé, le ticket source est fermé comme transféré et les couverts passent sur la première destination sur place ; sinon ils restent sur le ticket source. Ils restent ensuite ajustables avec le droit dédié. La cuisine reçoit les instructions de transfert sans relancer la préparation ; les bons précédents encore en attente restent dans leur ordre d’émission.

**Clôturer la caisse** enregistre le comptage et propose le ticket détaillé à la destination **Caisse** : articles vendus, quantités, prix, annulations de ventes, encaissements cash/non cash, fonds initial, mouvements, espèces théoriques/comptées, écart, couverts, réductions et articles offerts. Un échec d’impression conserve la clôture et propose **Imprimer la clôture en attente**, y compris après rechargement sur le même poste. Un duplicata demande confirmation. Les commandes restaurant annulées avant paiement restent dans l’historique des commandes ; elles ne constituent pas des ventes de la clôture.

Validation : tests Node de règles et tickets, migrations et transactions sur PostgreSQL isolé (PGlite), parcours Edge avec API et imprimantes simulées. Aucune migration réelle ni impression physique n’est exécutée par ces vérifications.
