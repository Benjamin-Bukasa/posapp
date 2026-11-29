import ConfirmModal from "./ConfirmModal";
import useLotAlertStore from "../../stores/lotAlertStore";
export default function LotExpiryAlertModal({ onView }) {
  const open = useLotAlertStore((state) => state.open);
  const summary = useLotAlertStore((state) => state.summary);
  const acknowledge = useLotAlertStore((state) => state.acknowledge);
  return <ConfirmModal isOpen={open} title="Lots à surveiller" confirmTone="primary" confirmLabel="Consulter les lots" cancelLabel="Fermer" onCancel={acknowledge} onConfirm={() => {acknowledge();onView();}}>
    <p>{summary?.expiredLots || 0} lot(s) expiré(s) et {summary?.expiringSoonLots || 0} lot(s) en cours d’expiration.</p>
    <p className="mt-2 text-sm text-text-secondary">Cette alerte ne sera plus affichée pour les mêmes lots. Vous pouvez retrouver la liste dans Lots / Péremptions.</p>
  </ConfirmModal>;
}
