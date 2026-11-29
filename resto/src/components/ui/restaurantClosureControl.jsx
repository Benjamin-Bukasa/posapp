import { useState } from "react";
import { LockKeyhole, Printer } from "lucide-react";
import CashSessionModal from "./cashSessionModal";
import { apiGet, apiPost } from "../../services/apiClient";
import { hasAnyPermission } from "../../utils/permissions";
import { canRestaurant } from "../../utils/restaurantPermissions";
import { printRestaurantClosure } from "../../utils/restaurantClosure";
import useRestaurantStore from "../../stores/restaurantStore";
import useToastStore from "../../stores/toastStore";

export default function RestaurantClosureControl({
  user,
  scope,
  session,
  currencySettings,
  receiptSettings,
  onClosed,
}) {
  const [carryOpenOrders, setCarryOpenOrders] = useState(false),
    [handoverReason, setHandoverReason] = useState("");
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const last = useRestaurantStore(
    (state) => state.workspaces[scope]?.lastClosure,
  );
  const update = useRestaurantStore((state) => state.update);
  const toast = useToastStore((state) => state.showToast);
  const canPrint = canRestaurant(user, "closure_print");
  const print = async (entry = last, forceReprint = false) => {
    if (!entry || !canPrint) return;
    const prepared = entry.report
      ? entry
      : {
          ...entry,
          report: await apiGet(`/api/cash-sessions/${entry.id}/closure-report`),
          receiptSettings,
        };
    update(scope, (state) => ({ ...state, lastClosure: prepared }));
    await printRestaurantClosure({
      report: prepared.report,
      receiptSettings: prepared.receiptSettings,
      jobId: prepared.jobId,
      forceReprint,
    });
    update(scope, (state) => ({
      ...state,
      lastClosure: { ...prepared, printed: true },
    }));
  };
  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let entry = last;
      if (entry.printed) {
        if (!window.confirm("Imprimer un duplicata du ticket de clôture ?"))
          return;
        entry = { ...entry, printed: false, jobId: crypto.randomUUID() };
        update(scope, (state) => ({ ...state, lastClosure: entry }));
      }
      try {
        await print(entry);
      } catch (error) {
        if (
          error.uncertain &&
          window.confirm(
            "L’envoi précédent est incertain. Après vérification de l’imprimante, confirmez-vous qu’aucun ticket n’est sorti et souhaitez-vous le réimprimer ?",
          )
        )
          await print(
            useRestaurantStore.getState().workspaces[scope]?.lastClosure,
            true,
          );
        else throw error;
      }
    } catch (error) {
      toast({
        title: "Impression en attente",
        message: error.message,
        variant: "warning",
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-2">
      {session && hasAnyPermission(user, ["cash_sessions.close"]) && (
        <button type="button" className="icon-button" title="Clôturer la caisse" aria-label="Clôturer la caisse" disabled={busy} onClick={() => setOpen(true)}>
          <LockKeyhole size={19} aria-hidden="true" />
        </button>
      )}
      {last && canPrint && (
        <button type="button" className="icon-button" title={last.printed ? "Duplicata de clôture" : "Imprimer la clôture en attente"} aria-label={last.printed ? "Duplicata de clôture" : "Imprimer la clôture en attente"} disabled={busy} onClick={retry}>
          <Printer size={19} aria-hidden="true" />
        </button>
      )}
      <CashSessionModal
        extraContent={
          <div>
            <p>
              Les additions ouvertes doivent être réglées avant clôture, ou
              faire l’objet d’une passation autorisée.
            </p>
            {canRestaurant(user, "handover") && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={carryOpenOrders}
                    onChange={(e) => setCarryOpenOrders(e.target.checked)}
                  />{" "}
                  Passer les additions ouvertes au service suivant
                </label>
                {carryOpenOrders && (
                  <input
                    aria-label="Motif de passation"
                    value={handoverReason}
                    placeholder="Motif de passation obligatoire"
                    onChange={(e) => setHandoverReason(e.target.value)}
                  />
                )}
              </>
            )}
          </div>
        }
        mode="close"
        isOpen={open}
        session={session}
        currencySettings={currencySettings}
        submitting={busy}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        onSubmit={async ({ amount, note }) => {
          if (busy || !session) return;
          setBusy(true);
          let entry;
          try {
            const closed = await apiPost(
              `/api/cash-sessions/${session.id}/close`,
              { countedCash: amount, note, carryOpenOrders, handoverReason },
            );
            entry = {
              id: closed.id,
              jobId: `restaurant-closure-${closed.id}`,
              printed: false,
            };
            update(scope, (state) => ({ ...state, lastClosure: entry }));
            setOpen(false);
            await onClosed();
            toast({
              title: "Caisse clôturée",
              message: "La clôture a été enregistrée.",
              variant: "success",
            });
          } catch (error) {
            toast({
              title: "Clôture non confirmée",
              message: error.message,
              variant: "danger",
            });
          }
          if (entry && canPrint)
            try {
              await print(entry);
            } catch (error) {
              toast({
                title: "Clôture enregistrée · impression en attente",
                message: error.message,
                variant: "warning",
              });
            }
          setBusy(false);
        }}
      />
    </div>
  );
}
