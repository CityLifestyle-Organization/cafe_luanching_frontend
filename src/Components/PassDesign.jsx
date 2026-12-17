// A ready-made pass picture. The picture stays exactly as uploaded; only the guest's
// own values and QR are written on top of it, each at the place the admin chose.
// x, y = centre in % of the picture. w = width, size = text size, both in % of its width.
// bg = colour that hides any sample text under the value ("" = no cover).
export const DEFAULT_QR_BOX = { x: 50, y: 70, size: 40 };

const row = (y) => ({ x: 70, y, w: 40, size: 3.4, color: "#16193a", bg: "#ffffff", align: "right", show: true });

export const PASS_FIELDS = [
  { key: "name", label: "Name", get: (d) => d?.guestName },
  { key: "company", label: "Company / Brand", get: (d) => d?.companyName?.trim() },
  { key: "mobile", label: "Mobile", get: (d) => d?.mobileNumber },
  { key: "entry", label: "Allowed Entry", get: (d) => d?.numberOfGuests },
  { key: "ref", label: "Ref (Invited By)", get: (d) => d?.references?.join(", ") },
  { key: "code", label: "Booking Code", get: (d) => d?.invitationId },
];

export const DEFAULT_PASS_FIELDS = {
  name: row(36),
  company: row(40),
  mobile: row(44),
  entry: row(48),
  ref: row(52),
  code: { ...row(82), x: 50, align: "center", size: 4.5 },
};

export const fieldBox = (fields, key) => ({ ...DEFAULT_PASS_FIELDS[key], ...fields?.[key] });

export default function PassDesign({ image, qr, box, info, fields, faded = false, selected = "", onPick, onSave, onShare }) {
  const { x, y, size } = { ...DEFAULT_QR_BOX, ...box };

  // admin only: tap the picture to move the chosen item there
  const pick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onPick({
      x: Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10,
      y: Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10,
    });
  };

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        containerType: "inline-size",
        cursor: onPick ? "crosshair" : "default",
        WebkitPrintColorAdjust: "exact",
        printColorAdjust: "exact",
      }}
      onClick={onPick ? pick : undefined}
    >
      <img src={image} alt="Event pass" style={{ display: "block", width: "100%" }} />

      {PASS_FIELDS.map(({ key, get }) => {
        const f = fieldBox(fields, key);
        if (!f.show) return null;
        const value = get(info);
        const text = value || value === 0 ? `${f.prefix || ""}${value}` : "-";
        // long values get a slightly smaller size before they wrap
        const fontSize = Math.max(f.size * 0.7, Math.min(f.size, f.w / (text.length * 0.56)));
        return (
          <div
            key={key}
            style={{
              position: "absolute",
              left: `${f.x}%`,
              top: `${f.y}%`,
              width: `${f.w}%`,
              transform: "translate(-50%, -50%)",
              fontSize: `${fontSize}cqw`,
              fontFamily: "Inter, system-ui, sans-serif",
              fontWeight: key === "code" ? 400 : 600,
              lineHeight: key === "code" ? 1.1 : 1.3,
              textAlign: f.align,
              color: f.color,
              background: f.bg || "transparent",
              overflowWrap: "anywhere",
              outline: selected === key ? "1px dashed #f07d1a" : "none",
            }}
          >
            {text}
          </div>
        );
      })}

      {/* clickable areas over the buttons that are part of the picture */}
      {[["save", "Save or print pass", onSave], ["share", "Share pass link", onShare]].map(([key, label, action]) => {
        const f = fields?.[key];
        if (!f?.show || !action) return null;
        return (
          <button
            key={key}
            type="button"
            aria-label={label}
            title={label}
            onClick={action}
            style={{
              position: "absolute",
              left: `${f.x}%`,
              top: `${f.y}%`,
              width: `${f.w}%`,
              height: `${f.h}cqw`,
              transform: "translate(-50%, -50%)",
              background: "transparent",
              border: 0,
              cursor: "pointer",
            }}
          />
        );
      })}

      <img
        src={qr}
        alt="Entry QR code"
        style={{
          position: "absolute",
          left: `${x}%`,
          top: `${y}%`,
          width: `${size}%`,
          transform: "translate(-50%, -50%)",
          background: "#fff",
          padding: "1.5%",
          boxSizing: "border-box",
          opacity: faded ? 0.2 : 1,
          outline: selected === "qr" ? "1px dashed #f07d1a" : "none",
        }}
      />
    </div>
  );
}
