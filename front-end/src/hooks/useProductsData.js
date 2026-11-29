import {
  matchesSalesCategory,
  salesCategoryQuery,
} from "../utils/salesCategory.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, buildQuery } from "../services/apiClient";
import useToastStore from "../stores/toastStore";

export const useProductsData = ({ storeId, storageZoneId } = {}) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const showToast = useToastStore((state) => state.showToast);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = buildQuery({
        ...salesCategoryQuery(),
        ...(storageZoneId ? { storageZoneId } : {}),
        ...(storageZoneId ? {} : storeId ? { storeId } : {}),
      });
      const response = await apiGet(
        `/api/products/cashier/articles${query ? `?${query}` : ""}`,
      );
      setProducts(
        Array.isArray(response)
          ? response.filter((product) => matchesSalesCategory(product))
          : [],
      );
    } catch (error) {
      setProducts([]);
      setError(error?.status === 403 ? "Votre compte ne peut pas accéder à ce catalogue. Vérifiez les permissions et les catégories autorisées." : error.message || "Impossible de charger les articles.");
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
  }, [showToast, storageZoneId, storeId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return useMemo(
    () => ({
      products,
      error,
      loading,
      refresh,
    }),
    [products, loading, refresh, error],
  );
};
