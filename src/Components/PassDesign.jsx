// A ready-made pass picture with the guest's own QR placed on it.
// box = { x, y, size }: centre of the QR and its width, in % of the picture.
export const DEFAULT_QR_BOX = { x: 50, y: 70, size: 40 };

export const DEFAULT_INFO_BOX = { x: 50, y: 40, size: 80 };

// info = the pass data (guest name, company, mobile, allowed entry)
export default function PassDesign({ image, qr, box, info, infoBox, faded = false, onPick }) {
  const details = { ...DEFAULT_INFO_BOX, ...infoBox };
  const rows = [
    ["Guest Name", info?.guestName],
    ["Company/ Brand", info?.companyName?.trim() || "-"],
    ["Mobile", info?.mobileNumber],
    ["Allowed Entry", info?.numberOfGuests],
  ];
  const { x, y, size } = { ...DEFAULT_QR_BOX, ...box };

  // admin only: tap the picture to move the QR there
  const pick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onPick({
      x: Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10,
      y: Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10,
    });
  };

  return (
    <div style={{ position: "relative", width: "100%", containerType: "inline-size", cursor: onPick ? "crosshair" : "default" }} onClick={onPick ? pick : undefined}>
      <img src={image} alt="Event pass" style={{ display: "block", width: "100%" }} />
      <div
        style={{
          position: "absolute",
          left: `${details.x}%`,
          top: `${details.y}%`,
          width: `${details.size}%`,
          transform: "translate(-50%, -50%)",
          boxSizing: "border-box",
          padding: "0.4em 0.9em",
          borderRadius: "0.8em",
          background: "#fff",
          color: "#16193a",
          fontSize: `${details.size * 0.042}cqw`,
          lineHeight: 1.4,
        }}
      >
        {rows.map(([label, text]) => (
          <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: "1em", padding: "0.3em 0" }}>
            <span style={{ color: "#6b6f85", whiteSpace: "nowrap" }}>{label}</span>
            <strong style={{ textAlign: "right", overflowWrap: "anywhere" }}>{text}</strong>
          </div>
        ))}
      </div>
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
        }}
      />
    </div>
  );
}
