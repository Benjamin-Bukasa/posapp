import { useEffect, useState } from "react";
import { requestJson } from "../api/client";
import useAuthStore from "../stores/authStore";
import { hasAnyPermission } from "../utils/permissions";
export default function RestaurantTablesPage() {
  const token = useAuthStore((state) => state.accessToken),
    user = useAuthStore((state) => state.user);
  const [tables, setTables] = useState([]),
    [stores, setStores] = useState([]),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const empty = {
    number: "",
    label: "",
    capacity: 4,
    room: "Salle",
    positionX: 0,
    positionY: 0,
    storeId: user?.storeId || "",
    isActive: true,
  };
  const [form, setForm] = useState(empty),
    [editId, setEditId] = useState(null);
  const allowed = hasAnyPermission(user, ["restaurant.manage_tables"]);
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    Promise.all([
      requestJson("/api/restaurant-tables", {
        token,
        query: { includeInactive: "true" },
      }),
      requestJson("/api/restaurant-tables/stores", { token }),
    ])
      .then(([rows, shops]) => {
        if (active) {
          setTables(rows);
          setStores(shops);
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [allowed, token]);
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await requestJson(`/api/restaurant-tables${editId ? "/" + editId : ""}`, {
        token,
        method: editId ? "PATCH" : "POST",
        body: {
          ...form,
          number: Number(form.number),
          capacity: Number(form.capacity),
        },
      });
      setTables(
        await requestJson("/api/restaurant-tables", {
          token,
          query: { includeInactive: "true" },
        }),
      );
      setEditId(null);
      setForm(empty);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  if (!allowed)
    return (
      <p className="p-6 text-danger">
        Permission de gestion des tables requise.
      </p>
    );
  return (
    <div className="layoutSection space-y-5 p-6">
      <section className="rounded-2xl border border-border bg-surface p-6">
        <h1 className="text-2xl font-semibold">Tables du restaurant</h1>
        <p className="mt-2 text-sm text-text-secondary">
          Ces numéros sont proposés aux caissiers. Une table ayant une addition
          non réglée ne peut pas être désactivée ou renumérotée.
        </p>
      </section>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <form
        onSubmit={save}
        className="grid gap-4 rounded-2xl border border-border bg-surface p-6 sm:grid-cols-2"
      >
        <label>
          Boutique
          <select
            aria-label="Boutique"
            required
            value={form.storeId}
            onChange={(event) =>
              setForm({ ...form, storeId: event.target.value })
            }
            className="block w-full rounded-lg border border-border bg-background p-3"
          >
            <option value="">Choisir</option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Numéro de table
          <input
            required
            type="number"
            aria-label="Numéro de table"
            min="1"
            max="9999"
            value={form.number}
            onChange={(event) =>
              setForm({ ...form, number: event.target.value })
            }
            className="block w-full rounded-lg border border-border bg-background p-3"
          />
        </label>
        <label>
          Libellé
          <input
            aria-label="Libellé"
            maxLength={80}
            value={form.label}
            onChange={(event) =>
              setForm({ ...form, label: event.target.value })
            }
            className="block w-full rounded-lg border border-border bg-background p-3"
            placeholder="Terrasse, salle…"
          />
        </label>
        <label>
          {" "}
          Salle
          <input
            aria-label="Salle"
            className="block w-full rounded-lg border border-border bg-background p-3"
            value={form.room || "Salle"}
            onChange={(e) => setForm({ ...form, room: e.target.value })}
          />
        </label>
        <label>
          Colonne du plan (0 à 5)
          <input
            type="number"
            min="0"
            max="5"
            value={form.positionX || 0}
            onChange={(e) =>
              setForm({ ...form, positionX: Number(e.target.value) })
            }
          />
        </label>
        <label>
          Ligne du plan (0 à 20)
          <input
            type="number"
            min="0"
            max="20"
            value={form.positionY || 0}
            onChange={(e) =>
              setForm({ ...form, positionY: Number(e.target.value) })
            }
          />
        </label>
        <label>
          Capacité indicative
          <input
            required
            type="number"
            aria-label="Capacité indicative"
            min="1"
            max="500"
            value={form.capacity}
            onChange={(event) =>
              setForm({ ...form, capacity: event.target.value })
            }
            className="block w-full rounded-lg border border-border bg-background p-3"
          />
        </label>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(event) =>
              setForm({ ...form, isActive: event.target.checked })
            }
          />
          Table active
        </label>
        <div className="flex gap-3">
          <button
            disabled={saving}
            className="rounded-lg bg-secondary px-5 py-3 text-white"
          >
            {saving
              ? "Enregistrement…"
              : editId
                ? "Modifier la table"
                : "Créer la table"}
          </button>
          {editId && (
            <button
              type="button"
              onClick={() => {
                setEditId(null);
                setForm(empty);
              }}
            >
              Annuler
            </button>
          )}
        </div>
      </form>
      <section className="overflow-auto rounded-2xl border border-border bg-surface p-5">
        <table className="w-full text-left">
          <thead>
            <tr>
              {[
                "Boutique",
                "Numéro",
                "Libellé",
                "Capacité",
                "État",
                "Action",
              ].map((name) => (
                <th key={name} className="p-3">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tables.map((table) => (
              <tr key={table.id} className="border-t border-border">
                <td className="p-3">{table.storeName}</td>
                <td>Table {table.number}</td>
                <td>{table.label}</td>
                <td>{table.capacity}</td>
                <td>{table.isActive ? "Active" : "Inactive"}</td>
                <td>
                  <button
                    onClick={() => {
                      setEditId(table.id);
                      setForm({
                        number: table.number,
                        label: table.label,
                        capacity: table.capacity,
                        room: table.room,
                        positionX: table.positionX,
                        positionY: table.positionY,
                        storeId: table.storeId,
                        isActive: table.isActive,
                      });
                    }}
                    className="rounded-lg border border-border px-3 py-2"
                  >
                    Modifier
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!tables.length && (
          <p className="p-4 text-text-secondary">Aucune table configurée.</p>
        )}
      </section>
    </div>
  );
}
