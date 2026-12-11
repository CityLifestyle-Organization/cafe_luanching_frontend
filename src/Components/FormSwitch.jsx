import { useCallback, useEffect, useState } from "react";

import { getFormSwitchesApi, setFormSwitchApi } from "../services/formLinkService";
import { confirmDialog } from "../utilits/appSwal";
import { showError, showSuccess } from "../utilits/toast";
import { getErrorText } from "../utilits/apiError";

// Open / Close switch of a public form, for the admin panel.
//   name  "contact" (/form)  |  "letsRun" (/lets-run)
//   label text shown before the switch, e.g. "Public form (/form)"
// Closing / opening takes effect straight away on the public page (no code change).
export default function FormSwitch({ name, label }) {
  const [open, setOpen] = useState(null); // null = loading
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getFormSwitchesApi()
      .then((res) => setOpen(res?.data?.[name]?.open === true))
      .catch(() => setOpen(null));
  }, [name]);

  useEffect(() => {
    load();
  }, [load]);

  const handleToggle = async () => {
    if (busy || open === null) return;
    const next = !open;

    const confirmed = await confirmDialog({
      title: next ? `Open ${label}?` : `Close ${label}?`,
      text: next
        ? "People will be able to register again straight away."
        : "People who open the page will see the \"registration closed\" message and cannot register.",
      confirmText: next ? "Yes, open" : "Yes, close",
      tone: next ? "info" : "danger",
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      const res = await setFormSwitchApi(name, next);
      setOpen(res?.data?.[name]?.open === true);
      showSuccess(res?.message || (next ? "Form is now open." : "Form is now closed."));
    } catch (err) {
      showError(getErrorText(err, "Unable to change the form status."));
    } finally {
      setBusy(false);
    }
  };

  const isOpen = open === true;
  const color = isOpen ? "#12713a" : "#b3261e";

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 14px",
        borderRadius: 10,
        background: "#f4f5fa",
        fontSize: 13.5,
        fontWeight: 600,
        color: "#1b2a4e",
      }}
    >
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={isOpen}
        aria-label={`${label}: ${isOpen ? "open" : "closed"}`}
        disabled={busy || open === null}
        onClick={handleToggle}
        style={{
          position: "relative",
          width: 44,
          height: 24,
          border: "none",
          borderRadius: 999,
          background: open === null ? "#c4c6d2" : color,
          cursor: busy || open === null ? "default" : "pointer",
          transition: "background 0.2s ease",
          padding: 0,
          flexShrink: 0,
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 3,
            left: isOpen ? 23 : 3,
            width: 18,
            height: 18,
            borderRadius: "50%",
            background: "#ffffff",
            transition: "left 0.2s ease",
          }}
        />
      </button>
      <span style={{ minWidth: 48, color: open === null ? "#9a9ca8" : color }}>
        {open === null ? "..." : isOpen ? "Open" : "Closed"}
      </span>
    </div>
  );
}