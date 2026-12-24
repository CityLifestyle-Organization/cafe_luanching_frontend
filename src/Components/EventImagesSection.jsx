import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FaImage } from "react-icons/fa";

import GuestPass from "./GuestPass";
import { showError } from "../utilits/toast";
import "../assets/CSS/PassModal.css";

// The optional pictures of an event: only the logos can be changed.
export const EVENT_IMAGE_KEYS = ["passLogo", "rsvpLogo"];

const MAX_MB = 5; // same limit as the backend upload middleware

const GROUPS = [
  {
    title: "Guest pass",
    sub: "The pass page every guest opens.",
    items: [{ key: "passLogo", label: "Pass logo", hint: "Shown at the top of the pass", box: "logo" }],
  },
  {
    title: "Yes / No page",
    sub: "The page the guest sees after tapping Yes or No.",
    items: [{ key: "rsvpLogo", label: "Page logo", hint: "Shown at the top of the page", box: "logo" }],
  },
];

const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

function ImageItem({ item, edit, existingUrl, onChange }) {
  const inputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [dims, setDims] = useState(null);

  // preview of a newly picked file
  useEffect(() => {
    if (!edit?.file) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(edit.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [edit?.file]);

  const shownUrl = previewUrl || (edit?.removed ? "" : existingUrl || "");
  useEffect(() => setDims(null), [shownUrl]);

  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      showError("Please choose a JPG, PNG or WEBP image.");
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      showError(`The image is too large (max ${MAX_MB} MB).`);
      return;
    }
    onChange(item.key, { file });
  };

  const remove = () => {
    // a freshly picked file is just dropped; a saved picture is marked for removal
    if (edit?.file) onChange(item.key, null);
    else onChange(item.key, { removed: true });
  };

  const canRemove = Boolean(edit?.file) || Boolean(existingUrl && !edit?.removed);

  return (
    <div className="runImages__item">
      <span className="runImages__itemLabel">
        {item.label}
        <em>{item.hint}</em>
      </span>

      <div className="runImages__row">
        <div
          className={`runImages__box runImages__box--${item.box}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          {shownUrl ? (
            <img
              className="runImages__img"
              src={shownUrl}
              alt={item.label}
              onLoad={(e) => setDims({ w: e.target.naturalWidth, h: e.target.naturalHeight })}
            />
          ) : (
            <span className="runImages__empty">
              <FaImage />
              <small>Choose</small>
            </span>
          )}
        </div>

        <div className="runImages__info">
          {dims && (
            <strong>
              {dims.w} x {dims.h}
            </strong>
          )}
          {edit?.file && (
            <>
              <span className="runImages__badge runImages__badge--new">New</span>
              <span>{formatSize(edit.file.size)}</span>
            </>
          )}
          {edit?.removed && !edit?.file && <em>Will be removed</em>}
        </div>
      </div>

      <div className="createEvent__uploadActions">
        <button type="button" className="createEvent__uploadActionBtn createEvent__uploadActionBtn--change" onClick={() => inputRef.current?.click()}>
          {shownUrl ? "Change" : "Choose"}
        </button>
        {canRemove && (
          <button type="button" className="createEvent__uploadActionBtn createEvent__uploadActionBtn--remove" onClick={remove}>
            Remove
          </button>
        )}
      </div>

      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pick} />
    </div>
  );
}

const SAMPLE_QR = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#eee"/><text x="50" y="55" font-size="18" text-anchor="middle" fill="#777">QR</text></svg>'
)}`;

// object URL for a newly picked file, else the saved picture ("" = default)
function useImageUrl(edit, existingUrl) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!edit?.file) {
      setUrl("");
      return undefined;
    }
    const next = URL.createObjectURL(edit.file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [edit?.file]);
  return url || (edit?.removed ? "" : existingUrl || "");
}

// The real guest pass with sample guest details and this event's pictures.
function PassPreview({ value, existing }) {
  const passLogo = useImageUrl(value.passLogo, existing.passLogo);

  const sample = {
    invitationId: "12345678",
    guestName: "Guest Name",
    companyName: "Company",
    mobileNumber: "98XXXXXX10",
    numberOfGuests: 2,
    references: [],
    qrImage: SAMPLE_QR,
    contact: {},
    event: { title: "Event", passLogo },
  };

  return <GuestPass previewData={sample} />;
}

// "View Pass" button: opens the pass preview in a popup.
function ViewPass({ value, existing }) {
  const [open, setOpen] = useState(false);

  // Esc closes the pass popup.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className="passModal__open" onClick={() => setOpen(true)}>
        View Pass
      </button>

      {open &&
        createPortal(
          <div className="passModal" onClick={() => setOpen(false)}>
            <div
              className="passModal__box"
              role="dialog"
              aria-modal="true"
              aria-label="Pass preview"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="passModal__head">
                <strong>Pass preview</strong>
                <button type="button" className="passModal__close" aria-label="Close" onClick={() => setOpen(false)}>
                  &times;
                </button>
              </div>
              <PassPreview value={value} existing={existing} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

// value    = { [key]: { file?: File, removed?: true } }   what the admin changed
// existing = { [key]: url }                                what the event already has (edit mode)
// onChange = (key, next | null)
export default function EventImagesSection({ value = {}, existing = {}, onChange }) {
  return (
    <div className="runImages" style={{ display: "flex", flexDirection: "column" }}>
      <p className="runImages__note">
        Only the logos can be changed, both are optional. Anything you leave empty uses the default look. Max {MAX_MB} MB each.
      </p>

      {GROUPS.map((group) => (
        <div className="runImages__group" key={group.title}>
          <div className="runImages__groupHead">
            <strong>{group.title}</strong>
            <span>{group.sub}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
          <div className="runImages__items" style={{ flex: "1 1 220px", minWidth: 0 }}>
            {group.items.map((item) => (
              <ImageItem
                key={item.key}
                item={item}
                edit={value[item.key]}
                existingUrl={existing[item.key]}
                onChange={onChange}
              />
            ))}
          </div>
          {group.title === "Guest pass" && <ViewPass value={value} existing={existing} />}
          </div>
        </div>
      ))}
    </div>
  );
}