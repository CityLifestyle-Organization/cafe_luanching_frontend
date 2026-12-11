import { Link, useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  FaSearch,
  FaPlus,
  FaChevronDown,
  FaSort,
  FaSortUp,
  FaSortDown,
  FaWhatsapp,
  FaCheck,
  FaGift,
  FaTimes,
  FaClock,
  FaFileCsv,
  FaBell,
} from "react-icons/fa";

import CommonListLayout from "../Components/CommonListLayout";
import CommonPageHeader from "../Components/CommonPageHeader";
import CommonSearch from "../Components/CommonSearch";
import CommonSelect from "../Components/CommonSelect";
import CommonTable from "../Components/CommonTable";
import CommonEmptyState from "../Components/CommonEmptyState";
import CommonPagination from "../Components/CommonPagination";
import DeleteUserModal from "../Components/DeleteUserModal";
import CreateContactModal from "../Components/CreateContactModal";
import ContactDetailsModal from "../Components/ContactDetailsModal";
import CommonExportButton from "../Components/CommonExportButton";
import SendPassModal from "../Components/SendPassModal";
import ImportContactsModal from "../Components/ImportContactsModal";
import { useGlobalEvent } from "../context/EventContext";
import MultiSelect from "../Components/MultiSelect";
import { ContactPerson, InstagramLink } from "../Components/ContactAvatar";

import {
  getAllContacts,
  getUniqueReferences,
  getUniqueAreas,
  getReferenceSummary,
  deleteContact,
  exportContacts,
  bulkUpdateContactStatus,
} from "../redux/contact/contactThunk";
import { clearContactState } from "../redux/contact/contactSlice";
import { getAllCompanyCategories } from "../redux/companyCategory/companyCategoryThunk";

import { showError, showSuccess } from "../utilits/toast";
import {
  resendContactPassApi,
  deleteContactBookingApi,
  cancelContactPassApi,
  updateContactHamperApi,
  sendContactReminderApi,
  sendContactInvitationCardApi,
  getAllContactsApi,
} from "../services/contactService";
import MergeMemberModal from "../Components/MergeMemberModal";
import BlockedBadge from "../Components/BlockedBadge";
import DuplicateTab from "../Components/DuplicateTab";
import { confirmDialog, noticeDialog } from "../utilits/appSwal";
import { removeBlockApi } from "../services/blocklistService";
import { confirmBlockedContacts } from "../utilits/blockedConfirm";
import "../assets/CSS/ContactList.css";
import useClickOutside from "../hooks/useClickOutside";
import useActionMenuRoom from "../hooks/useActionMenuRoom";

// Options for the "rows per page" select. Lives in the page (not inside
// CommonSelect) since CommonSelect must never hardcode page-specific
// options — same as ROWS_PER_PAGE_OPTIONS in Pages/User.jsx.
//
// "All" shows every matching guest on ONE page (no page buttons), so Select
// All ticks every guest of the filter. It is sent to the backend as a very
// large limit, which is larger than any real guest list.
const ALL_ROWS = 100000;

const ROWS_PER_PAGE_OPTIONS = [
  ...[5, 10, 20, 50, 100].map((n) => ({
    value: n,
    label: String(n),
  })),
  { value: ALL_ROWS, label: "All" },
];

// The Company Category filter needs the full category list in one go, not
// a paginated slice — the backend's get-all-categories endpoint is
// paginated (default limit 10), so a high explicit limit is passed here.
// This is only the filter dropdown's data source; Company Category
// management UI is a separate step.
const CATEGORY_FILTER_FETCH_LIMIT = 100;

// Only these fields are sortable server-side (see SORTABLE_FIELDS in
// services/contact.service.js). Columns outside this list render a plain,
// non-interactive header rather than a sort affordance that the API would
// silently ignore and fall back to `createdAt` for.
// Approval filter tabs. "" = all contacts.
const STATUS_TABS = [
  { value: "", label: "All", countKey: "all" },
  { value: "pending", label: "Pending", countKey: "pending" },
  { value: "approved", label: "Approved", countKey: "approved" },
  { value: "hamper", label: "Hamper", countKey: "hamper" },
  { value: "rejected", label: "Rejected", countKey: "rejected" },
  // Guests whose pass was cancelled (also counted under Rejected).
  { value: "passCancelled", label: "Pass Cancelled", countKey: "passCancelled" },
  // Form submissions whose WhatsApp number is already in the Guest List.
  { value: "duplicate", label: "Duplicate", countKey: "duplicate" },
  // Guests whose number is on the Block List.
  { value: "blocked", label: "Blocked", countKey: "blocked" },
];

// Inside the Hamper tab: every guest in the hamper, or only sent / not sent.
const HAMPER_TABS = [
  { value: "", label: "All", countKey: "hamper", tone: "all" },
  { value: "pending", label: "Not Sent", countKey: "hamperPending", tone: "pending" },
  { value: "sent", label: "Sent", countKey: "hamperSent", tone: "approved" },
];

// Wording of the permission popup for each Hamper action.
const HAMPER_CONFIRM = {
  add: {
    title: "Add to Hamper",
    text: (one) => `${one ? "This guest" : "These guests"} will appear in the Hamper tab.`,
    confirmText: "Yes, Add to Hamper",
    tone: "info",
  },
  sent: {
    title: "Mark Hamper Sent",
    text: (one) => `The hamper will be marked as sent to ${one ? "this guest" : "these guests"}.`,
    confirmText: "Yes, Mark Sent",
    tone: "info",
  },
  notSent: {
    title: "Mark Hamper Not Sent",
    text: (one) => `The hamper will be marked as NOT sent to ${one ? "this guest" : "these guests"}.`,
    confirmText: "Yes, Mark Not Sent",
    tone: "warning",
  },
  remove: {
    title: "Remove from Hamper",
    text: (one) => `${one ? "This guest" : "These guests"} will be removed from the Hamper tab.`,
    confirmText: "Yes, Remove",
    tone: "danger",
  },
};

const STATUS_LABELS = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  blocked: "Blocked",
};

// Contacts created before approval existed have no approvalStatus -> approved.
const getApprovalStatus = (contact) => contact?.approvalStatus || "approved";

const RSVP_FILTER_OPTIONS = [
  { value: "yes", label: "Attending (Yes)" },
  { value: "no", label: "Not attending (No)" },
  { value: "none", label: "No response" },
  { value: "notSent", label: "Reminder not sent" },
];

const SORTABLE_COLUMNS = ["fullName", "whatsappNumber", "companyName", "designation", "area"];

export default function ContactList() {
  const dispatch = useDispatch();

  const {
    contacts,
    loading,
    listError: error,
    total,
    totalPages,
    limit,
    uniqueReferences,
    uniqueReferencesLoading,
    uniqueAreas,
    uniqueAreasLoading,
    referenceSummary,
    exportLoading,
    statusCounts,
  } = useSelector((state) => state.contact);

  const { companyCategories } = useSelector((state) => state.companyCategory);

  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // searchTerm tracks the raw input value; search is the debounced value
  // actually sent to the API — same pattern as User.jsx/Event.jsx.
  const [searchTerm, setSearchTerm] = useState("");
  const [search, setSearch] = useState("");

  // Filters. Empty string = "no filter", which is why both are omitted
  // from the request params below rather than sent as "".
  const [categoryFilter, setCategoryFilter] = useState("");
  // Several references can be ticked; a guest matches when it has ANY of them.
  const [referenceFilter, setReferenceFilter] = useState([]);
  // Same for areas: several can be ticked, a guest matches when its area is ANY of them.
  const [areaFilter, setAreaFilter] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [hamperFilter, setHamperFilter] = useState(""); // "" | "pending" | "sent" (Hamper tab only)

  // Edition (event) the guests were moved into from Contact Book. Can be
  // preset with /gust-list?edition=<eventId>.
  // The Guest List always shows ONE event: the one picked in the header
  // dropdown. /gust-list?edition=<eventId> (from Move to Guest List) picks it.
  const [searchParams] = useSearchParams();
  const { effectiveEventId: editionFilter, setSelectedEventId } = useGlobalEvent();
  useEffect(() => {
    const fromLink = searchParams.get("edition");
    if (fromLink) setSelectedEventId(fromLink);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Checkbox selection (id -> contact). Kept across pages so many contacts
  // can be approved / rejected / sent a pass in one go.
  const [selected, setSelected] = useState({});
  const [statusBusy, setStatusBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Contacts the "Send Pass" modal is open for (null = closed).
  const [passContacts, setPassContacts] = useState(null);

  // CSV import modal.
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Sorting. Defaults mirror the backend's own defaults so the first
  // render and the API agree without sending redundant params.
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");

  // Tracks which row's Action dropdown is currently open.
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  // Guest whose Merge & Sync popup is open.
  const [mergeContact, setMergeContact] = useState(null);
  // Contact whose pass is currently being re-sent (disables its menu item).
  const [resendBusyId, setResendBusyId] = useState(null);

  // Attendance reminder (Yes / No WhatsApp message)
  const [reminderBusy, setReminderBusy] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [rsvpFilter, setRsvpFilter] = useState("");

  // Delete modal state.
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteContactId, setDeleteContactId] = useState(null);
  const [deleteContactName, setDeleteContactName] = useState("");

  // Create/Edit modal state — a single modal instance handles both modes
  // (see CreateContactModal's own isEditMode prop), same pattern as
  // CreateUserModal.jsx.
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [formModalMode, setFormModalMode] = useState("create");
  const [selectedContact, setSelectedContact] = useState(null);

  // View modal state.
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [viewContact, setViewContact] = useState(null);

  const effectiveLimit = limit || rowsPerPage;
  const startIndex = total === 0 ? 0 : (currentPage - 1) * effectiveLimit;
  const endIndex = Math.min(currentPage * effectiveLimit, total);
  const resolvedTotalPages = totalPages || 1;

  // Debounce the search input before it affects the API call / page reset.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchTerm);
      setCurrentPage(1);
    }, 500);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Fetch contacts. Filters are only included when actually set, so an
  // unset filter never reaches the backend as an empty string (which
  // getAllContacts would have to defensively ignore anyway).
  useEffect(() => {
    const params = {
      page: currentPage,
      limit: rowsPerPage,
      search,
      sortBy,
      sortOrder,
    };

    if (categoryFilter) params.companyCategory = categoryFilter;
    if (referenceFilter.length) params.reference = referenceFilter;
    if (areaFilter.length) params.area = areaFilter;
    if (statusFilter === "passCancelled") params.passStatus = "cancelled";
    else if (statusFilter === "blocked") params.blocked = "true";
    else if (statusFilter && statusFilter !== "duplicate" && statusFilter !== "hamper") params.approvalStatus = statusFilter;
    if (statusFilter === "hamper") params.hamper = hamperFilter || "all";
    if (editionFilter) params.editionEventId = editionFilter;
    if (rsvpFilter) params.rsvpStatus = rsvpFilter;

    dispatch(getAllContacts(params));
  }, [
    dispatch,
    currentPage,
    rowsPerPage,
    search,
    sortBy,
    sortOrder,
    categoryFilter,
    referenceFilter,
    areaFilter,
    statusFilter,
    hamperFilter,
    editionFilter,
    rsvpFilter,
    refreshKey,
  ]);

  // Filter dropdown data. Both are fetched once on mount — neither depends
  // on the list's own page/search state, so refetching them on every list
  // change would only add requests without changing the options.
  useEffect(() => {
    dispatch(getUniqueReferences({}));
    dispatch(
      getAllCompanyCategories({ page: 1, limit: CATEGORY_FILTER_FETCH_LIMIT })
    );
  }, [dispatch]);

  // Reference -> contact-names grouping data, used to enrich each
  // contact's own Reference chips below (see referenceContactsByKey /
  // contactTableColumns' "references" column) so a reference shared by
  // multiple contacts shows every contact name that holds it, right
  // inside the existing Contact List table — no separate section.
  // Fetched once on mount for the same reason as the filter dropdown
  // data above — it reflects every active contact, not just the current
  // page/search/filter selection.
  useEffect(() => {
    dispatch(getReferenceSummary());
  }, [dispatch]);

  // Area dropdown options. Re-fetched whenever the list is refreshed (guest
  // added / edited / imported), so a new area shows up in the filter.
  useEffect(() => {
    dispatch(getUniqueAreas());
  }, [dispatch, refreshKey]);

  // Ref for detecting outside clicks to close the action dropdown —
  // same pattern as actionMenuRef in Pages/User.jsx.
  const actionMenuRef = useRef(null);
  useClickOutside(actionMenuRef, () => setOpenActionMenuId(null));

  // The Action menu has up to ~13 items, so a fixed padding under the table was
  // not always enough and the last item (Delete) got cut off. This adds exactly
  // the missing room while a menu is open.
  const tableWrapperRef = useRef(null);
  useActionMenuRoom(tableWrapperRef, openActionMenuId, ".contactAction__menuOpen");

  const handleToggleActionMenu = useCallback((contactId) => {
    setOpenActionMenuId((prev) => (prev === contactId ? null : contactId));
  }, []);

  // Clicking the same column flips direction; clicking a new column starts
  // it ascending. Either way the list returns to page 1, since row 1 of the
  // new ordering is almost never on the page the admin was already on.
  const handleSort = useCallback((field) => {
    setSortBy((prevField) => {
      if (prevField === field) {
        setSortOrder((prevOrder) => (prevOrder === "asc" ? "desc" : "asc"));
        return prevField;
      }

      setSortOrder("asc");
      return field;
    });

    setCurrentPage(1);
  }, []);

  const goToPreviousPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (currentPage < resolvedTotalPages) setCurrentPage(currentPage + 1);
  };

  // Export uses the CURRENT search/sort/filters — same values already
  // sent to getAllContacts above — so the downloaded file always
  // matches exactly what the table is showing (not just every contact
  // unfiltered). Page/limit are intentionally omitted: every matching
  // contact is exported, not just the current page.
  const handleExport = () => {
    const params = {
      search,
      sortBy,
      sortOrder,
    };

    if (categoryFilter) params.companyCategory = categoryFilter;
    if (referenceFilter.length) params.reference = referenceFilter;
    if (areaFilter.length) params.area = areaFilter;
    if (statusFilter === "passCancelled") params.passStatus = "cancelled";
    else if (statusFilter === "blocked") params.blocked = "true";
    else if (statusFilter && statusFilter !== "duplicate" && statusFilter !== "hamper") params.approvalStatus = statusFilter;
    if (statusFilter === "hamper") params.hamper = hamperFilter || "all";
    if (editionFilter) params.editionEventId = editionFilter;
    if (rsvpFilter) params.rsvpStatus = rsvpFilter;

    dispatch(exportContacts(params));
  };

  const handleCreateClick = () => {
    setSelectedContact(null);
    setFormModalMode("create");
    setIsFormModalOpen(true);
  };

  const handleViewClick = useCallback((contact) => {
    setOpenActionMenuId(null);
    setViewContact(contact);
    setIsViewModalOpen(true);
  }, []);

  const handleEditClick = useCallback((contact) => {
    setOpenActionMenuId(null);
    setSelectedContact(contact);
    setFormModalMode("edit");
    setIsFormModalOpen(true);
  }, []);

  const handleCloseFormModal = () => {
    setIsFormModalOpen(false);
    setSelectedContact(null);
    setFormModalMode("create");
  };

  const handleCloseViewModal = () => {
    setIsViewModalOpen(false);
    setViewContact(null);
  };

  const handleDeleteClick = useCallback((contact) => {
    setDeleteContactId(contact._id);
    setDeleteContactName(contact.fullName);
    setIsDeleteOpen(true);
    setOpenActionMenuId(null);
  }, []);

  const handleCloseDeleteModal = () => {
    setIsDeleteOpen(false);
    setDeleteContactId(null);
    setDeleteContactName("");
  };

  // Unblock: removes the person from the Ghost List; their guests go back to
  // Pending (done by the server).
  const handleUnblock = useCallback(async (contact, name) => {
    setOpenActionMenuId(null);
    const confirmed = await confirmDialog({
      title: `Unblock ${name}?`,
      text:
        contact.blocked?.matchedBy === "name"
          ? "Only this number will be unblocked and moved to Pending. The blocked number stays in the Ghost List."
          : "This guest will be removed from the Ghost List and moved to Pending.",
      confirmText: "Yes, unblock",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      const res = await removeBlockApi(contact.blocked._id, contact.whatsappNumber);
      showSuccess(res?.message || "Person unblocked");
      setSelected({});
      setRefreshKey((k) => k + 1);
    } catch (err) {
      showError(err?.response?.data?.message || err?.message || "Could not unblock.");
    }
  }, []);

  const handleDeleteConfirm = async () => {
    try {
      const res = await dispatch(deleteContact(deleteContactId)).unwrap();

      showSuccess(res.message || "Contact deleted successfully");

      // Refetch using the list's CURRENT page/limit/search/sort/filters
      // rather than resetting them, so a delete doesn't yank the admin
      // back to page 1 — same reasoning as User.jsx's delete flow.
      const params = {
        page: currentPage,
        limit: rowsPerPage,
        search,
        sortBy,
        sortOrder,
      };

      if (categoryFilter) params.companyCategory = categoryFilter;
      if (referenceFilter.length) params.reference = referenceFilter;
      if (areaFilter.length) params.area = areaFilter;
      if (statusFilter === "passCancelled") params.passStatus = "cancelled";
    else if (statusFilter === "blocked") params.blocked = "true";
    else if (statusFilter && statusFilter !== "duplicate" && statusFilter !== "hamper") params.approvalStatus = statusFilter;
    if (statusFilter === "hamper") params.hamper = hamperFilter || "all";
      if (editionFilter) params.editionEventId = editionFilter;
      if (rsvpFilter) params.rsvpStatus = rsvpFilter;

      dispatch(getAllContacts(params));

      // A deleted contact may have been the only holder of one of its
      // references, in which case that value is no longer a valid filter
      // option — refresh the dropdown so it can't offer a reference that
      // would now return zero rows.
      dispatch(getUniqueReferences({}));

      // Same reasoning for the grouped Reference Summary section below
      // the table — a deleted contact's name (or an entire reference row
      // it was the sole holder of) must disappear from it too.
      dispatch(getReferenceSummary());

      dispatch(clearContactState());

      handleCloseDeleteModal();
    } catch (err) {
      showError(err || "Failed to delete contact");
    }
  };

  // ---------- Approval + selection ----------

  const selectedContacts = useMemo(() => Object.values(selected), [selected]);
  const selectedCount = selectedContacts.length;

  // Approved guests who already have a pass -> can have it cancelled.
  const selectedCancellable = useMemo(
    () =>
      selectedContacts.filter(
        (contact) =>
          getApprovalStatus(contact) === "approved" && contact.passSentAt
      ),
    [selectedContacts]
  );

  // Pending and Approved guests can be rejected (an approved guest with a
  // pass has the pass cancelled).
  const selectedRejectable = useMemo(
    () =>
      selectedContacts.filter(
        (contact) => getApprovalStatus(contact) !== "rejected"
      ),
    [selectedContacts]
  );

  // Guests who already have a pass (any status): their booking can be deleted.
  const selectedWithPass = useMemo(
    () => selectedContacts.filter((contact) => contact.passSentAt),
    [selectedContacts]
  );

  const selectedApproved = useMemo(
    () =>
      selectedContacts.filter(
        (contact) =>
          getApprovalStatus(contact) === "approved" && !contact.passSentAt
      ),
    [selectedContacts]
  );

  // Every approved guest can be sent the attendance reminder (Yes / No).
  const selectedRemindable = useMemo(
    () =>
      selectedContacts.filter(
        (contact) => getApprovalStatus(contact) === "approved"
      ),
    [selectedContacts]
  );

  // Hamper: approved guests not in the hamper yet can be added; guests already
  // in it can be marked sent / not sent or removed.
  const selectedHamperAddable = useMemo(
    () =>
      selectedContacts.filter(
        (contact) => getApprovalStatus(contact) === "approved" && !contact.inHamper
      ),
    [selectedContacts]
  );
  const selectedInHamper = useMemo(
    () => selectedContacts.filter((contact) => contact.inHamper),
    [selectedContacts]
  );
  const selectedHamperUnsent = useMemo(
    () => selectedInHamper.filter((contact) => !contact.hamperSent),
    [selectedInHamper]
  );
  const selectedHamperSent = useMemo(
    () => selectedInHamper.filter((contact) => contact.hamperSent),
    [selectedInHamper]
  );

  const allOnPageSelected =
    contacts.length > 0 && contacts.every((contact) => selected[contact._id]);
  const someOnPageSelected =
    !allOnPageSelected && contacts.some((contact) => selected[contact._id]);

  const handleToggleSelect = useCallback((contact) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[contact._id]) delete next[contact._id];
      else next[contact._id] = contact;
      return next;
    });
  }, []);

  // Header checkbox = select (or clear) EVERY guest that matches the current
  // search / filters, across all pages - not just the rows on this page. The
  // other pages are fetched in one request with the same filters the table
  // uses (limit = ALL_ROWS), so what gets selected is exactly the filtered list.
  const [selectAllBusy, setSelectAllBusy] = useState(false);

  const handleToggleSelectAll = async () => {
    if (selectAllBusy) return;

    // Already ticked -> untick everything.
    if (allOnPageSelected) {
      setSelected({});
      return;
    }

    const params = {
      page: 1,
      limit: ALL_ROWS,
      search,
      sortBy,
      sortOrder,
    };

    if (categoryFilter) params.companyCategory = categoryFilter;
    if (referenceFilter.length) params.reference = referenceFilter;
    if (areaFilter.length) params.area = areaFilter;
    if (statusFilter === "passCancelled") params.passStatus = "cancelled";
    else if (statusFilter === "blocked") params.blocked = "true";
    else if (statusFilter && statusFilter !== "duplicate" && statusFilter !== "hamper") params.approvalStatus = statusFilter;
    if (statusFilter === "hamper") params.hamper = hamperFilter || "all";
    if (editionFilter) params.editionEventId = editionFilter;
    if (rsvpFilter) params.rsvpStatus = rsvpFilter;

    setSelectAllBusy(true);

    try {
      const res = await getAllContactsApi(params);
      const rows = Array.isArray(res?.data) ? res.data : [];

      setSelected((prev) => {
        const next = { ...prev };
        rows.forEach((contact) => {
          next[contact._id] = contact;
        });
        return next;
      });
    } catch (err) {
      // Could not load the other pages: at least select this page.
      setSelected((prev) => {
        const next = { ...prev };
        contacts.forEach((contact) => {
          next[contact._id] = contact;
        });
        return next;
      });
      showError("Could not select all pages - only this page was selected.");
    } finally {
      setSelectAllBusy(false);
    }
  };

  const clearSelection = () => setSelected({});

  // One function for both the row menu (1 contact) and the bulk bar (many).
  const handleChangeStatus = useCallback(
    async (targets, status) => {
      if (!targets.length || statusBusy) return;

      setOpenActionMenuId(null);

      // Permission popup (SweetAlert) for EVERY status change - from the row
      // Action menu and from the bulk bar alike. It lists what will happen
      // (pass cancelled / restored, WhatsApp message sent) when that applies.
      const one = targets.length === 1;
      const who = one ? targets[0].fullName : `${targets.length} contacts`;
      let dialog;

      if (status === "approved") {
        // Approving a guest whose pass was cancelled brings the SAME pass back
        // and sends it again on WhatsApp.
        const restorable = targets.filter(
          (contact) =>
            contact.passCancelledBookingId && getApprovalStatus(contact) !== "approved"
        );

        if (restorable.length) {
          const oneRestore = restorable.length === 1;
          dialog = {
            title: `Approve Pass: ${oneRestore ? restorable[0].fullName : `${restorable.length} guests`}?`,
            text: "The pass that was cancelled is brought back.",
            points: [
              { icon: "🎟️", text: "The same pass (same QR code) works again at the gate." },
              { icon: "📲", text: `The pass is sent again on WhatsApp to ${oneRestore ? "the guest" : "each guest"}.` },
            ],
            confirmText: "Yes, Approve Pass",
            tone: "info",
          };
        } else {
          dialog = {
            title: `Approve: ${who}?`,
            text: `${one ? "This contact" : "These contacts"} will be marked as Approved.`,
            points: [],
            confirmText: "Yes, Approve",
            tone: "info",
          };
        }
      } else {
        const withPass = targets.filter((contact) => contact.passSentAt);
        const newlyRejected =
          status === "rejected"
            ? targets.filter((contact) => getApprovalStatus(contact) !== "rejected")
            : [];
        const points = [];

        if (withPass.length) {
          points.push({
            icon: "🎟️",
            text: `${withPass.length === 1 ? "The pass that was sent is" : `${withPass.length} passes that were sent are`} CANCELLED - the QR will stop working at the gate.`,
          });
        }

        if (newlyRejected.length) {
          points.push({
            icon: "💬",
            text: `A polite WhatsApp message ("we will invite you to the next Parv") is sent to ${newlyRejected.length === 1 ? "this contact" : `${newlyRejected.length} contacts`}.`,
          });
        }

        dialog = {
          title: `${status === "rejected" ? "Reject" : "Move to Pending"}: ${who}?`,
          text: points.length
            ? "Please check before you continue."
            : `${one ? "This contact" : "These contacts"} will be marked as ${STATUS_LABELS[status]}.`,
          points,
          confirmText: status === "rejected" ? "Yes, Reject" : "Yes, Move to Pending",
          tone: status === "rejected" ? "danger" : "warning",
        };
      }

      if (!(await confirmDialog(dialog))) return;

      // Approving a blocked number: show the reason and ask once more.
      let confirmBlocked = false;
      if (status === "approved") {
        const blockedCheck = await confirmBlockedContacts(
          targets.filter((contact) => getApprovalStatus(contact) !== "approved"),
          { action: "approve", confirmText: "Yes, Approve anyway" }
        );
        if (!blockedCheck.ok) return;
        confirmBlocked = blockedCheck.confirmBlocked;
      }

      setStatusBusy(true);

      try {
        const res = await dispatch(
          bulkUpdateContactStatus({
            ids: targets.map((contact) => contact._id),
            status,
            ...(confirmBlocked ? { confirmBlocked: true } : {}),
          })
        ).unwrap();

        // The status change always goes through. If the rejection WhatsApp
        // could not be delivered, say so clearly (with the reason) instead
        // of a toast that is easy to miss.
        if (res?.data?.rejectionFailed) {
          await noticeDialog({
            icon: "warning",
            title: "Status updated, message not sent",
            text: `Marked as ${STATUS_LABELS[status]}, but the WhatsApp message could not be delivered to ${res.data.rejectionFailed} contact${res.data.rejectionFailed === 1 ? "" : "s"}.${res.data.rejectionError ? ` Reason: ${res.data.rejectionError}` : ""}`,
            hint: res.data.rejectionUsedTemplate
              ? "Check that the template name in .env is approved and the language matches."
              : "A normal WhatsApp text only reaches people who messaged your number in the last 24 hours. Create an approved template and set CHATBOX_REJECTION_TEMPLATE_NAME in the backend .env.",
          });
        } else {
          showSuccess(res.message || `Marked as ${STATUS_LABELS[status]}`);
        }

        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });

        setRefreshKey((key) => key + 1);
      } catch (err) {
        showError(err || "Failed to update status");
      } finally {
        setStatusBusy(false);
      }
    },
    [dispatch, statusBusy]
  );

  // Opens the Merge & Sync popup (Guest List row + Contact Book row, same number).
  const handleMergeMember = useCallback((contact) => {
    setOpenActionMenuId(null);
    setMergeContact(contact);
  }, []);

  // Hamper: add to the Hamper tab / remove / mark sent / mark not sent.
  // Asks permission first, from the row menu and the bulk bar alike.
  const handleHamper = useCallback(
    async (targets, action) => {
      if (!targets.length || statusBusy) return;
      setOpenActionMenuId(null);

      const one = targets.length === 1;
      const who = one ? targets[0].fullName : `${targets.length} guests`;
      const copy = HAMPER_CONFIRM[action];

      if (copy) {
        const confirmed = await confirmDialog({
          title: `${copy.title}: ${who}?`,
          text: copy.text(one),
          confirmText: copy.confirmText,
          tone: copy.tone,
        });

        if (!confirmed) return;
      }

      setStatusBusy(true);

      try {
        const res = await updateContactHamperApi({
          ids: targets.map((contact) => contact._id),
          action,
        });
        showSuccess(res?.message || "Hamper updated");
        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });
        setRefreshKey((key) => key + 1);
      } catch (err) {
        const body = err?.response?.data;
        if (err?.response?.status === 404 && !body?.message) {
          showError("Hamper is not available on the server yet - please deploy / restart the backend.");
        } else {
          showError(body?.message || err?.message || "Failed to update the hamper.");
        }
      } finally {
        setStatusBusy(false);
      }
    },
    [statusBusy]
  );

  // Cancels the pass of approved guest(s): the QR stops working, the guest
  // moves to Rejected and receives a "your pass has been cancelled"
  // WhatsApp message (see POST /contacts/cancel-pass).
  const handleCancelPass = useCallback(
    async (targets) => {
      if (!targets.length || statusBusy) return;
      setOpenActionMenuId(null);

      const one = targets.length === 1;
      const confirmed = await confirmDialog({
        title: `Cancel pass: ${one ? targets[0].fullName : `${targets.length} guests`}?`,
        text: one
          ? "This guest's pass will be cancelled."
          : "These guests' passes will be cancelled.",
        points: [
          { icon: "🎟️", text: "The pass QR code stops working at the gate straight away." },
          { icon: "↩️", text: "The seat goes back to the ticket stock." },
          {
            icon: "💬",
            text: `A WhatsApp message - "your pass has been cancelled" - is sent to ${one ? "the guest" : "each guest"}.`,
          },
          { icon: "📋", text: "The guest moves to Rejected. You can approve and send a new pass later." },
        ],
        confirmText: "Yes, Cancel Pass",
        tone: "danger",
      });

      if (!confirmed) return;

      setStatusBusy(true);

      try {
        const res = await cancelContactPassApi({
          ids: targets.map((contact) => contact._id),
        });
        const data = res?.data || {};

        if (data.messageFailed) {
          await noticeDialog({
            icon: "warning",
            title: "Pass cancelled, message not sent",
            text: `${res.message}${data.messageError ? ` Reason: ${data.messageError}` : ""}`,
            hint: data.usedTemplate
              ? "Check that the template name in .env is approved and the language matches."
              : "A normal WhatsApp text only reaches people who messaged your number in the last 24 hours. Create an approved template and set CHATBOX_PASS_CANCEL_TEMPLATE_NAME in the backend .env.",
          });
        } else if (data.failed) {
          await noticeDialog({
            icon: "warning",
            title: "Some passes were not cancelled",
            text: `${res.message}${data.failedReason ? ` Reason: ${data.failedReason}` : ""}`,
          });
        } else {
          showSuccess(res.message || "Pass cancelled");
        }

        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });
        setRefreshKey((key) => key + 1);
      } catch (err) {
        const body = err?.response?.data;

        if (err?.response?.status === 404 && !body?.message) {
          showError("Cancel Pass is not available on the server yet - please deploy / restart the backend.");
        } else {
          await noticeDialog({
            icon: "error",
            title: "Pass not cancelled",
            text: `${body?.message || err?.message || "Failed to cancel the pass."}${
              body?.data?.failedReason ? ` Reason: ${body.data.failedReason}` : ""
            }`,
          });
          // The row may be stale (deleted / changed elsewhere) - reload it.
          setRefreshKey((key) => key + 1);
        }
      } finally {
        setStatusBusy(false);
      }
    },
    [statusBusy]
  );

  // Deletes the booking (pass) made by Send Pass - for one contact (row
  // menu). Works for live and already
  // cancelled bookings; contacts without a booking are skipped by the
  // server. The contact itself stays in the list.
  const handleDeleteBooking = useCallback(
    async (targets) => {
      const withPass = targets;
      if (!withPass.length || statusBusy) return;
      setOpenActionMenuId(null);

      const one = withPass.length === 1;
      const confirmed = await confirmDialog({
        title: `Delete booking: ${one ? withPass[0].fullName : `${withPass.length} contacts`}?`,
        text: "This removes the booking made by Send Pass. Contacts without a booking are skipped.",
        points: [
          { icon: "🎟️", text: "The pass QR stops working at the gate." },
          { icon: "↩️", text: "The seats go back to the ticket stock." },
          { icon: "📲", text: "The contact stays in the list - you can send a new pass later." },
        ],
        confirmText: "Yes, Delete Booking",
        tone: "danger",
      });

      if (!confirmed) return;

      setStatusBusy(true);

      try {
        const res = await deleteContactBookingApi({
          ids: withPass.map((contact) => contact._id),
        });

        if (res?.data?.failed) {
          await noticeDialog({
            icon: res.data.deleted ? "warning" : "error",
            title: res.data.deleted ? "Some bookings were not deleted" : "Booking not deleted",
            text: `${res.message}${res.data.failedReason ? ` Reason: ${res.data.failedReason}` : ""}`,
          });
        } else if (!res?.data?.deleted) {
          await noticeDialog({
            icon: "info",
            title: "Nothing to delete",
            text: res.message,
          });
        } else {
          showSuccess(res.message || "Booking deleted");
        }

        setSelected((prev) => {
          const next = { ...prev };
          withPass.forEach((contact) => delete next[contact._id]);
          return next;
        });
        setRefreshKey((key) => key + 1);
      } catch (err) {
        showError(
          err?.response?.status === 404
            ? "Delete Booking is not available on the server yet - please deploy / restart the backend."
            : err?.response?.data?.message || err?.message || "Failed to delete booking"
        );
      } finally {
        setStatusBusy(false);
      }
    },
    [statusBusy]
  );

  // Re-sends the same pass (same QR link) to guest(s) who already have one -
  // one contact from the row menu, or many from the bulk bar.
  const handleResendPass = useCallback(
    async (targets) => {
      if (!targets.length || resendBusyId) return;

      setOpenActionMenuId(null);

      const one = targets.length === 1;
      const confirmed = await confirmDialog({
        title: `Resend pass to ${one ? targets[0].fullName : `${targets.length} guests`}?`,
        text: "The same pass is sent again on WhatsApp.",
        points: [
          { icon: "📲", text: `A WhatsApp message with the pass is sent to ${one ? "the guest" : "each guest"} again.` },
          { icon: "🎟️", text: "It is the SAME pass and QR code - nothing new is created." },
        ],
        confirmText: "Yes, Resend Pass",
        tone: "info",
      });

      if (!confirmed) return;

      setResendBusyId(one ? targets[0]._id : "bulk");

      try {
        const res = await resendContactPassApi({
          ids: targets.map((contact) => contact._id),
        });
        showSuccess(res.message || "Pass sent again.");

        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });
      } catch (err) {
        const body = err?.response?.data;
        await noticeDialog({
          icon: "error",
          title: "Pass not sent",
          text: body?.message || err?.message || "Failed to resend pass",
        });
      } finally {
        setResendBusyId(null);
      }
    },
    [resendBusyId]
  );

  // Sends the attendance reminder (WhatsApp template with Yes / No buttons)
  // to approved guest(s). Guests who already answered are skipped by the
  // server. Answers show in the "Attendance" column and on the Dashboard.
  const handleSendReminder = useCallback(
    async (targets) => {
      if (!targets.length || reminderBusy) return;
      setOpenActionMenuId(null);

      const one = targets.length === 1;
      const confirmed = await confirmDialog({
        title: `Send reminder to ${one ? targets[0].fullName : `${targets.length} guests`}?`,
        text: "Ask the guest to confirm attendance on WhatsApp.",
        points: [
          { icon: "💬", text: "A WhatsApp message with the event details and two buttons - Yes and No - is sent." },
          { icon: "✅", text: "Their answer is saved here and counted on the Dashboard." },
          { icon: "🔁", text: "Guests who have not answered stay as \"No response\"; if they tap later, it updates automatically." },
        ],
        confirmText: "Send Reminder",
      });

      if (!confirmed) return;

      setReminderBusy(true);

      try {
        const res = await sendContactReminderApi({
          ids: targets.map((contact) => contact._id),
        });
        const data = res?.data || {};
        const firstFail = (data.results || []).find((r) => r.status === "failed");

        if (data.failed) {
          await noticeDialog({
            icon: "warning",
            title: "Some reminders were not sent",
            text: `${res.message}${firstFail?.message ? ` Reason: ${firstFail.message}` : ""}`,
          });
        } else {
          showSuccess(res.message || "Reminder sent");
        }

        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });
        setRefreshKey((key) => key + 1);
      } catch (err) {
        const body = err?.response?.data;

        if (err?.response?.status === 404 && !body?.message) {
          showError("Send Reminder is not available on the server yet - please deploy / restart the backend.");
        } else {
          // When every guest fails the server answers with an error status, so
          // the per-guest reason (e.g. the WhatsApp / Meta error) is in
          // body.data.results - show it instead of only "0 guests, 1 failed".
          const failedResults = (body?.data?.results || []).filter((r) => r.status === "failed");
          const reasons = [...new Set(failedResults.map((r) => r.message).filter(Boolean))];
          const baseText = body?.message || err?.message || "Failed to send the reminder.";

          await noticeDialog({
            icon: "error",
            title: "Reminder not sent",
            text: reasons.length ? `${baseText} Reason: ${reasons.slice(0, 3).join(" | ")}` : baseText,
          });
        }
      } finally {
        setReminderBusy(false);
      }
    },
    [reminderBusy]
  );

  // Sends the invitation card (WhatsApp template "invition_card_template" with
  // the guest's name on the card) to the selected guest(s).
  const handleSendInvitationCard = useCallback(
    async (targets) => {
      if (!targets.length || cardBusy) return;

      const one = targets.length === 1;
      const confirmed = await confirmDialog({
        title: `Send invitation card to ${one ? targets[0].fullName : `${targets.length} guests`}?`,
        text: "Each guest gets the invitation card with their name on it, on WhatsApp.",
        confirmText: "Send Card",
      });

      if (!confirmed) return;

      setCardBusy(true);

      try {
        const res = await sendContactInvitationCardApi({
          ids: targets.map((contact) => contact._id),
        });
        const data = res?.data || {};
        const firstFail = (data.results || []).find((r) => r.status === "failed");

        if (data.failed) {
          await noticeDialog({
            icon: "warning",
            title: "Some cards were not sent",
            text: `${res.message}${firstFail?.message ? ` Reason: ${firstFail.message}` : ""}`,
          });
        } else {
          showSuccess(res.message || "Invitation card sent");
        }

        setSelected((prev) => {
          const next = { ...prev };
          targets.forEach((contact) => delete next[contact._id]);
          return next;
        });
      } catch (err) {
        const body = err?.response?.data;
        const failedResults = (body?.data?.results || []).filter((r) => r.status === "failed");
        const reasons = [...new Set(failedResults.map((r) => r.message).filter(Boolean))];
        const baseText = body?.message || err?.message || "Failed to send the invitation card.";

        await noticeDialog({
          icon: "error",
          title: "Invitation card not sent",
          text: reasons.length ? `${baseText} Reason: ${reasons.slice(0, 3).join(" | ")}` : baseText,
        });
      } finally {
        setCardBusy(false);
      }
    },
    [cardBusy]
  );

  const handleOpenPass = useCallback((targets) => {
    setOpenActionMenuId(null);
    setPassContacts(targets);
  }, []);

  const handlePassDone = () => {
    // Refresh so "pass sent" state shows; selection of those contacts is
    // cleared once the admin closes the result dialog.
    setRefreshKey((key) => key + 1);
  };

  const handleClosePass = () => {
    if (passContacts) {
      setSelected((prev) => {
        const next = { ...prev };
        passContacts.forEach((contact) => delete next[contact._id]);
        return next;
      });
    }
    setPassContacts(null);
  };

  // ---------- Filter options ----------

  const categoryFilterOptions = useMemo(
    () =>
      (companyCategories || []).map((category) => ({
        value: category._id,
        label: category.name,
      })),
    [companyCategories]
  );

  // The unique-references API already collapses values case-insensitively
  // across every contact (Karan's "a" and Mahesh's "A" arrive as one
  // entry). This second pass is a defensive guard only — it keeps the
  // dropdown from ever rendering a duplicate <option> (and the duplicate
  // React key that would come with it) if the endpoint is ever served
  // stale/unnormalized data.
  const referenceFilterOptions = useMemo(() => {
    const seen = new Set();

    return (uniqueReferences || []).reduce((options, reference) => {
      if (typeof reference !== "string") return options;

      const trimmed = reference.trim();
      if (!trimmed) return options;

      const key = trimmed.toLowerCase();
      if (seen.has(key)) return options;

      seen.add(key);
      options.push({ value: trimmed, label: trimmed });

      return options;
    }, []);
  }, [uniqueReferences]);

  // Reference options are shown alphabetically, case-insensitively (e.g.
  // "a, b, c, d, h, n, v") regardless of the order the backend returns
  // them in — independent of Contact List's own row sorting above.
const sortedReferenceFilterOptions = useMemo(
  () =>
    [...referenceFilterOptions].sort((a, b) =>
      a.label.toLowerCase().localeCompare(b.label.toLowerCase())
    ),
  [referenceFilterOptions]
);

  // Area options, A-Z. The API already merges "Vesu" / "vesu " into one; the
  // second pass only guards against a duplicate option key.
  const areaFilterOptions = useMemo(() => {
    const seen = new Set();
    return (uniqueAreas || [])
      .reduce((options, area) => {
        if (typeof area !== "string") return options;
        const trimmed = area.trim();
        const key = trimmed.toLowerCase();
        if (!trimmed || seen.has(key)) return options;
        seen.add(key);
        options.push({ value: trimmed, label: trimmed });
        return options;
      }, [])
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  }, [uniqueAreas]);

  // Reference (normalized, case-insensitive) -> every contact name that
  // holds it, e.g. Karan -> [a,b,c,d] and Ramesh -> [a,g,h,p] becomes
  // "a" -> [Karan, Ramesh], "b" -> [Karan], "g" ->  [Ramesh], etc. Built
  // from the same grouped data the (now-removed) Reference Summary
  // section used, so a reference shared by multiple contacts still
  // appears as one combined entry — just shown inline in each of those
  // contacts' own Reference cell below instead of in a separate table.
  const referenceContactsByKey = useMemo(() => {
    const map = new Map();

    (referenceSummary || []).forEach((group) => {
      if (!group || typeof group.reference !== "string") return;

      const key = group.reference.trim().toLowerCase();
      const names = Array.isArray(group.contacts) ? group.contacts : [];

      map.set(key, names);
    });

    return map;
  }, [referenceSummary]);

  // ---------- Columns ----------

  // Builds a clickable header for a server-sortable column. Passed as the
  // column's `label` (with `sortable: false`) so CommonTable's own static
  // sort icon isn't rendered on top of this interactive one — CommonTable
  // itself stays untouched.
  const renderSortableHeader = useCallback(
    (label, field) => (
      <span
        className="contactPage__sortHeader"
        role="button"
        tabIndex={0}
        aria-label={`Sort by ${label}`}
        onClick={() => handleSort(field)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleSort(field);
          }
        }}
      >
        <span
          className={`contactPage__sortIcon ${
            sortBy === field ? "contactPage__sortIconActive" : ""
          }`}
        >
          {sortBy === field ? (
            sortOrder === "asc" ? (
              <FaSortUp />
            ) : (
              <FaSortDown />
            )
          ) : (
            <FaSort />
          )}
        </span>
        {label}
      </span>
    ),
    [sortBy, sortOrder, handleSort]
  );

  const contactTableColumns = useMemo(() => {
    // Only fullName/whatsappNumber/companyName (SORTABLE_COLUMNS) are
    // actually clickable — those keep their own custom header (icon +
    // label, wired to handleSort) and are marked `sortable: false` so
    // CommonTable doesn't stack a second icon on top of that one.
    // Every other column is left at CommonTable's default (sortable
    // left unset), so CommonTable renders its own built-in, static
    // FaSort icon in front of the label — the same "icon before every
    // column" look already used on the Entry Report table, even though
    // clicking it does nothing for these non-sortable columns.
    const sortableColumn = (key, label, extra = {}) => {
      const isSortable = SORTABLE_COLUMNS.includes(key);
      return {
        key,
        label: isSortable ? renderSortableHeader(label, key) : label,
        ...(isSortable ? { sortable: false } : {}),
        ...extra,
      };
    };

    return [
      {
        key: "select",
        sortable: false,
        headerClassName: "contactPage__checkCol",
        cellClassName: "contactPage__checkCol",
        label: (
          <input
            type="checkbox"
            className="contactPage__checkbox"
            aria-label="Select all contacts (all pages)"
            checked={allOnPageSelected}
            ref={(el) => {
              if (el) el.indeterminate = someOnPageSelected;
            }}
            onChange={handleToggleSelectAll}
            disabled={contacts.length === 0 || selectAllBusy}
          />
        ),
        render: (contact) => (
          <input
            type="checkbox"
            className="contactPage__checkbox"
            aria-label={`Select ${contact.fullName}`}
            checked={!!selected[contact._id]}
            onChange={() => handleToggleSelect(contact)}
          />
        ),
      },
      sortableColumn("fullName", "Full Name", {
        cellClassName: "contactPage__contactName",
        render: (contact) => (
          <>
            <ContactPerson name={contact.fullName} image={contact.profileImage} />
            <BlockedBadge blocked={contact.blocked} personName={contact.fullName} />
          </>
        ),
      }),
      {
        key: "approvalStatus",
        label: "Status",
        sortable: false,
        render: (contact) => {
          // A guest on the Block List shows "Blocked" as the status.
          const status = contact.blocked ? "blocked" : getApprovalStatus(contact);
          return (
            <span className="contactPage__statusCell">
              <span
                className={`contactPage__statusBadge contactPage__statusBadge--${status}`}
              >
                {STATUS_LABELS[status]}
              </span>
              {contact.passSentAt && (
                <span
                  className="contactPage__passSentTag"
                  title={`Pass sent on ${new Date(
                    contact.passSentAt
                  ).toLocaleString("en-GB")}`}
                >
                  <FaWhatsapp /> Pass sent
                </span>
              )}
              {contact.inHamper && (
                <span
                  className={`contactPage__hamperTag ${contact.hamperSent ? "contactPage__hamperTag--sent" : ""}`}
                  title={
                    contact.hamperSent && contact.hamperSentAt
                      ? `Hamper sent on ${new Date(contact.hamperSentAt).toLocaleString("en-GB")}`
                      : "Added to Hamper - not sent yet"
                  }
                >
                  {contact.hamperSent ? "Hamper sent" : "Hamper: not sent"}
                </span>
              )}
              {status === "rejected" && contact.passCancelledAt && (
                <span
                  className="contactPage__passCancelledTag"
                  title={`Pass cancelled on ${new Date(
                    contact.passCancelledAt
                  ).toLocaleString("en-GB")}`}
                >
                  <FaTimes /> Pass cancelled
                </span>
              )}
            </span>
          );
        },
      },
      {
        key: "rsvpStatus",
        label: "Attendance",
        sortable: false,
        render: (contact) => {
          if (getApprovalStatus(contact) !== "approved") return "-";

          if (!contact.rsvpReminderSentAt) {
            return <span className="contactPage__rsvp contactPage__rsvp--notSent">Not asked</span>;
          }

          const status = contact.rsvpStatus || "none";
          const label =
            status === "yes" ? "Yes" : status === "no" ? "No" : "No response";

          return (
            <span
              className={`contactPage__rsvp contactPage__rsvp--${status}`}
              title={
                contact.rsvpRespondedAt
                  ? `Answered on ${new Date(contact.rsvpRespondedAt).toLocaleString("en-GB")}`
                  : `Reminder sent on ${new Date(contact.rsvpReminderSentAt).toLocaleString("en-GB")}`
              }
            >
              {label}
            </span>
          );
        },
      },
      {
        key: "editionName",
        label: "Edition",
        sortable: false,
        render: (contact) =>
          contact.editionName ? (
            <span className="contactPage__editionTag">{contact.editionName}</span>
          ) : (
            "-"
          ),
      },
      sortableColumn("whatsappNumber", "WhatsApp Number", {
        render: (contact) => contact.whatsappNumber || "-",
      }),
      sortableColumn("companyName", "Company Name", {
        render: (contact) => contact.companyName || "-",
      }),
      sortableColumn("designation", "Designation", {
        render: (contact) => contact.designation || "-",
      }),
      sortableColumn("companyCategory", "Company Category", {
        // Populated by the backend as { _id, name } (see
        // getAllContacts' .populate("companyCategory", "name")), and is
        // legitimately null for contacts with no category assigned.
        // A Couple's spouse profession category (professionCategory) is
        // shown here too, so both categories appear in this column.
        render: (contact) =>
          [
            ...new Set(
              [contact.companyCategory?.name, contact.professionCategory?.name].filter(Boolean)
            ),
          ].join(", ") || "-",
      }),
      sortableColumn("address", "Address", {
        cellClassName: "contactPage__addressCell",
        render: (contact) => contact.address || "-",
      }),
      sortableColumn("area", "Area", {
        render: (contact) => contact.area || "-",
      }),
      sortableColumn("instagramId", "Instagram Link", {
        render: (contact) => <InstagramLink id={contact.instagramId} />,
      }),
      // Entry Type = what the form asked; Relationship = Contact Book data.
      sortableColumn("entryType", "Entry Type", {
        render: (contact) =>
          contact.entryType === "Manual"
            ? `Manual (${contact.persons || 1})`
            : contact.entryType || "-",
      }),
      sortableColumn("relationship", "Relationship", {
        render: (contact) => contact.relationship || "-",
      }),
      sortableColumn("spouseName", "Spouse Name", {
        render: (contact) => (
          <ContactPerson
            name={contact.spouseName}
            image={contact.spouseProfileImage}
          />
        ),
      }),
      sortableColumn("spouseMobile", "Spouse Mobile Number", {
        render: (contact) => contact.spouseMobile || "-",
      }),
      sortableColumn("spouseInstagramId", "Spouse Instagram Link", {
        render: (contact) => <InstagramLink id={contact.spouseInstagramId} />,
      }),
      sortableColumn("profession", "Spouse Category", {
        render: (contact) => contact.profession || "-",
      }),
      sortableColumn("references", "Reference", {
        render: (contact) => {
          const references = (
            Array.isArray(contact.references)
              ? contact.references.filter(
                  (reference) =>
                    typeof reference === "string" && reference.trim()
                )
              : []
          )
            // Alphabetical, case-insensitive (e.g. a, b, c, d, h, n, v) —
            // this only orders the Reference chips themselves, not the
            // Contact List row sorting above.
            .slice()
            .sort((a, b) =>
              a.trim().toLowerCase().localeCompare(b.trim().toLowerCase())
            );

          if (references.length === 0) return "-";

          return (
            <span className="contactPage__referenceCell">
              {references.map((reference) => {
                // Chip only ever shows the reference name itself now —
                // the "(Name, Name)" suffix that used to list every
                // contact sharing this reference has been dropped per
                // request. referenceContactsByKey / getReferenceSummary
                // are left untouched in case they're needed elsewhere.
                const label = reference;

                return (
                  <span key={reference} className="contactPage__referenceChip">
                    {label}
                  </span>
                );
              })}
            </span>
          );
        },
      }),
      // ---- Not on the public form: kept at the end, before Actions
      // (same names/order as the Contact Book table) ----
      sortableColumn("email", "Email", {
        render: (contact) => contact.email || "-",
      }),
      sortableColumn("city", "City", {
        render: (contact) => contact.city || "-",
      }),
      sortableColumn("state", "State", {
        render: (contact) => contact.state || "-",
      }),
      sortableColumn("source", "Source", {
        render: (contact) => contact.source || "-",
      }),
      sortableColumn("remark", "Remark", {
        cellClassName: "contactPage__addressCell",
        render: (contact) => contact.remark || "-",
      }),
      {
        key: "action",
        label: "Actions",
        sortable: false,
        // Sticky on the right edge (see .contactPage__actionCol) so the
        // WhatsApp icon + Action menu are always visible without scrolling.
        headerClassName: "contactPage__actionCol",
        cellClassName: "contactPage__actionCol",
        // A guest on the Block List only gets "Unblock" in its Action menu.
        render: (contact) => contact.blocked ? (
          <div
            className="contactAction__wrapper"
            ref={openActionMenuId === contact._id ? actionMenuRef : null}
          >
            <button
              type="button"
              className="contactAction__button"
              onClick={() => handleToggleActionMenu(contact._id)}
            >
              Action
              <FaChevronDown className="contactAction__icon" />
            </button>
            <div
              className={`contactAction__menu ${
                openActionMenuId === contact._id ? "contactAction__menuOpen" : ""
              }`}
            >
              <button
                type="button"
                className="contactAction__item contactAction__itemEdit"
                onClick={() => handleUnblock(contact, contact.fullName)}
              >
                Unblock
              </button>
            </div>
          </div>
        ) : (
          <div
            className="contactAction__wrapper"
            ref={openActionMenuId === contact._id ? actionMenuRef : null}
          >
            {getApprovalStatus(contact) === "approved" && !contact.passSentAt && (
              <button
                type="button"
                className="contactAction__whatsapp"
                title="Send pass on WhatsApp"
                aria-label={`Send pass to ${contact.fullName} on WhatsApp`}
                onClick={() => handleOpenPass([contact])}
              >
                <FaWhatsapp />
              </button>
            )}

            <button
              type="button"
              className="contactAction__button"
              onClick={() => handleToggleActionMenu(contact._id)}
            >
              Action
              <FaChevronDown className="contactAction__icon" />
            </button>

            <div
              className={`contactAction__menu ${
                openActionMenuId === contact._id
                  ? "contactAction__menuOpen"
                  : ""
              }`}
            >
              {/* Menu order (same for every guest, items only appear when they apply):
                  View, Edit, Delete, Mark Pending, Approve, Reject, Resend Pass,
                  Cancel Pass, Delete Booking, Hamper, Merge & Sync, Send Reminder (last). */}
              <button
                type="button"
                className="contactAction__item contactAction__itemView"
                onClick={() => handleViewClick(contact)}
              >
                View
              </button>

              <button
                type="button"
                className="contactAction__item contactAction__itemEdit"
                onClick={() => handleEditClick(contact)}
              >
                Edit
              </button>


              <button
                type="button"
                className="contactAction__item contactAction__itemDelete"
                onClick={() => handleDeleteClick(contact)}
              >
                Delete
              </button>

              {getApprovalStatus(contact) !== "pending" && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemPending"
                  onClick={() => handleChangeStatus([contact], "pending")}
                >
                  Mark Pending
                </button>
              )}

              {getApprovalStatus(contact) !== "approved" && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemApprove"
                  onClick={() => handleChangeStatus([contact], "approved")}
                >
                  {contact.passCancelledBookingId ? "Approve Pass" : "Approve"}
                </button>
              )}

              {/* Reject: Pending or Approved guests WITHOUT a pass. Once a pass
                  is sent, only "Cancel Pass" is offered (it cancels the pass
                  and moves the guest to Rejected). */}
              {getApprovalStatus(contact) !== "rejected" && !contact.passSentAt && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemReject"
                  onClick={() => handleChangeStatus([contact], "rejected")}
                >
                  Reject
                </button>
              )}

              {getApprovalStatus(contact) === "approved" && contact.passSentAt && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemApprove"
                  disabled={!!resendBusyId}
                  onClick={() => handleResendPass([contact])}
                >
                  {resendBusyId === contact._id ? "Sending..." : "Resend Pass"}
                </button>
              )}

              {getApprovalStatus(contact) === "approved" && contact.passSentAt && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemReject"
                  onClick={() => handleCancelPass([contact])}
                >
                  Cancel Pass
                </button>
              )}

              {contact.passSentAt && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemReject"
                  onClick={() => handleDeleteBooking([contact])}
                >
                  Delete Booking
                </button>
              )}

              {getApprovalStatus(contact) === "approved" && !contact.inHamper && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemApprove"
                  onClick={() => handleHamper([contact], "add")}
                >
                  Add to Hamper
                </button>
              )}

              {contact.inHamper && (
                <>
                  <button
                    type="button"
                    className="contactAction__item contactAction__itemApprove"
                    onClick={() => handleHamper([contact], contact.hamperSent ? "notSent" : "sent")}
                  >
                    {contact.hamperSent ? "Mark Hamper Not Sent" : "Mark Hamper Sent"}
                  </button>
                  <button
                    type="button"
                    className="contactAction__item contactAction__itemReject"
                    onClick={() => handleHamper([contact], "remove")}
                  >
                    Remove from Hamper
                  </button>
                </>
              )}

              {contact.memberMatch && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemApprove"
                  onClick={() => handleMergeMember(contact)}
                >
                  Merge &amp; Sync
                </button>
              )}

              {getApprovalStatus(contact) === "approved" && (
                <button
                  type="button"
                  className="contactAction__item contactAction__itemApprove"
                  disabled={reminderBusy}
                  onClick={() => handleSendReminder([contact])}
                >
                  {contact.rsvpReminderSentAt ? "Resend Reminder" : "Send Reminder"}
                </button>
              )}
            </div>
          </div>
        ),
      },
    ];
  }, [
    renderSortableHeader,
    openActionMenuId,
    resendBusyId,
    handleResendPass,
    handleToggleActionMenu,
    handleViewClick,
    handleEditClick,
    handleDeleteClick,
    referenceContactsByKey,
    contacts,
    selected,
    allOnPageSelected,
    someOnPageSelected,
    selectAllBusy,
    handleToggleSelectAll,
    handleToggleSelect,
    handleChangeStatus,
    handleCancelPass,
    handleMergeMember,
    handleOpenPass,
    handleSendReminder,
    handleHamper,
    reminderBusy,
  ]);

  return (
    <CommonListLayout
      pageClassName="contactPage__page"
      mainAreaClassName="contactPage__mainArea"
      contentClassName="contactPage__content"
      headerTitle="Guest List"
      outsideMainArea={
        <>
          {mergeContact && (
            <MergeMemberModal
              contact={mergeContact}
              onClose={() => setMergeContact(null)}
              onDone={() => setRefreshKey((key) => key + 1)}
            />
          )}
          {isFormModalOpen && (
            <div
              tabIndex={-1}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  handleCloseFormModal();
                }
              }}
            >
              <CreateContactModal
                onClose={handleCloseFormModal}
                isEditMode={formModalMode === "edit"}
                editContactData={selectedContact}
                currentPage={currentPage}
                rowsPerPage={rowsPerPage}
                search={search}
                sortBy={sortBy}
                sortOrder={sortOrder}
                companyCategoryFilter={categoryFilter}
                referenceFilter={referenceFilter}
                onSaved={() => setRefreshKey((key) => key + 1)}
              />
            </div>
          )}

          {isViewModalOpen && (
            <div
              tabIndex={-1}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  handleCloseViewModal();
                }
              }}
            >
              <ContactDetailsModal
                contact={viewContact}
                onClose={handleCloseViewModal}
              />
            </div>
          )}

          {isImportOpen && (
            <ImportContactsModal
              onClose={() => setIsImportOpen(false)}
              onSuccess={() => {
                setRefreshKey((key) => key + 1);
                dispatch(getUniqueReferences({}));
                dispatch(getReferenceSummary());
              }}
            />
          )}

          {passContacts && (
            <SendPassModal
              contacts={passContacts}
              defaultEventId={
                passContacts.every(
                  (c) =>
                    c.editionEventId &&
                    c.editionEventId === passContacts[0].editionEventId
                )
                  ? passContacts[0].editionEventId
                  : ""
              }
              onClose={handleClosePass}
              onDone={handlePassDone}
            />
          )}

          {isDeleteOpen && (
            <div
              tabIndex={-1}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  handleCloseDeleteModal();
                }
              }}
            >
              <DeleteUserModal
                userName={deleteContactName}
                entityLabel="contact"
                note="Its booking (pass) in Manual Booking will also be deleted."
                onClose={handleCloseDeleteModal}
                onDelete={handleDeleteConfirm}
              />
            </div>
          )}
        </>
      }
    >
      <CommonPageHeader
        containerClassName="contactPage__topRow"
        title="Guest List"
        titleClassName="contactPage__pageTitle"
        titleStyle={{ textAlign: "start", display: "block" }}
        breadcrumb={
          <div className="contactPage__breadcrumb">
            <Link to="/dashboard" className="appBreadcrumbLink">Dashboard</Link>
            <span>-</span>
            <span className="contactPage__breadcrumbActive">Guest List</span>
          </div>
        }
        actions={
          <div className="contactPage__headerActions">
            <button
              type="button"
              className="contactPage__exportButton"
              onClick={() => setIsImportOpen(true)}
            >
              <FaFileCsv />
              Import CSV
            </button>

            <CommonExportButton
              onClick={handleExport}
              loading={exportLoading}
              // The Duplicate tab is a separate list, so exporting there would give the
              // whole (unfiltered) guest list - keep the button off on that tab.
              disabled={exportLoading || total === 0 || statusFilter === "duplicate"}
              label="Export Guest List"
              className="contactPage__exportButton"
              iconClassName="contactPage__exportIcon"
              iconLoadingClassName="contactPage__exportIcon contactPage__exportIcon--spinning"
            />

            <button
              type="button"
              className="contactPage__createButton"
              onClick={handleCreateClick}
            >
              <FaPlus />
              Create Contact
            </button>
          </div>
        }
      />

      <div className="contactPage__tableCard appCard">
        <div className="contactPage__statusTabs" role="tablist">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.countKey}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.value}
              className={`contactPage__statusTab contactPage__statusTab--${tab.countKey} ${
                statusFilter === tab.value ? "contactPage__statusTabActive" : ""
              }`}
              onClick={() => {
                setStatusFilter(tab.value);
                setHamperFilter("");
                setCurrentPage(1);
              }}
            >
              {tab.label}
              <span className="contactPage__statusTabCount">
                {statusCounts?.[tab.countKey] ?? 0}
              </span>
            </button>
          ))}
        </div>

        {statusFilter === "hamper" && (
          <div className="contactPage__statusTabs" role="tablist" aria-label="Hamper status">
            {HAMPER_TABS.map((tab) => (
              <button
                key={tab.countKey}
                type="button"
                role="tab"
                aria-selected={hamperFilter === tab.value}
                className={`contactPage__statusTab contactPage__statusTab--${tab.tone} ${
                  hamperFilter === tab.value ? "contactPage__statusTabActive" : ""
                }`}
                onClick={() => {
                  setHamperFilter(tab.value);
                  setCurrentPage(1);
                }}
              >
                {tab.label}
                <span className="contactPage__statusTabCount">{statusCounts?.[tab.countKey] ?? 0}</span>
              </button>
            ))}
          </div>
        )}

        {statusFilter === "duplicate" && (
          <DuplicateTab onChanged={() => setRefreshKey((key) => key + 1)} />
        )}

        {statusFilter !== "duplicate" && selectedCount > 0 && (
          <div className="contactPage__bulkBar">
            <span className="contactPage__bulkCount">
              {selectedCount} selected
            </span>

            <div className="contactPage__bulkButtons">
              <button
                type="button"
                className="contactPage__bulkBtn contactPage__bulkBtn--pending"
                disabled={statusBusy}
                onClick={() => handleChangeStatus(selectedContacts, "pending")}
              >
                <FaClock /> Pending
              </button>
              <button
                type="button"
                className="contactPage__bulkBtn contactPage__bulkBtn--approve"
                disabled={statusBusy}
                onClick={() => handleChangeStatus(selectedContacts, "approved")}
              >
                <FaCheck /> Approve
              </button>
              {selectedRejectable.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--reject"
                  disabled={statusBusy}
                  title={
                    selectedRejectable.length < selectedCount
                      ? "Only pending contacts can be rejected"
                      : "Reject the selected contacts"
                  }
                  onClick={() => handleChangeStatus(selectedRejectable, "rejected")}
                >
                  <FaTimes /> Reject ({selectedRejectable.length})
                </button>
              )}
              {selectedCancellable.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--reject"
                  disabled={statusBusy}
                  title="Cancel the pass of the selected approved guests"
                  onClick={() => handleCancelPass(selectedCancellable)}
                >
                  <FaTimes /> Cancel Pass ({selectedCancellable.length})
                </button>
              )}
              {selectedCancellable.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--approve"
                  disabled={statusBusy || !!resendBusyId}
                  title="Send the same pass again on WhatsApp"
                  onClick={() => handleResendPass(selectedCancellable)}
                >
                  <FaWhatsapp /> {resendBusyId === "bulk" ? "Sending..." : `Resend Pass (${selectedCancellable.length})`}
                </button>
              )}
              {selectedWithPass.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--reject"
                  disabled={statusBusy}
                  title="Delete the booking (pass) of the selected guests"
                  onClick={() => handleDeleteBooking(selectedWithPass)}
                >
                  <FaTimes /> Delete Booking ({selectedWithPass.length})
                </button>
              )}
              {selectedApproved.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--whatsapp"
                  disabled={statusBusy}
                  title={
                    selectedApproved.length < selectedCount
                      ? "Only approved contacts will receive the pass"
                      : "Send pass on WhatsApp"
                  }
                  onClick={() => handleOpenPass(selectedApproved)}
                >
                  <FaWhatsapp /> Send Pass ({selectedApproved.length})
                </button>
              )}
              {selectedHamperAddable.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--hamper"
                  disabled={statusBusy}
                  title="Add the selected approved guests to the Hamper tab"
                  onClick={() => handleHamper(selectedHamperAddable, "add")}
                >
                  <FaGift /> Add to Hamper ({selectedHamperAddable.length})
                </button>
              )}
              {selectedHamperUnsent.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--approve"
                  disabled={statusBusy}
                  onClick={() => handleHamper(selectedHamperUnsent, "sent")}
                >
                  <FaCheck /> Hamper Sent ({selectedHamperUnsent.length})
                </button>
              )}
              {selectedHamperSent.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--pending"
                  disabled={statusBusy}
                  onClick={() => handleHamper(selectedHamperSent, "notSent")}
                >
                  <FaClock /> Hamper Not Sent ({selectedHamperSent.length})
                </button>
              )}
              {selectedInHamper.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--reject"
                  disabled={statusBusy}
                  onClick={() => handleHamper(selectedInHamper, "remove")}
                >
                  <FaTimes /> Remove from Hamper ({selectedInHamper.length})
                </button>
              )}
              {selectedRemindable.length > 0 && (
                <button
                  type="button"
                  className="contactPage__bulkBtn contactPage__bulkBtn--reminder"
                  disabled={statusBusy || reminderBusy}
                  title={
                    selectedRemindable.length < selectedCount
                      ? "Only approved guests will get the reminder"
                      : "Ask the selected guests to confirm attendance"
                  }
                  onClick={() => handleSendReminder(selectedRemindable)}
                >
                  <FaBell /> {reminderBusy ? "Sending..." : `Send Reminder (${selectedRemindable.length})`}
                </button>
              )}
              <button
                type="button"
                className="contactPage__bulkBtn contactPage__bulkBtn--card"
                disabled={statusBusy || reminderBusy || cardBusy}
                title="Send the invitation card (with the guest's name) on WhatsApp"
                onClick={() => handleSendInvitationCard(selectedContacts)}
              >
                <FaWhatsapp /> {cardBusy ? "Sending..." : `Send Invitation Card (${selectedCount})`}
              </button>
              <button
                type="button"
                className="contactPage__bulkBtn contactPage__bulkBtn--clear"
                onClick={clearSelection}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {statusFilter !== "duplicate" && (<>
        <div className="contactPage__tableControls">
          <CommonSelect
            className="contactPage__rowsSelect"
            value={rowsPerPage}
            onChange={(e) => {
              setRowsPerPage(Number(e.target.value));
              setCurrentPage(1);
            }}
            options={ROWS_PER_PAGE_OPTIONS}
          />

          <CommonSearch
            containerClassName="contactPage__searchBox"
            inputClassName="contactPage__searchInput"
            icon={<FaSearch />}
            type="text"
            placeholder="Search..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
              }
            }}
          />

          <CommonSelect
            className="contactPage__filterSelect"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="All Company Categories"
            options={categoryFilterOptions}
          />

          <MultiSelect
            value={referenceFilter}
            onChange={(next) => {
              setReferenceFilter(next);
              setCurrentPage(1);
            }}
            placeholder="All References"
            searchPlaceholder="Search reference..."
            loading={uniqueReferencesLoading}
            options={sortedReferenceFilterOptions}
          />

          <MultiSelect
            value={areaFilter}
            onChange={(next) => {
              setAreaFilter(next);
              setCurrentPage(1);
            }}
            placeholder="All Areas"
            searchPlaceholder="Search area..."
            loading={uniqueAreasLoading}
            options={areaFilterOptions}
          />

          <CommonSelect
            className="contactPage__filterSelect"
            value={rsvpFilter}
            onChange={(e) => {
              setRsvpFilter(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="All Attendance"
            options={RSVP_FILTER_OPTIONS}
          />
        </div>

        <div className="contactPage__tableWrapper" ref={tableWrapperRef}>
          <CommonTable
            columns={contactTableColumns}
            data={contacts}
            rowKey="_id"
            loading={loading && contacts.length === 0}
            loadingMessage="Loading contacts..."
            error={error}
            errorMessage="Failed to load contacts."
            emptyMessage={
              <CommonEmptyState
                wrapperClassName="contactPage__stateWrap"
                textClassName="contactPage__stateText"
                message="No contacts found."
              />
            }
            stateCellClassName="contactPage__stateCell"
            stateCellStyle={{}}
            rowClassName={(contact) =>
              openActionMenuId === contact._id ? "contactPage__rowActive" : ""
            }
            tableClassName="contactPage__table"
            thContentClassName="contactPage__thContent"
            sortIconClassName="contactPage__sortIcon"
          />
        </div>

        {/* pagination */}
        <CommonPagination
          currentPage={currentPage}
          totalPages={resolvedTotalPages}
          rangeStart={total === 0 ? 0 : startIndex + 1}
          rangeEnd={endIndex}
          totalItems={total}
          showControls={total > rowsPerPage}
          onPageSelect={(page) => setCurrentPage(page)}
          onPrevious={goToPreviousPage}
          onNext={goToNextPage}
          prevDisabled={currentPage === 1}
          nextDisabled={currentPage === resolvedTotalPages}
        />
        </>)}
      </div>
    </CommonListLayout>
  );
}