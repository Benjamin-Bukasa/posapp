import React from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  UtensilsCrossed,
  LayoutGrid,
  Armchair,
  ReceiptText,
  Truck,
  Wallet,
  Settings,
  LogOut,
  Flower2,
  ChevronRight,
} from "lucide-react";
import RestaurantInstallControl from "../components/ui/restaurantInstallControl";
import useAuthStore from "../stores/authStore";
import { canAccessPath } from "../utils/routePermissions";
import "../resto.css";

const links = [
  { to: "/counter", label: "Menu", icon: LayoutGrid },
  {
    to: "/counter?view=tables",
    label: "Table et ticket",
    icon: Armchair,
    tables: true,
  },
  {
    to: "/counter?view=orders",
    label: "Commande",
    icon: ReceiptText,
    orders: true,
  },
  { to: "/kitchen", label: "Cuisine", icon: UtensilsCrossed },
  { to: "/sales", label: "Caisse et vente", icon: Wallet },
  { to: "/operations/livraisons", label: "Livraison", icon: Truck },
  { to: "/shift-report", label: "Rapport de service", icon: Wallet },
  { to: "/settings", label: "Paramètres", icon: Settings },
];

export default function MainLayout() {
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  return (
    <div className="resto-shell">
      <aside className="resto-sidebar">
        <NavLink
          to="/counter"
          className="resto-brand"
          aria-label="Lili POS, accueil"
        >
          <span className="brand-mark">
            <UtensilsCrossed size={24} />
            <i>
              <Flower2 size={12} />
            </i>
          </span>
          <span>
            LILI<span>RESTO & FLEURS</span>
          </span>
        </NavLink>
        <p className="sidebar-caption">VOTRE ESPACE</p>
        <nav aria-label="Navigation principale">
          {links
            .filter((link) => canAccessPath(user, link.to.split("?")[0]))
            .map(({ to, label, icon, tables, orders }) => {
              const active = tables
                ? location.search.includes("view=tables")
                : orders
                  ? location.search.includes("view=orders")
                  : location.pathname === to &&
                    !location.search.includes("view=");
              return (
                <NavLink
                  key={to}
                  to={to}
                  className={`resto-nav-link ${active ? "selected" : ""}`}
                  title={label}
                >
                  {React.createElement(icon, { size: 18 })}
                  <span>{label}</span>
                  {active && <ChevronRight size={14} className="nav-chevron" />}
                </NavLink>
              );
            })}
        </nav>
        <div className="sidebar-bottom">
          <RestaurantInstallControl />
          <NavLink to="/profile" className="staff-card">
            <span className="staff-avatar">
              {(user?.firstName || user?.email || "U")
                .slice(0, 2)
                .toUpperCase()}
            </span>
            <span>
              <strong>{user?.firstName || "Mon compte"}</strong>
              <small>{user?.storeName || "Équipe Lili"}</small>
            </span>
          </NavLink>
          <NavLink to="/logout" className="resto-nav-link logout">
            <LogOut size={17} />
            <span>Déconnexion</span>
          </NavLink>
        </div>
      </aside>
      <main
        className={`resto-main ${location.pathname === "/counter" ? "is-counter" : ""}`}
      >
        <Outlet />
      </main>
    </div>
  );
}
