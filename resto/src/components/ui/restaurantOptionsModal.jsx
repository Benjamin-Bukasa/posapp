import { useState } from "react";
import Modal from "./modal";
export default function RestaurantOptionsModal({
  product,
  definitions = [],
  onClose,
  onConfirm,
}) {
  const [selected, setSelected] = useState([]),
    [note, setNote] = useState(""),
    [error, setError] = useState("");
  return (
    <Modal
      isOpen={Boolean(product)}
      title={product?.product || "Options"}
      confirmLabel="Ajouter au ticket"
      onCancel={onClose}
      onConfirm={() => {
        const missing = definitions.find(
          (option) =>
            option.required &&
            !selected.some(
              (id) =>
                definitions.find((item) => item.id === id)?.group ===
                option.group,
            ),
        );
        if (missing) {
          setError(
            "Choisissez une option pour " + (missing.group || "cet article"),
          );
          return;
        }
        onConfirm({ optionIds: selected, note });
      }}
    >
      {definitions
        .filter((option) => option.active !== false)
        .map((option) => (
          <label className="restaurant-option" key={option.id}>
            <input
              type="checkbox"
              checked={selected.includes(option.id)}
              onChange={(e) =>
                setSelected((current) =>
                  e.target.checked
                    ? [
                        ...current.filter(
                          (id) =>
                            !definitions.some(
                              (item) =>
                                item.group === option.group && item.exclusive,
                            ) ||
                            definitions.find((item) => item.id === id)
                              ?.group !== option.group,
                        ),
                        option.id,
                      ]
                    : current.filter((id) => id !== option.id),
                )
              }
            />
            <span>
              {option.group ? option.group + " · " : ""}
              {option.label}
              {option.required ? " *" : ""}
            </span>
            <strong>
              {Number(option.price) > 0
                ? "+" + Number(option.price).toFixed(2)
                : "Inclus"}
            </strong>
          </label>
        ))}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <label className="resto-field">
        Instruction cuisine
        <input
          maxLength={250}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ex. sans oignon"
        />
      </label>
    </Modal>
  );
}
