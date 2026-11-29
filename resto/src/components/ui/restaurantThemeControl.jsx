import { useState } from "react";
import { Palette, Check } from "lucide-react";
import Modal from "./modal";
import { COLOR_OPTIONS, COLOR_PRESETS } from "../../utils/appearance";
import useThemeStore from "../../stores/themeStore";
import useUserPreferenceStore from "../../stores/userPreferenceStore";

export default function RestaurantThemeControl() {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("green");
  const [error, setError] = useState("");
  const secondaryColor = useThemeStore((state) => state.secondaryColor);
  const saving = useUserPreferenceStore((state) => state.saving);
  const savePreferences = useUserPreferenceStore((state) => state.savePreferences);
  const close = () => { if (!saving) setOpen(false); };
  return <>
    <button type="button" className="icon-button" title="Couleurs de l’interface" aria-label="Couleurs de l’interface" aria-haspopup="dialog" onClick={() => {setChoice(secondaryColor);setError("");setOpen(true);}}>
      <Palette size={19} aria-hidden="true" />
    </button>
    <Modal isOpen={open} title="Couleurs de l’interface" description="Choisissez la palette de votre caisse." confirmLabel={saving ? "Enregistrement…" : "Appliquer"} onCancel={close} onConfirm={async () => {
      if (saving) return;
      setError("");
      try { await savePreferences({...useUserPreferenceStore.getState().preferences,primaryColor:choice,secondaryColor:choice,accentColor:choice});setOpen(false); }
      catch (err) {setError(err.message || "Impossible d’enregistrer la palette.");}
    }}>
      <div className="grid grid-cols-2 gap-3">
        {COLOR_OPTIONS.map((option) => <button key={option.value} type="button" disabled={saving} aria-pressed={choice===option.value} onClick={() => setChoice(option.value)} className="flex items-center gap-3 rounded-xl border border-border p-3 text-left">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{background:`rgb(${COLOR_PRESETS[option.value].accent})`,color:`rgb(${COLOR_PRESETS[option.value].primary})`}}>{choice===option.value && <Check size={18}/>}</span>
          {option.label}
        </button>)}
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </Modal>
  </>;
}
