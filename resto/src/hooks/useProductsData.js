import { connectSocket } from "../services/socket";
import useAuthStore from "../stores/authStore";
import {
  matchesSalesCategory,
  salesCategoryQuery,
} from "../utils/salesCategory.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, buildQuery } from "../services/apiClient";
import useToastStore from "../stores/toastStore";

export const useProductsData = ({ storeId, storageZoneId } = {}) => {
  const user = useAuthStore((state) => state.user);
  const cacheKey =
    "resto.catalog:" +
    (user?.tenantId || "") +
    ":" +
    (user?.id || "") +
    ":" +
    JSON.stringify(salesCategoryQuery());
  const [products, setProducts] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(cacheKey) || "[]");
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(false);
  const showToast = useToastStore((state) => state.showToast);

  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const query = buildQuery({
          ...salesCategoryQuery(),
          ...(storageZoneId ? { storageZoneId } : {}),
          ...(storageZoneId ? {} : storeId ? { storeId } : {}),
        });
        const response = await apiGet(
          `/api/products/cashier/articles${query ? `?${query}` : ""}`,
        );
        const rows = Array.isArray(response)
          ? response.filter((product) => matchesSalesCategory(product))
          : [];
        try {
          localStorage.setItem(cacheKey, JSON.stringify(rows));
        } catch {
          /* catalog remains in memory */
        }
        setProducts(
          Array.isArray(response)
            ? response.filter((product) => matchesSalesCategory(product))
            : [],
        );
      } catch (error) {
        if (error?.status === 403) {
          setProducts([]);
          return;
        }

        showToast({
          title: "Erreur",
          message: error.message || "Impossible de charger les produits.",
          variant: "danger",
        });
      } finally {
        setLoading(false);
      }
    },
    [cacheKey, showToast, storageZoneId, storeId],
  );

  useEffect(() => {
    refresh();
    const socket = connectSocket(),
      changed = () => refresh({ silent: true });
    socket.on("restaurant:changed", changed);
    return () => socket.off("restaurant:changed", changed);
  }, [refresh]);

  return useMemo(
    () => ({
      products,
      loading,
      refresh,
    }),
    [products, loading, refresh],
  );
};
