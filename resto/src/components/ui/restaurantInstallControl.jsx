import { useState } from "react";
import { Download } from "lucide-react";
import usePwaStore from "../../stores/pwaStore";
import Modal from "./modal";
export default function RestaurantInstallControl(){
  const installed=usePwaStore(state=>state.installed);
  const installing=usePwaStore(state=>state.installing);
  const install=usePwaStore(state=>state.install);
  const [help,setHelp]=useState(false);
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1);
  if(installed)return null;
  return <>
    <button type="button" className="resto-nav-link resto-install-button" disabled={installing} onClick={async()=>{if(await install()==="unavailable")setHelp(true);}}>
      <Download size={17} aria-hidden="true"/><span>{installing?"Installation…":"Installer l’application"}</span>
    </button>
    <Modal isOpen={help} title="Installer POSapp Resto" confirmLabel="Compris" cancelButtonClassName="hidden" onConfirm={()=>setHelp(false)} onCancel={()=>setHelp(false)}>
      {ios ? <ol className="list-decimal space-y-2 pl-5 text-sm"><li>Ouvrez cette adresse dans Safari.</li><li>Touchez le bouton Partager.</li><li>Choisissez « Sur l’écran d’accueil », puis « Ajouter ».</li></ol> : <div className="space-y-3 text-sm"><p>Dans Chrome ou Microsoft Edge, ouvrez le menu du navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».</p><p>Sur ordinateur, vous pouvez aussi utiliser l’icône d’installation dans la barre d’adresse lorsqu’elle est proposée.</p><p>Si l’option n’apparaît pas, vérifiez que vous utilisez l’adresse HTTPS du site et qu’aucune installation de POSapp Resto n’existe déjà.</p></div>}
      <p className="mt-4 text-sm text-text-secondary">L’application s’ouvrira dans sa propre fenêtre. Une connexion reste nécessaire pour les paiements et la synchronisation des commandes.</p>
    </Modal>
  </>;
}
