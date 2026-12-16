import { useEffect, useMemo, useState } from "react";
import "../assets/CSS/ContactAvatar.css";
import { getInstagramUrl } from "../utilits/instagram";
import { imageUrlCandidates } from "../utilits/imageUrl";
import PhotoLightbox from "./PhotoLightbox";

// Round profile photo, or the person's first letter when no photo was
// uploaded. Shared by the Contact List table and the Contact Details modal.
// zoom = true -> clicking the photo opens it big (only when a photo loaded).
export function ContactAvatar({ src, name, size = 36, zoom = false }) {
  const initial = String(name || "?").trim().charAt(0).toUpperCase() || "?";

  // Tries the corrected URL first, then the saved one. If none loads (file
  // missing / wrong host) the first letter is shown instead of a broken image.
  const candidates = useMemo(() => imageUrlCandidates(src), [src]);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => setAttempt(0), [candidates]);
  const current = candidates[attempt];
  const canZoom = zoom && Boolean(current);

  return (
    <>
      <span
        className={`contactAvatar${canZoom ? " contactAvatar--zoom" : ""}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
        onClick={
          canZoom
            ? (e) => {
                e.stopPropagation();
                setOpen(true);
              }
            : undefined
        }
        title={canZoom ? "Click to view photo" : undefined}
      >
        {current ? (
          <img
            src={current}
            alt={name || "Profile"}
            onError={() => setAttempt((n) => n + 1)}
          />
        ) : (
          initial
        )}
      </span>
      {open && <PhotoLightbox src={current} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

// "@username" linking to the Instagram profile, or "-" when empty.
export function InstagramLink({ id }) {
  if (!id) return "-";

  return (
    <a
      className="contactInstagramLink"
      href={getInstagramUrl(id)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      @{id}
    </a>
  );
}

// Avatar + name side by side (table cells).
export function ContactPerson({ name, image, size = 34, zoom = false }) {
  if (!name) return "-";

  return (
    <span className="contactPerson">
      <ContactAvatar src={image} name={name} size={size} zoom={zoom} />
      <span className="contactPersonName">{name}</span>
    </span>
  );
}
