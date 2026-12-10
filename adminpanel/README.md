# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Création d’un composant et de son article

Dans **Configurations → Articles → Composants → Nouveau**, la case **Faire de ce composant un article** crée un composant de stock et un article de vente distinct relié à ce composant : une unité consommée pour un article vendu. Le nom, le prix, la devise et la catégorie sont repris pour l’article. Si un code de scan est renseigné, il est affecté à l’article lorsque cette case est cochée, afin de respecter son unicité.

Les champs **Collection**, **Famille**, **Sous-famille** sont saisis en texte sur le formulaire de création. Une collection ou une sous-famille nécessite une famille. Les noms existants du tenant déclenchent un modal à la validation : réutiliser les références existantes, ou corriger la saisie. Les liens incompatibles avec la collection/famille choisie bloquent la validation ; aucun parent existant n’est modifié automatiquement.

L’API `POST /api/products/components` utilise une transaction pour le composant, l’article, la composition et les nouvelles références. Permission : `settings.create`. Redéployer le serveur et l’adminpanel ensemble. Tests : depuis `server`, `npm.cmd run test:component-creation`.
