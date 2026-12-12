import { Link } from "react-router-dom";
import { useCallback, useEffect, useState } from "react";
import { FaPaperPlane, FaEye, FaTimes } from "react-icons/fa";

import CommonListLayout from "../Components/CommonListLayout";
import CommonPageHeader from "../Components/CommonPageHeader";

import {
  listInviteQrApi,
  sendInviteQrApi,
  resetStuckInviteQrApi,
  previewInviteQrApi,
} from "../services/inviteQrService";
import { confirmDialog } from "../utilits/appSwal";
import { getErrorText } from "../utilits/apiError";
import { showError, showSuccess } from "../utilits/toast";
import { formatDateTime } from "../utilits/dateFormat";

import "../assets/CSS/ContactList.css";
import "../assets/CSS/CreateCompanyCategoryModal.css";
import "../assets/CSS/InviteQrCards.css";

const LIMIT = 25;
const TABS = [
  { value: "", label: "All", key: "all" },
  { value: "pending", label: "Pending", key: "pending" },
  { value: "sending", label: "Sending", key: "sending" },
  { value: "sent", label: "Sent", key: "sent" },
  { value: "failed", label: "Failed", key: "failed" },
  { value: "scanned", label: "Entered", key: "scanned" },
];

const badgeOf = (g) => {
  if (g.scannedAt) return { cls: "scanned", label: "Entered" };
  const label = { pending: "Pending", sending: "Sending", sent: "Sent", failed: "Failed" }[g.status] || g.status;
  return { cls: g.status, label };
};

export default function InviteQrCards() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({});
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await listInviteQrApi({ page, limit: LIMIT, search, status });
      setItems(res.data.items);
      setTotal(res.data.total);
      setCounts(res.data.counts || {});
    } catch (err) {
      showError(getErrorText(err, "Failed to load guests"));
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  // while cards are being sent, refresh every 3 seconds
  useEffect(() => {
    if (!counts.sending) return undefined;
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [counts.sending, load]);

  const pageIds = items.map((g) => g._id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () =>
    setSelected((s) => (allSelected ? s.filter((id) => !pageIds.includes(id)) : [...new Set([...s, ...pageIds])]));

  const send = async (body, label) => {
    const ok = await confirmDialog({
      title: label,
      text: "The invitation card with the guest's name and their own unique QR will be sent on WhatsApp.",
      points: [
        { icon: "🔳", text: "Every guest gets a different QR (shown under the card)." },
        { icon: "🔁", text: "Guests who already got a QR card are skipped, unless you re-send them." },
      ],
      confirmText: "Yes, send",
    });
    if (!ok) return;

    try {
      setSending(true);
      const res = await sendInviteQrApi(body);
      showSuccess(res.message);
      setSelected([]);
      load();
    } catch (err) {
      showError(getErrorText(err, "Failed to start sending"));
    } finally {
      setSending(false);
    }
  };

  const openPreview = async () => {
    try {
      const blob = await previewInviteQrApi("Guest Name");
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (err) {
      showError(getErrorText(err, "Could not create the preview"));
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
  };

  const resetStuck = async () => {
    try {
      await resetStuckInviteQrApi();
      load();
    } catch (err) {
      showError(getErrorText(err, "Failed"));
    }
  };

  const pages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <CommonListLayout
      pageClassName="contactPage"
      headerTitle="Invitation QR Cards"
      outsideMainArea={
        previewUrl && (
          <div className="companyCategoryModalOverlay" onClick={closePreview}>
            <div className="createCompanyCategoryModal" onClick={(e) => e.stopPropagation()}>
              <div className="modalHeader">
                <h2 className="modalTitle">Sample card with QR</h2>
                <button type="button" className="closeIconButton" onClick={closePreview} aria-label="Close">
                  <FaTimes />
                </button>
              </div>
              <img className="iqr__previewImg" src={previewUrl} alt="Invitation card with QR" />
              <p className="iqr__note">This QR is only a sample. Every guest gets their own QR.</p>
            </div>
          </div>
        )
      }
    >
      <CommonPageHeader
        containerClassName="contactPage__topRow"
        title="Invitation QR Cards"
        titleClassName="contactPage__pageTitle"
        titleStyle={{ textAlign: "start", display: "block" }}
        breadcrumb={
          <div className="contactPage__breadcrumb">
            <Link to="/dashboard" className="appBreadcrumbLink">Dashboard</Link>
            <span>-</span>
            <span className="contactPage__breadcrumbActive">Invitation QR Cards</span>
          </div>
        }
        actions={
          <div className="contactPage__headerActions">
            <button type="button" className="contactPage__createButton" onClick={openPreview}>
              <FaEye /> Preview Card
            </button>
            <button
              type="button"
              className="contactPage__createButton"
              disabled={sending}
              onClick={() => send({ all: true }, "Send QR card to all pending guests?")}
            >
              <FaPaperPlane /> Send to All Pending
            </button>
          </div>
        }
      />

      <div className="contactPage__tableCard appCard">
        <p className="iqr__note">
          Guests come from the <Link to="/invite-cards">Invitation Cards</Link> list. The card design is the same;
          here every guest also gets a unique QR under the card for entry.
        </p>

        <div className="iqr__tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`iqr__tab ${status === t.value ? "iqr__tab--active" : ""}`}
              onClick={() => {
                setStatus(t.value);
                setPage(1);
              }}
            >
              {t.label} ({counts[t.key] ?? 0})
            </button>
          ))}
        </div>

        <div className="iqr__toolbar">
          <input
            className="iqr__search"
            placeholder="Search name or mobile"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          {selected.length > 0 && (
            <>
              <button
                type="button"
                className="contactPage__createButton"
                disabled={sending}
                onClick={() => send({ ids: selected }, `Send QR card to ${selected.length} selected?`)}
              >
                <FaPaperPlane /> Send ({selected.length})
              </button>
              <button
                type="button"
                className="contactPage__createButton"
                disabled={sending}
                onClick={() =>
                  send({ ids: selected, includeSent: true }, `Re-send QR card to ${selected.length} selected?`)
                }
              >
                Re-send
              </button>
            </>
          )}
          {counts.sending > 0 && (
            <button type="button" className="iqr__tab" onClick={resetStuck}>
              Reset stuck "Sending"
            </button>
          )}
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="iqr__table">
            <thead>
              <tr>
                <th><input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" /></th>
                <th>Name</th>
                <th>Mobile</th>
                <th>QR ID</th>
                <th>Status</th>
                <th>Sent at</th>
              </tr>
            </thead>
            <tbody>
              {items.map((g) => {
                const b = badgeOf(g);
                return (
                  <tr key={g._id}>
                    <td><input type="checkbox" checked={selected.includes(g._id)} onChange={() => toggle(g._id)} /></td>
                    <td>{g.name}</td>
                    <td>{g.mobileNumber}</td>
                    <td className="iqr__qrValue">{g.qrValue || "-"}</td>
                    <td>
                      <span className={`iqr__badge iqr__badge--${b.cls}`}>{b.label}</span>
                      {g.status === "failed" && g.error && <span className="iqr__error">{g.error}</span>}
                    </td>
                    <td>{g.sentAt ? formatDateTime(g.sentAt) : "-"}</td>
                  </tr>
                );
              })}
              {!items.length && (
                <tr>
                  <td colSpan={6}>{loading ? "Loading..." : "No guests found."}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="iqr__pager">
          <span>{total} guests</span>
          <button type="button" className="iqr__tab" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Prev
          </button>
          <span>{page} / {pages}</span>
          <button type="button" className="iqr__tab" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      </div>
    </CommonListLayout>
  );
}
