import { useEffect } from "react";
import { createPortal } from "react-dom";
import "../assets/CSS/PhotoLightbox.css";

// Big photo on a dark background. Closes on click, the X button or Esc.
export default function PhotoLightbox({ src, name, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  if (!src) return null;

  return createPortal(
    <div className="photoLightbox" role="dialog" aria-modal="true" aria-label={name || "Photo"} onClick={onClose}>
      <button type="button" className="photoLightbox__close" aria-label="Close" onClick={onClose}>
        &times;
      </button>
      <img className="photoLightbox__img" src={src} alt={name || "Photo"} onClick={(e) => e.stopPropagation()} />
      {name && <div className="photoLightbox__name" onClick={(e) => e.stopPropagation()}>{name}</div>}
    </div>,
    document.body
  );
}
