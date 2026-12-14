import { useEffect, useRef, useState } from "react";
import { FaImage } from "react-icons/fa";

import { showError } from "../utilits/toast";

// The 4 optional pictures of an event (Create / Edit Event, tab 2). The key names are the
// field names the backend reads (event.service.js -> EVENT_IMAGE_KEYS) and the keys of
// event.eventImages.
export const EVENT_IMAGE_KEYS = ["passBgDesktop", "passBgMobile", "passLogo", "rsvpLogo"];

const MAX_MB = 5; // same limit as the backend upload middleware

const GROUPS = [
  {
    title: "Guest pass",
    sub: "The pass page every guest opens.",
    items: [
      { key: "passBgDesktop", label: "Background - desktop", hint: "Wide, e.g. 1920 x 1080", box: "wide" },
      { key: "passBgMobile", label: "Background - mobile", hint: "Tall, e.g. 1080 x 1920", box: "tall" },
      { key: "passLogo", label: "Pass logo", hint: "Shown at the top of the pass", box: "logo" },
    ],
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

// value    = { [key]: { file?: File, removed?: true } }   what the admin changed
// existing = { [key]: url }                                what the event already has (edit mode)
// onChange = (key, next | null)
export default function EventImagesSection({ value = {}, existing = {}, onChange }) {
  return (
    <div className="runImages" style={{ display: "flex", flexDirection: "column" }}>
      <p className="runImages__note">
        All pictures are optional. Anything you leave empty uses the default look. Max {MAX_MB} MB each.
      </p>

      {GROUPS.map((group) => (
        <div className="runImages__group" key={group.title}>
          <div className="runImages__groupHead">
            <strong>{group.title}</strong>
            <span>{group.sub}</span>
          </div>
          <div className="runImages__items">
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
        </div>
      ))}
    </div>
  );
}