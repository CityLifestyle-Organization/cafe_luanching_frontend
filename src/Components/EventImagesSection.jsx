import { useEffect, useRef, useState } from "react";
import { FaImage } from "react-icons/fa";

import GuestPass from "./GuestPass";
import PassDesign, { DEFAULT_QR_BOX, PASS_FIELDS, fieldBox } from "./PassDesign";
import { detectPass } from "./detectPass";
import { showError } from "../utilits/toast";

// The 4 optional pictures of an event (Create / Edit Event, tab 2). The key names are the
// field names the backend reads (event.service.js -> EVENT_IMAGE_KEYS) and the keys of
// event.eventImages.
export const EVENT_IMAGE_KEYS = ["passBgDesktop", "passBgMobile", "passLogo", "rsvpLogo", "passDesign"];

const MAX_MB = 5; // same limit as the backend upload middleware

const GROUPS = [
  {
    title: "Ready-made pass",
    sub: "Upload your finished pass. Every guest sees this picture with their own name, details and QR on it.",
    items: [{ key: "passDesign", label: "Pass picture", hint: "Tall, e.g. 1080 x 1920", box: "tall" }],
  },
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

const SAMPLE_INFO = {
  guestName: "Guest Name",
  companyName: "Company",
  mobileNumber: "98XXXXXX10",
  numberOfGuests: 2,
  references: ["Reference"],
  invitationId: "12345678",
};

// The real guest pass with sample guest details and this event's pictures.
function PassPreview({ value, existing }) {
  const [view, setView] = useState("mobile");
  const desktop = useImageUrl(value.passBgDesktop, existing.passBgDesktop);
  const mobile = useImageUrl(value.passBgMobile, existing.passBgMobile);
  const passLogo = useImageUrl(value.passLogo, existing.passLogo);
  const background = view === "mobile" ? mobile : desktop;

  const sample = {
    invitationId: "12345678",
    guestName: "Guest Name",
    companyName: "Company",
    mobileNumber: "98XXXXXX10",
    numberOfGuests: 2,
    references: [],
    qrImage: SAMPLE_QR,
    contact: {},
    event: { title: "Event", passBgDesktop: background, passBgMobile: background, passLogo },
  };

  return (
    <div style={{ flex: "0 0 auto", width: view === "mobile" ? 220 : 300, maxWidth: "100%" }}>
      <strong>Pass preview</strong>
      <div style={{ display: "flex", gap: 8, margin: "8px 0" }}>
        {["mobile", "desktop"].map((name) => (
          <button
            key={name}
            type="button"
            className="createEvent__uploadActionBtn createEvent__uploadActionBtn--change"
            aria-pressed={view === name}
            style={{ opacity: view === name ? 1 : 0.5 }}
            onClick={() => setView(name)}
          >
            {name === "mobile" ? "Mobile" : "Desktop"}
          </button>
        ))}
      </div>
      <GuestPass previewData={sample} />
    </div>
  );
}

// Pick an item, tap the picture to place it. Everything else on the picture stays as it is.
function DesignPreview({ value, existing, box, onChange, fields, onFieldsChange }) {
  const [target, setTarget] = useState("name");
  const image = useImageUrl(value.passDesign, existing.passDesign);
  const file = value.passDesign?.file;
  const [status, setStatus] = useState("");

  // a newly picked pass is read once: labels, sample values and sample QR
  useEffect(() => {
    if (!file) {
      setStatus("");
      return undefined;
    }
    let cancelled = false;
    const url = URL.createObjectURL(file);
    setStatus("Reading the pass, please wait before saving...");
    detectPass(url)
      .then((found) => {
        if (cancelled) return;
        [...PASS_FIELDS.map(({ key }) => key), "save", "share"].forEach((key) => onFieldsChange(key, found.fields[key]));
        if (found.qr) onChange(found.qr);
        const missing = PASS_FIELDS.filter(({ key }) => !found.fields[key].show).map(({ label }) => label);
        if (!found.qr) missing.push("QR code");
        setStatus(missing.length ? `Not found on this pass: ${missing.join(", ")}` : "All fields and the QR were found.");
      })
      .catch(() => !cancelled && setStatus("Could not read the pass. Place the fields by hand below."))
      .finally(() => URL.revokeObjectURL(url));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  if (!image) return null;

  const isQr = target === "qr";
  const item = isQr ? { ...DEFAULT_QR_BOX, ...box } : fieldBox(fields, target);
  const change = (patch) => (isQr ? onChange(patch) : onFieldsChange(target, patch));
  const nudge = (axis, step) => change({ [axis]: Math.round(Math.min(100, Math.max(0, item[axis] + step)) * 10) / 10 });

  const slider = (label, prop, min, max, step = 1) => (
    <label style={{ display: "block", marginTop: 8 }}>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={item[prop]}
        onChange={(e) => change({ [prop]: Number(e.target.value) })}
        style={{ width: "100%" }}
      />
    </label>
  );

  return (
    <div style={{ flex: "1 1 280px", maxWidth: 360 }}>
      <strong>Pass preview</strong>
      {status && <p role="status" style={{ margin: "4px 0" }}>{status}</p>}
      <details>
        <summary>Adjust by hand (only if something is wrong)</summary>
      <select className="form-select" style={{ margin: "8px 0" }} value={target} onChange={(e) => setTarget(e.target.value)}>
        {PASS_FIELDS.map(({ key, label }) => (
          <option key={key} value={key}>{label}</option>
        ))}
        <option value="qr">QR code</option>
      </select>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 8 }}>
        {[["\u2190", "x", -0.3, "Move left"], ["\u2192", "x", 0.3, "Move right"], ["\u2191", "y", -0.2, "Move up"], ["\u2193", "y", 0.2, "Move down"]].map(
          ([arrow, axis, step, title]) => (
            <button key={title} type="button" className="btn btn-sm btn-light" title={title} aria-label={title} onClick={() => nudge(axis, step)}>
              {arrow}
            </button>
          )
        )}
        {!isQr && (
          <label>
            <input type="checkbox" checked={item.show} onChange={(e) => change({ show: e.target.checked })} /> Show
          </label>
        )}
      </div>

      </details>

      <PassDesign
        image={image}
        qr={SAMPLE_QR}
        box={box}
        fields={fields}
        info={SAMPLE_INFO}
        selected={target}
        onPick={change}
      />

      <details>
        <summary>Size and colour</summary>
      {isQr ? (
        slider("QR size", "size", 15, 80)
      ) : (
        <>
          {slider("Text size", "size", 1.5, 10, 0.1)}
          {slider("Field width", "w", 5, 100)}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginTop: 8 }}>
            <label>
              Text <input type="color" value={item.color} onChange={(e) => change({ color: e.target.value })} />
            </label>
            <label>
              <input type="checkbox" checked={Boolean(item.bg)} onChange={(e) => change({ bg: e.target.checked ? "#ffffff" : "" })} /> Hide old text
            </label>
            {item.bg && (
              <input type="color" aria-label="Cover colour" value={item.bg} onChange={(e) => change({ bg: e.target.value })} />
            )}
            <select aria-label="Text alignment" value={item.align} onChange={(e) => change({ align: e.target.value })}>
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>
        </>
      )}
      </details>
    </div>
  );
}

// value    = { [key]: { file?: File, removed?: true } }   what the admin changed
// existing = { [key]: url }                                what the event already has (edit mode)
// onChange = (key, next | null)
export default function EventImagesSection({ value = {}, existing = {}, onChange, qrBox, onQrBoxChange, passFields, onPassFieldsChange }) {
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
          {group.title === "Guest pass" && <PassPreview value={value} existing={existing} />}
          {group.title === "Ready-made pass" && (
            <DesignPreview value={value} existing={existing} box={qrBox}
              onChange={onQrBoxChange}
              fields={passFields}
              onFieldsChange={onPassFieldsChange}
            />
          )}
          </div>
        </div>
      ))}
    </div>
  );
}