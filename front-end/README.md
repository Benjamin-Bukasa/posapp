# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Installation sur ordinateur (PWA)

Après déploiement du site en HTTPS, ouvrir la caisse dans Chrome ou Microsoft Edge et cliquer **Installer l’application** dans la sidebar. Accepter la proposition du navigateur ; **POSapp Caisse** sera accessible dans les applications du système et pourra être épinglée au bureau ou à la barre des tâches selon le navigateur.

L’application restaurant s’installe séparément sous le nom **POSapp Resto** depuis son propre site. Sur iPhone/iPad : Safari → Partager → Sur l’écran d’accueil. Le bouton d’installation affiche des instructions si le navigateur ne fournit pas de fenêtre d’installation.

Le service worker de production conserve uniquement les fichiers statiques de l’interface. Les données API et les paiements ne sont pas mis en cache. Une connexion est nécessaire pour charger le catalogue à jour et enregistrer les ventes de cette caisse. Pour vérifier localement : `npm.cmd run build`, puis `npm.cmd run preview` sur localhost. Tests PWA : `npm.cmd run test:pwa`.
