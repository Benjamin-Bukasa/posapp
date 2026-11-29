import { useEffect, useState } from "react";
import { requestJson } from "../api/client";
import useAuthStore from "../stores/authStore";
export default function RestaurantSettingsPage() {
  const token = useAuthStore((state) => state.accessToken),
    user = useAuthStore((state) => state.user);
  const [config, setConfig] = useState(null),
    [categories, setCategories] = useState([]),
    [users, setUsers] = useState([]),
    [productId, setProductId] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [selectedUser, setSelectedUser] = useState(""),
    [assigned, setAssigned] = useState([]),
    [pin, setPin] = useState(""),
    [clearPin, setClearPin] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      requestJson("/api/restaurant/configuration", { token }),
      requestJson("/api/product-categories", {
        token,
        query: { paginate: false },
      }),
      requestJson("/api/restaurant/users", { token }),
    ])
      .then(([settings, rows, staff]) => {
        if (active) {
          setConfig(settings);
          setCategories(Array.isArray(rows) ? rows : rows.data || []);
          setUsers(staff);
        }
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [token]);
  const save = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await requestJson("/api/restaurant/configuration", {
        token,
        method: "PUT",
        body: config,
      });
      setMessage("Configuration restaurant enregistrée.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const field = (id, key, value) =>
    setConfig((current) => ({
      ...current,
      options: {
        ...current.options,
        [productId]: (current.options[productId] || []).map((option) =>
          option.id === id ? { ...option, [key]: value } : option,
        ),
      },
    }));
  return (
    <section className="layoutSection p-6 space-y-5">
      <h1 className="text-2xl font-semibold">
        Restaurant · service et contrôles
      </h1>
      <p>
        Configuration de la boutique affectée à votre compte :{" "}
        {user?.storeName || user?.store?.name || (user?.storeId ? "votre boutique" : "aucune boutique affectée")}. Les prix des options
        utilisent la devise de leur article.
      </p>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-green-700">
          {message}
        </p>
      )}
      {config && (
        <>
          <div className="grid gap-4 rounded-xl bg-surface border border-border p-5 sm:grid-cols-2">
            <label>
              Activité du restaurant
              <select
                aria-label="Activité du restaurant"
                className="block w-full border rounded p-2 bg-background"
                value={config.categoryId || ""}
                onChange={(e) =>
                  setConfig({ ...config, categoryId: e.target.value || null })
                }
              >
                <option value="">Selon l’activité de la caisse</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Validation des remises à partir de (montant en devise principale)
              <input
                aria-label="Seuil de validation remise"
                className="block w-full border rounded p-2 bg-background"
                type="number"
                min="0"
                step="0.01"
                value={config.discountApprovalThreshold}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    discountApprovalThreshold: Number(e.target.value),
                  })
                }
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={config.giftApproval}
                onChange={(e) =>
                  setConfig({ ...config, giftApproval: e.target.checked })
                }
              />{" "}
              Valider les articles offerts par un responsable
            </label>
            <label>
              <input
                type="checkbox"
                checked={config.preparedCancelApproval}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    preparedCancelApproval: e.target.checked,
                  })
                }
              />{" "}
              Valider le retrait des plats déjà préparés
            </label>
          </div>
          <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <h2 className="text-lg font-semibold">Options des articles</h2>
            <select
              aria-label="Article à configurer"
              className="border rounded p-2 bg-background w-full"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              <option value="">Choisir un article</option>
              {config.catalog.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
            {(config.options[productId] || []).map((option) => (
              <fieldset
                key={option.id}
                className="grid gap-2 border rounded p-3 sm:grid-cols-3"
              >
                <label>
                  Groupe
                  <input
                    aria-label="Groupe d’option"
                    className="block border rounded p-2 bg-background w-full"
                    value={option.group || ""}
                    onChange={(e) => field(option.id, "group", e.target.value)}
                    placeholder="Cuisson, accompagnement…"
                  />
                </label>
                <label>
                  Option
                  <input
                    aria-label="Libellé d’option"
                    className="block border rounded p-2 bg-background w-full"
                    value={option.label}
                    onChange={(e) => field(option.id, "label", e.target.value)}
                    placeholder="Saignant, frites…"
                  />
                </label>
                <label>
                  Supplément
                  <input
                    aria-label="Prix de l’option"
                    className="block border rounded p-2 bg-background w-full"
                    type="number"
                    min="0"
                    step="0.01"
                    value={option.price}
                    onChange={(e) =>
                      field(option.id, "price", Number(e.target.value))
                    }
                  />
                </label>
                <label>
                  Instruction cuisine
                  <input
                    className="block border rounded p-2 bg-background w-full"
                    value={option.instruction || ""}
                    onChange={(e) =>
                      field(option.id, "instruction", e.target.value)
                    }
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={Boolean(option.exclusive)}
                    onChange={(e) =>
                      field(option.id, "exclusive", e.target.checked)
                    }
                  />{" "}
                  Une seule option dans ce groupe
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={Boolean(option.required)}
                    onChange={(e) =>
                      field(option.id, "required", e.target.checked)
                    }
                  />{" "}
                  Choix obligatoire dans ce groupe
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={option.active !== false}
                    onChange={(e) =>
                      field(option.id, "active", e.target.checked)
                    }
                  />{" "}
                  Option active
                </label>
              </fieldset>
            ))}
            <button
              className="border rounded px-4 py-2"
              disabled={!productId}
              onClick={() =>
                setConfig((current) => ({
                  ...current,
                  options: {
                    ...current.options,
                    [productId]: [
                      ...(current.options[productId] || []),
                      {
                        id: crypto.randomUUID(),
                        group: "",
                        label: "",
                        price: 0,
                        active: true,
                      },
                    ],
                  },
                }))
              }
            >
              Ajouter une option
            </button>
          </section>
          <button
            className="rounded bg-secondary px-5 py-3 text-white"
            disabled={busy}
            onClick={save}
          >
            Enregistrer la configuration
          </button>
        </>
      )}
      <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <h2 className="text-lg font-semibold">
          Affectation des activités et code responsable
        </h2>
        <p>
          Sans catégorie cochée, l’utilisateur conserve l’accès aux activités
          autorisées par ses autres droits. Le code responsable ne fonctionne
          qu’avec la permission « Valider les opérations sensibles ».
        </p>
        <select
          aria-label="Utilisateur restaurant"
          className="border rounded p-2 bg-background w-full"
          value={selectedUser}
          onChange={(e) => {
            setSelectedUser(e.target.value);
            setAssigned(
              users.find((item) => item.id === e.target.value)?.categoryIds ||
                [],
            );
            setPin("");
            setClearPin(false);
          }}
        >
          <option value="">Choisir un utilisateur</option>
          {users.map((item) => (
            <option key={item.id} value={item.id}>
              {[item.firstName, item.lastName].filter(Boolean).join(" ") ||
                item.id}{" "}
              · {item.role}
              {item.hasPin ? " · code configuré" : ""}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-4">
          {categories.map((category) => (
            <label key={category.id}>
              <input
                type="checkbox"
                checked={assigned.includes(category.id)}
                onChange={(e) =>
                  setAssigned((current) =>
                    e.target.checked
                      ? [...current, category.id]
                      : current.filter((id) => id !== category.id),
                  )
                }
              />{" "}
              {category.name}
            </label>
          ))}
        </div>
        <label>
          Nouveau code responsable (6 à 12 chiffres, facultatif)
          <input
            aria-label="Nouveau code responsable"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            className="block border rounded p-2 bg-background"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={clearPin}
            onChange={(e) => setClearPin(e.target.checked)}
          />{" "}
          Désactiver le code existant
        </label>
        <button
          disabled={busy || !selectedUser}
          className="border rounded px-4 py-2"
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await requestJson("/api/restaurant/users/" + selectedUser, {
                token,
                method: "PUT",
                body: {
                  categoryIds: assigned,
                  pin: pin || undefined,
                  clearPin,
                },
              });
              setPin("");
              setClearPin(false);
              setUsers(await requestJson("/api/restaurant/users", { token }));
              setMessage("Affectation et code enregistrés.");
            } catch (err) {
              setError(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Enregistrer l’utilisateur
        </button>
      </section>
    </section>
  );
}
