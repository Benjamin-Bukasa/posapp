import { useEffect, useState } from "react";
import { requestJson } from "../../api/client";
import useAuthStore from "../../stores/authStore";

export default function InventoryCategoryFilter({ value, onChange, sessions = false }) {
  const token = useAuthStore((state) => state.accessToken);
  const tenantId = useAuthStore((state) => state.user?.tenantId);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    requestJson("/api/product-categories", { token, query: { paginate: false } })
      .then((data) => {
        if (!active) return;
        setResult({ tenantId, rows: Array.isArray(data) ? data : data.data || [] });
        setError("");
      })
      .catch((err) => { if (active) setError(err.message || "Impossible de charger les catégories."); });
    return () => { active = false; };
  }, [tenantId, token]);
  const categories = result?.tenantId === tenantId ? result.rows : [];
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4">
      <label className="flex flex-wrap items-center gap-3 text-sm font-medium text-text-primary">
        Activité / catégorie
        <select aria-label="Filtrer l’inventaire par catégorie" value={value} onChange={(event) => onChange(event.target.value)} className="rounded-xl border border-border bg-background px-4 py-2 text-text-primary">
          <option value="">Toutes les catégories</option>
          {value && !categories.some((category) => category.id === value) && <option value={value}>Catégorie sélectionnée</option>}
          {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        </select>
      </label>
      <p className="text-xs text-text-secondary">{sessions ? "Sessions contenant des composants de cette catégorie. Les totaux restent ceux de la session complète." : "Toutes les activités sont affichées par défaut. Choisissez une catégorie pour filtrer les composants et leurs exports Excel/PDF."}</p>
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
    </section>
  );
}
