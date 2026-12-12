import { useState, useRef, useEffect, useMemo } from "react";
import { useDispatch, useSelector } from "react-redux";
import { DateRange } from "react-date-range";
import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";
import "../assets/CSS/EntryReport.css";
import CommonSearch from "../Components/CommonSearch";
import CommonSelect from "../Components/CommonSelect";
import { useGlobalEvent } from "../context/EventContext";
import CommonPagination from "../Components/CommonPagination";
import CommonExportButton from "../Components/CommonExportButton";
import CommonPageHeader from "../Components/CommonPageHeader";
import CommonListLayout from "../Components/CommonListLayout";
import CommonLoader from "../Components/CommonLoader";
import CommonEmptyState from "../Components/CommonEmptyState";
import AddToEventHistoryModal from "../Components/AddToEventHistoryModal";
// Existing entryReport redux architecture — adjust path if your thunk file
// lives elsewhere; it must resolve to the existing entryReportThunk.js.
import {
  getActiveEvents,
  getAllEntryReport,
  exportEntryReport,
} from "../redux/entryReport/entryReportThunk";
import { clearEntryReportState } from "../redux/entryReport/entryReportSlice";
// Existing qr redux slice — the same selector QRScannerModal already reads
// to know a check-in just succeeded. Reused here purely to trigger a
// refetch; QRScannerModal's own scanning/verification logic is untouched.
import { selectCheckInSuccess } from "../redux/qr/qrSlice";
// Existing event redux slice — selectDeletedEventId/Version are the same
// kind of "something changed elsewhere" signal as selectCheckInSuccess
// above, fed by the Event Management page's existing deleteEvent thunk.
// Reused here purely to trigger a refetch/clear; Event.jsx's own delete
// flow is untouched.
import {
  selectDeletedEventId,
  selectDeletedEventVersion,
} from "../redux/event/eventSlice";
import { showSuccess, showError } from "../utilits/toast";
import useEventExpiryRefetch from "../hooks/useEventExpiryRefetch";
import { FaSort } from "react-icons/fa";
import { Link } from "react-router-dom";
import { saveBlob, XLSX_MIME } from "../utilits/download";
import { ALL_ROWS_OPTION } from "../utilits/rowsPerPage";

// Options for the "rows per page" select. Lives in the page (not inside
// CommonSelect) since CommonSelect must never hardcode page-specific options.
const ROWS_PER_PAGE_OPTIONS = [5, 10, 20, 50, 100].map((n) => ({
  value: n,
  label: String(n),
}));
ROWS_PER_PAGE_OPTIONS.push(ALL_ROWS_OPTION);

// Formats a Date object as "DD-MM-YYYY" — used for all frontend date
// display (date-range filter input, popup footer, export filename). Does
// NOT touch the API date format (see formatDateForApi below).
const formatDate = (date) => {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${dd}-${mm}-${yyyy}`;
};

// Formats a Date object as "YYYY-MM-DD" — used for the startDate/endDate
// query params sent to the entry-report API.
const formatDateForApi = (date) => {
  if (!date) return "";
  const d = new Date(date);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

// Formats a date-only API value (e.g. passDate) as "DD-MM-YYYY", with no
// time component. Returns "-" for missing or invalid values. Reuses
// formatDate so there's a single date-display helper in the file.
const formatDateOnly = (value) => {
  if (!value) return "-";
  const formatted = formatDate(value);
  return formatted || "-";
};

// The API sends pass dates as plain IST calendar days ("YYYY-MM-DD" — the
// dates the ticket type allows entry on). These helpers convert between
// that key format and the calendar's local Date cells without any
// timezone shifting: a key and the calendar cell showing that same
// day-of-month always map to each other.
const dateKeyToDate = (key) => {
  const [y, m, d] = String(key).split("-").map(Number);
  return new Date(y, m - 1, d);
};

const formatDateKey = (key) => {
  const [y, m, d] = String(key).split("-");
  return `${d}-${m}-${y}`;
};

// Pass Date cell: every date the ticket's ticket type allows (e.g.
// "14-08-2026, 15-08-2026"); falls back to the ticket's single stored
// passDate for rows without ticket-type dates.
const formatPassDates = (row) => {
  if (Array.isArray(row?.passDates) && row.passDates.length > 0) {
    return row.passDates.map(formatDateKey).join(", ");
  }
  return row?.passDate ? formatDateOnly(row.passDate) : "-";
};

// Formats any API date/time value as "DD-MM-YYYY, <local time>". Returns
// "-" for missing or invalid values so nothing renders as "Invalid Date".
const formatDateTime = (value) => {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  const datePart = formatDate(d);
  const timePart = d.toLocaleTimeString();
  return `${datePart}, ${timePart}`;
};

// Table columns mapped 1:1 to the real Entry Report API response fields.
// Single-QR flow: guests are NOT registered one by one any more, so the
// person on each row is the BOOKING's guest (name / company / mobile) and
// one row = one scanned pass. "Guests" is how many people that single scan
// admitted; "Invitation ID" is the 8-digit code printed on the guest's pass.
// (The old "Profile" photo column is gone - there is no attendee photo.)
const COLUMNS = [
  "#",
  "Name",
  "Company/ Brand",
  "Mobile Number",
  "Guests",
  "Scanned By",
  "Scanned At",
  "Booking Id",
  "Invitation ID",
  "QR Code",
  "Pass Date",
];

export default function EntryReport() {
  const [bookingId, setBookingId] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [name, setName] = useState("");
  const [invitationId, setInvitationId] = useState("");
  const [dateRange, setDateRange] = useState("");
  const [apiStartDate, setApiStartDate] = useState("");
  const [apiEndDate, setApiEndDate] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);

  const dispatch = useDispatch();

  // The event the user has picked from the Event dropdown. Starts empty
  // on purpose — the report is never auto-locked to the first/only event
  // returned by the API; the user must actively select one.
  // The event is the one picked in the header dropdown (same on every page).
  const { effectiveEventId: selectedEventId } = useGlobalEvent();
  const setSelectedEventId = () => {};
  const eventId = selectedEventId;

  // Tracks whether an event selection is "in effect" — either the user
  // explicitly changed the dropdown (see handleEventChange), or it's still
  // sitting on the default "All Events" option, which itself counts as a
  // selection now. Starts true (not false) specifically because the
  // dropdown's default value is already "All Events": the report should
  // show every active event's entries on first load, the same way it
  // will after the user manually re-picks "All Events" later — no click
  // or explicit change required just because it's the initial render.
  const [hasSelectedEvent, setHasSelectedEvent] = useState(true);

  // Existing entryReport slice state — no new/duplicate state is created here.
  const {
    entryReports,
    pagination,
    event: entryReportEvent,
    activeEvents,
    activeEventsLoading,
    activeEventsError,
    allowedPassDates,
    loading,
    exportLoading,
    error,
  } = useSelector((state) => state.entryReport);

  const rows = entryReports ?? [];

  // ================= ADD TO EVENT HISTORY (checkbox selection) =================
  // Only an admin can save to Event History (the backend route is
  // admin-only), so the checkbox column and the button are hidden for a
  // Checker. Entries are ticked per row (or the whole page via the header
  // checkbox); when nothing is filtered, "Select all N entries" also lets
  // the admin pick every entry of the event across all pages.
  const authProfile = useSelector((state) => state.auth.profile);
  const authUser = useSelector((state) => state.auth.user);
  const currentRole = authProfile?.role ?? authUser?.role;
  // Guest / Crew tab. Crew is staff: their entries are listed separately and
  // can never be added to Event History (no tick boxes, no button).
  const [entryType, setEntryType] = useState("guest");
  const canAddToHistory = currentRole === "admin" && entryType === "guest";

  const [selectedIds, setSelectedIds] = useState([]);
  const [selectAllEntries, setSelectAllEntries] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // The dropdown option matching the currently selected event, used as a
  // fallback for the event end time below before the entry-report API's
  // own response (entryReportEvent) has arrived for that event.
  const selectedEventOption = activeEvents.find(
    (evt) => evt?._id === selectedEventId
  ) ?? null;

  // The selected event's end time — only used to auto-refetch when that
  // event expires (useEventExpiryRefetch below). The Pass Date picker no
  // longer uses the event's start/end range; it uses the ticket types'
  // allowed dates (see passDateMin/passDateMax below).
  const eventEndDate =
    entryReportEvent?._id === selectedEventId && entryReportEvent?.endDateTime
      ? new Date(entryReportEvent.endDateTime)
      : selectedEventOption?.endDateTime
        ? new Date(selectedEventOption.endDateTime)
        : null;

  // Pass Date picker: ONLY the dates the ticket types of the selected
  // event scope allow (TicketType.allowDates) can be picked — every other
  // day, including days inside the event's own range that no ticket type
  // allows, is disabled. Works for "All Events" too (the union of every
  // active event's ticket-type dates), which the old event-date-range
  // based picker could not: it stayed disabled until one event was chosen.
  const allowedDateKeys = useMemo(
    () => new Set(allowedPassDates ?? []),
    [allowedPassDates]
  );
  const passDateMin = allowedPassDates?.length
    ? dateKeyToDate(allowedPassDates[0])
    : null;
  const passDateMax = allowedPassDates?.length
    ? dateKeyToDate(allowedPassDates[allowedPassDates.length - 1])
    : null;

  // Snapshot of the filters actually sent with the most recently
  // *dispatched* entry-report list request — i.e. exactly what the rows
  // currently on screen were fetched with. Export reads from this (see
  // handleExport) instead of the raw filter state below, because the raw
  // state updates on every keystroke (Booking Id/Invitation Id/Name/Mobile
  // Number inputs, and the debounced toolbar Search box) and can therefore
  // hold edits the user hasn't actually applied yet via Search/Reset/etc.
  const appliedFiltersRef = useRef({
    type: "guest",
    eventId: "",
    bookingId: "",
    invitationId: "",
    name: "",
    mobileNumber: "",
    search: "",
    startDate: "",
    endDate: "",
  });

  // Builds the API params from the current filter values, matching the
  // entry-report backend's query contract exactly.
  const buildEntryReportParams = (
    targetPage = 1,
    customLimit = pageSize
  ) => {
    const params = {
      page: targetPage,
      limit: customLimit,
      type: entryType,
    };

    // eventId is a required query param for the entry-report API (see the
    // fetch effect below and handleExport, which already sends it). It was
    // never being added here, so every list request — initial load, search,
    // filters, pagination, and rows-per-page — was missing it.
    if (eventId) params.eventId = eventId;

    if (bookingId) params.bookingId = bookingId;
    if (invitationId) params.invitationId = invitationId;
    if (name) params.name = name;
    if (mobileNumber) params.mobileNumber = mobileNumber;
    if (apiStartDate) params.startDate = apiStartDate;
    if (apiEndDate) params.endDate = apiEndDate;
    if (searchTerm) params.search = searchTerm;

    // Every call site of buildEntryReportParams dispatches a list request
    // with exactly these params right after calling it, so this is the
    // single place to record the "last applied" snapshot Export relies on.
    appliedFiltersRef.current = {
      type: entryType,
      eventId: eventId || "",
      bookingId: bookingId || "",
      invitationId: invitationId || "",
      name: name || "",
      mobileNumber: mobileNumber || "",
      search: searchTerm || "",
      startDate: apiStartDate || "",
      endDate: apiEndDate || "",
    };

    return params;
  };

  // Pagination values as returned by the API: { page, limit, total, totalPages }
  const currentPage = pagination?.page ?? page;
  const limit = pagination?.limit ?? pageSize;
  const totalPages = pagination?.totalPages ?? 1;
  const totalRecords = pagination?.total ?? rows.length;

  // History is saved for ONE event at a time, so ticks only make sense
  // while an event is selected; changing the event drops them.
  useEffect(() => {
    setSelectedIds([]);
    setSelectAllEntries(false);
  }, [eventId, entryType]);

  const hasActiveFilters = Boolean(
    bookingId ||
      invitationId ||
      name ||
      mobileNumber ||
      searchTerm ||
      apiStartDate ||
      apiEndDate
  );

  // "Select all N entries" means every entry of the event, so it can't
  // stay on while a filter narrows the list.
  useEffect(() => {
    if (hasActiveFilters && selectAllEntries) {
      setSelectAllEntries(false);
      setSelectedIds([]);
    }
  }, [hasActiveFilters, selectAllEntries]);

  const pageRowIds = rows.map((row) => row?._id).filter(Boolean);
  const selectedIdSet = new Set(selectedIds);
  const isRowSelected = (id) => selectAllEntries || selectedIdSet.has(id);
  const allPageSelected =
    pageRowIds.length > 0 && pageRowIds.every((id) => isRowSelected(id));
  const somePageSelected = pageRowIds.some((id) => isRowSelected(id));
  const selectedCount = selectAllEntries ? totalRecords : selectedIds.length;
  const canSelectRows = canAddToHistory && Boolean(eventId);

  const clearSelection = () => {
    setSelectedIds([]);
    setSelectAllEntries(false);
  };

  const handleToggleRow = (id) => {
    if (selectAllEntries) {
      // Unticking one row leaves "select all" mode: keep this page's other
      // rows ticked, drop the one that was unticked.
      setSelectAllEntries(false);
      setSelectedIds(pageRowIds.filter((rowId) => rowId !== id));
      return;
    }

    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleTogglePage = () => {
    if (allPageSelected) {
      if (selectAllEntries) {
        clearSelection();
      } else {
        setSelectedIds((prev) => prev.filter((id) => !pageRowIds.includes(id)));
      }
      return;
    }

    setSelectedIds((prev) => [...new Set([...prev, ...pageRowIds])]);
  };

  const columnCount = COLUMNS.length + (canAddToHistory ? 1 : 0);

  // Populate the Event dropdown on load with every currently active/valid
  // event the logged-in user is allowed to view. This is the only place
  // the event list is fetched from — the dropdown always reflects exactly
  // this list, never a single first/default event.
  //
  // clearEntryReportState() runs first and is the actual fix for stale
  // Entry Report data surviving a deleted event: entryReports/pagination/
  // event live in Redux, not component state, so they don't reset when
  // this page unmounts (e.g. navigating to Event Management) and don't
  // get cleared just because selectedEventId resets to "" on the next
  // mount. Without this, a remount after deleting the currently-viewed
  // event would still render its old rows, because the table only checks
  // rows.length — never selectedEventId — before rendering (see the
  // Empty state / Data rows blocks below). This is a plain synchronous
  // reducer action (no API call), so it adds no extra network request.
  useEffect(() => {
    dispatch(clearEntryReportState());
    dispatch(getActiveEvents());
  }, [dispatch]);

  // Fetch entry report data whenever there's an event selection "in
  // effect" — a specific event, or the default/explicit "All Events".
  // Two cases trigger a fetch:
  //  - eventId is truthy: fetch that specific event's report (unchanged).
  //  - eventId is empty AND hasSelectedEvent is true (true by default,
  //    since the dropdown itself defaults to "All Events"): fetch the
  //    report for all active events. buildEntryReportParams already
  //    omits eventId from the params whenever it's falsy, which is the
  //    existing "all events" contract getAllEntryReport/handleReset
  //    already rely on, so this reuses that same thunk/params rather
  //    than adding a new one.
  // This now runs on initial mount too (eventId "" + hasSelectedEvent
  // true), so the table shows every active event's entries immediately
  // on page load, matching the dropdown's own default — not just after
  // the user explicitly re-selects "All Events" later.
  useEffect(() => {
    if (!eventId && !hasSelectedEvent) return;

    dispatch(getAllEntryReport(buildEntryReportParams(1)));

  }, [eventId, hasSelectedEvent, entryType, dispatch]);

  // If the selected event disappears from the dropdown's own list (goes
  // Inactive/Expired) while the user is already on this page, deselect it
  // and clear the old rows/pagination explicitly — otherwise they'd keep
  // showing as if that event were still valid. Only acts once activeEvents
  // has actually loaded at least once, so it can't fire on the very first
  // render before the list has arrived.
  const prevEventIdRef = useRef(eventId);
  useEffect(() => {
    if (activeEventsLoading) return;

    const stillActive =
      !eventId || activeEvents.some((evt) => evt?._id === eventId);

    if (prevEventIdRef.current && !stillActive) {
      setSelectedEventId("");
      dispatch(clearEntryReportState());
    }
    prevEventIdRef.current = eventId;
  }, [eventId, activeEvents, activeEventsLoading, dispatch]);

  // Auto-refetch when the selected event's own end time is reached, so
  // this page reflects Active -> Inactive/Expired automatically while the
  // user stays on it — no manual browser refresh, no polling. Re-requests
  // the active-events list (so an expired event drops out of the
  // dropdown) and the entry report list for the current page/filters (not
  // a reset), using the exact same thunks/params the rest of this page
  // already uses.
  useEventExpiryRefetch(eventEndDate ? eventEndDate.getTime() : null, () => {
    dispatch(getActiveEvents());
    if (eventId) {
      dispatch(getAllEntryReport(buildEntryReportParams(currentPage)));
    }
  });

  // Auto-refresh when a Checker's QR scan successfully checks a ticket in,
  // so a newly-scanned entry shows up here immediately instead of requiring
  // a manual page refresh. checkInSuccess comes from the existing qr redux
  // slice — the exact same flag QRScannerModal already reads after
  // dispatch(checkInQr(...)).unwrap() succeeds — so this fires whenever a
  // check-in completes anywhere in the app while this page is mounted,
  // without needing any change to the scanner/verification flow itself.
  // Refetches with the currently applied filters/page (not a reset), same
  // as every other refetch on this page.
  const checkInSuccess = useSelector(selectCheckInSuccess);
  const prevCheckInSuccessRef = useRef(false);
  useEffect(() => {
    if (checkInSuccess && !prevCheckInSuccessRef.current && eventId) {
      dispatch(getAllEntryReport(buildEntryReportParams(currentPage)));
    }
    prevCheckInSuccessRef.current = checkInSuccess;
  }, [checkInSuccess, eventId, dispatch, currentPage]);

  // Auto-refresh when an event is deleted from the Event Management page
  // *while this component stays mounted* (e.g. a future in-page delete
  // action that doesn't navigate away). The far more common path — delete
  // on the Event page, then navigate back here — is handled by the
  // clearEntryReportState() in the mount effect above instead, since this
  // component (and this effect) doesn't exist yet at the moment that
  // deletion happens. deletedEventVersion (not just the id) is what's
  // watched, so a second delete of a previously-seen id still triggers
  // this. Two cases:
  //  - The deleted event is the one currently selected here: the old
  //    rows/pagination are no longer valid for anything, so clear them the
  //    same way the "event went Inactive/Expired" effect above already
  //    does, and drop the dropdown selection.
  //  - Some other event was deleted: this page's own rows are unaffected,
  //    but the dropdown list itself is stale, so just refresh it — same
  //    thunk the mount effect and the expiry refetch already use.
  const deletedEventId = useSelector(selectDeletedEventId);
  const deletedEventVersion = useSelector(selectDeletedEventVersion);
  const prevDeletedEventVersionRef = useRef(deletedEventVersion);
  useEffect(() => {
    if (deletedEventVersion === prevDeletedEventVersionRef.current) return;
    prevDeletedEventVersionRef.current = deletedEventVersion;

    if (deletedEventId && deletedEventId === eventId) {
      setSelectedEventId("");
      dispatch(clearEntryReportState());
    }
    dispatch(getActiveEvents());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deletedEventVersion]);

  // Skips the very first run of the toolbar-search effect (mount) and any
  // run caused by handleReset/handleSearch programmatically clearing or
  // resubmitting searchTerm, since those already dispatch their own fetch.
  const skipSearchEffectRef = useRef(true);
  // Lets handleSearch/handleReset cancel a pending debounced search so a
  // stale duplicate call can't fire a few hundred ms after an explicit
  // Search/Reset click.
  const searchDebounceTimerRef = useRef(null);

  // Toolbar "Search..." box — previously kept in React state only and
  // never sent to the backend. Debounced so it doesn't fire on every
  // keystroke, and always resets to page 1 like the main Search button.
  useEffect(() => {
    if (skipSearchEffectRef.current) {
      skipSearchEffectRef.current = false;
      return;
    }
    if (!eventId) return;

    searchDebounceTimerRef.current = setTimeout(() => {
      setPage(1);
      dispatch(getAllEntryReport(buildEntryReportParams(1)));
    }, 400);

    return () => clearTimeout(searchDebounceTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  // Change page while keeping the currently applied filters intact.
  const handlePageSizeChange = (e) => {
    const newSize = Number(e.target.value);

    setPageSize(newSize);
    setPage(1);

    dispatch(
      getAllEntryReport(
        buildEntryReportParams(1, newSize)
      )
    );
  };



  const [showDatePicker, setShowDatePicker] = useState(false);
  const [committedRange, setCommittedRange] = useState(null);
  const [tempRange, setTempRange] = useState([
    {
      startDate: passDateMin || new Date(),
      endDate: passDateMax || new Date(),
      key: "selection",
    },
  ]);

  // Once the API returns the allowed pass dates for the selected event
  // scope, re-center the calendar on them (unless the user has already
  // committed a custom selection).
  useEffect(() => {
    if (committedRange) return;
    if (!passDateMin || !passDateMax) return;
    setTempRange([
      {
        startDate: passDateMin,
        endDate: passDateMax,
        key: "selection",
      },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passDateMin?.getTime(), passDateMax?.getTime()]);

  // date picker
  const toggleDatePicker = () => {
    // Never open an unrestricted calendar: only allow opening once the
    // allowed pass dates are known, since which dates are selectable
    // depends on them.
    if (!passDateMin || !passDateMax) return;

    setShowDatePicker((prev) => {
      const next = !prev;
      if (next) {
        // Reopen with the last committed selection, if any
        setTempRange(
          committedRange || [
            {
              startDate: passDateMin,
              endDate: passDateMax,
              key: "selection",
            },
          ]
        );
      }
      return next;
    });
  };
  // date range
  const handleDateRangeChange = (item) => {
    setTempRange([item.selection]);
  };
  // apply date changes
  const handleApplyDateRange = () => {
    setCommittedRange(tempRange);
    setDateRange(
      `${formatDate(tempRange[0].startDate)} - ${formatDate(
        tempRange[0].endDate
      )}`
    );
    setApiStartDate(formatDateForApi(tempRange[0].startDate));
    setApiEndDate(formatDateForApi(tempRange[0].endDate));
    setShowDatePicker(false);
  };
  // cancel date changes
  const handleCancelDateRange = () => {
    if (committedRange) {
      setTempRange(committedRange);
    }
    setShowDatePicker(false);
  };
  // event selection
  const handleEventChange = (e) => {
    const newEventId = e.target.value;

    if (searchDebounceTimerRef.current) clearTimeout(searchDebounceTimerRef.current);
    // Avoid a redundant fetch from the toolbar-search effect below firing
    // on top of the event-selection effect's own fetch.
    skipSearchEffectRef.current = true;

    setSelectedEventId(newEventId);
    // Marks this as a real, explicit user selection (as opposed to the
    // initial mount, where selectedEventId also happens to be ""). This
    // is what allows the fetch effect above to auto-load all events'
    // reports when newEventId is empty, without requiring a Search click.
    setHasSelectedEvent(true);

    // Reset the previously selected date range so a prior event's dates
    // are never carried over and applied against the newly selected
    // event — the date picker re-centers on the new event's own allowed
    // pass dates once they arrive (see the passDateMin/passDateMax
    // effect below).
    setDateRange("");
    setApiStartDate("");
    setApiEndDate("");
    setCommittedRange(null);
    setShowDatePicker(false);

    setPage(1);

    if (!newEventId) {
      // All Events selected: clear whatever the previously selected
      // single event's table/pagination were showing immediately, so no
      // stale single-event rows flash on screen while the "All Events"
      // request below is in flight. This is a plain synchronous reducer
      // action (no API call), so it doesn't add an extra network request
      // or race with the fetch that follows.
      dispatch(clearEntryReportState());
    }
    // Either way (a specific event or All Events), the eventId/
    // hasSelectedEvent-driven fetch effect above now picks this change up
    // on its own and dispatches getAllEntryReport — no Search click, and
    // no duplicate dispatch needed here.
  };
  // search
  const handleSearch = () => {
    if (searchDebounceTimerRef.current) clearTimeout(searchDebounceTimerRef.current);
    setPage(1);

    dispatch(
      getAllEntryReport(
        buildEntryReportParams(1)
      )
    );
  };
  // reset
  const handleReset = () => {
    if (searchDebounceTimerRef.current) clearTimeout(searchDebounceTimerRef.current);
    // Clearing searchTerm below would otherwise re-trigger the debounced
    // search effect and fire a second, redundant request.
    skipSearchEffectRef.current = true;

    setBookingId("");
    setMobileNumber("");
    setName("");
    setInvitationId("");
    setSearchTerm("");
    clearSelection();
    setDateRange("");
    setApiStartDate("");
    setApiEndDate("");
    setCommittedRange(null);
    setTempRange([
      {
        startDate: passDateMin || new Date(),
        endDate: passDateMax || new Date(),
        key: "selection",
      },
    ]);
    setShowDatePicker(false);
    setPage(1);
    // Reload default (unfiltered) data for the active event. Built inline
    // (not via buildEntryReportParams) because the filter state setters
    // above haven't committed yet in this closure — only page/limit/eventId
    // are needed for a reset. eventId must still be included since it's a
    // required query param.
    dispatch(
      getAllEntryReport({
        page: 1,
        limit: pageSize,
        type: entryType,
        ...(eventId ? { eventId } : {}),
      })
    );

    // Reset bypasses buildEntryReportParams (see comment above), so the
    // "last applied filters" snapshot Export relies on has to be cleared
    // here explicitly too — otherwise Export would keep using whatever
    // filters were applied before Reset was clicked.
    appliedFiltersRef.current = {
      type: entryType,
      eventId: eventId || "",
      bookingId: "",
      invitationId: "",
      name: "",
      mobileNumber: "",
      search: "",
      startDate: "",
      endDate: "",
    };
  };
  // export
  const handleExport = async () => {
    if (exportLoading) return;

    // Export must reflect exactly the filters currently applied to the
    // table (the last ones actually sent to the list API) — never the raw
    // filter-input state directly, since that updates on every keystroke
    // and can be ahead of what's been applied via Search/Reset/etc.
    const resultAction = await dispatch(
      exportEntryReport({ ...appliedFiltersRef.current })
    );

    if (exportEntryReport.fulfilled.match(resultAction)) {
      saveBlob(
        new Blob([resultAction.payload], { type: XLSX_MIME }),
        `entry-report-${formatDate(new Date())}.xlsx`
      );

      showSuccess("Entry report exported successfully.");
    } else if (exportEntryReport.rejected.match(resultAction)) {
      // resultAction.payload is always a safe string here — the thunk uses
      // rejectWithValue(error?.response?.data?.message || "Failed to export
      // entry report"), never the raw error/response object.
      showError(resultAction.payload || "Failed to export entry report");
    }
  };

  // Human-readable error message — never render the raw error value directly
  // in JSX since it could be an object depending on how the API/thunk fails.
  const errorMessage =
    typeof error === "string"
      ? error
      : error
        ? "Failed to load entry reports. Please try again."
        : "";
  // Show backend failures to the user as a toast as well (the table also
  // shows its inline error state). The message is already the backend's own
  // text, extracted by getApiErrorMessage in the thunks. Effects depend on
  // the error value itself: pending resets it to null, so each new failure
  // is announced once, and a retry that fails again is announced again.
  useEffect(() => {
    if (!error) return;
    showError(
      typeof error === "string"
        ? error
        : "Failed to load entry reports. Please try again."
    );
  }, [error]);

  // The Event dropdown's own load failure was stored in the slice but never
  // shown anywhere, so an empty dropdown gave no clue why.
  useEffect(() => {
    if (!activeEventsError) return;
    showError(
      typeof activeEventsError === "string"
        ? activeEventsError
        : "Failed to load events. Please try again."
    );
  }, [activeEventsError]);

  // Pagination
  const startIndex =
    totalRecords === 0 ? 0 : (currentPage - 1) * limit;

  const endIndex = Math.min(
    currentPage * limit,
    totalRecords
  );

  // Single source of truth for page navigation: updates local page state
  // (used as the fallback for currentPage before the API responds) and
  // requests that page with the currently applied filters intact.
  const handlePageChange = (targetPage) => {
    if (loading || targetPage === currentPage) return;
    if (targetPage < 1 || (totalPages && targetPage > totalPages)) return;

    setPage(targetPage);
    dispatch(getAllEntryReport(buildEntryReportParams(targetPage)));
  };

  const goToPreviousPage = () => {
    if (currentPage > 1 && !loading) {
      handlePageChange(currentPage - 1);
    }
  };

  const goToNextPage = () => {
    if (currentPage < totalPages && !loading) {
      handlePageChange(currentPage + 1);
    }
  };

  // If filtering/search shrinks the result set so the current page no
  // longer exists, automatically fall back to the last valid page.
  useEffect(() => {
    if ((!eventId && !hasSelectedEvent) || loading) return;
    if (totalRecords === 0) return;
    if (currentPage > totalPages) {
      const validPage = Math.max(1, totalPages);
      setPage(validPage);
      dispatch(getAllEntryReport(buildEntryReportParams(validPage)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalPages, totalRecords]);
  return (
    <CommonListLayout
      pageClassName="erPage_wrapper"
      mainAreaClassName="erPageMainArea"
      contentClassName="erPage__container"
      headerTitle="Entry Report"
    >
      {/* Title + Breadcrumb */}
      <CommonPageHeader
        containerClassName="erPage__titleBlock"
        title="Entry Report"
        titleClassName="erPage__title"
        breadcrumb={
          <div className="erPage__breadcrumb">
            <Link to="/dashboard"><span style={{color:"#9a9ca8"}}>Dashboard</span></Link>
            <span className="erPage__breadcrumbSep">-</span>
            <span className="erPage__breadcrumbItem erPage__breadcrumbItem--active">
              Entry Report
            </span>
          </div>
        }
      />

      {/* Filters Card */}
      <div className="erPage__card erPage__filtersCard appCard">
        <div className="erPage__filtersRow erPage__filtersRow--fields">
          <input
            type="text"
            className="erPage__input"
            placeholder="Booking Id"
            value={bookingId}
            onChange={(e) => setBookingId(e.target.value)}
          />
          <input
            type="text"
            className="erPage__input"
            placeholder="Mobile Number"
            value={mobileNumber}
            onChange={(e) => setMobileNumber(e.target.value)}
          />
          <input
            type="text"
            className="erPage__input"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="erPage__filtersRow erPage__filtersRow--fields">
          {/* Event dropdown — lists every currently active/valid event
                  the logged-in user is allowed to view (see
                  getActiveEvents). Defaults to "All Events" (empty value),
                  and the report loads every active event's entries for
                  that default automatically — the user isn't required to
                  pick a specific event or click Search first. */}
          <div className="erPage__dateRangeWrapper">
            <input
              type="text"
              className="erPage__input"
              placeholder="Pass Date"
              title={
                passDateMin
                  ? "Only dates allowed by the ticket types can be selected"
                  : "No pass dates available"
              }
              value={dateRange}
              readOnly
              disabled={!passDateMin || !passDateMax}
              onClick={toggleDatePicker}
            />
            {showDatePicker && (
              <>
                {/* Full-viewport click-catcher, same approach as
                        Booking.jsx's date popup: closing on outside-click
                        this way needs no ref/mousedown-listener bookkeeping
                        — anywhere outside the popup itself is this overlay. */}
                <div
                  className="erPage__dateRangeOverlay"
                  onClick={handleCancelDateRange}
                />
                <div className="erPage__dateRangePopup">
                  <DateRange
                    ranges={tempRange}
                    onChange={handleDateRangeChange}
                    months={2}
                    direction="horizontal"
                    showMonthAndYearPickers={true}
                    showDateDisplay={false}
                    moveRangeOnFirstSelection={false}
                    minDate={passDateMin || undefined}
                    maxDate={passDateMax || undefined}
                    // Only ticket-type allowed dates are selectable; every
                    // other day is greyed out and can't be clicked.
                    disabledDay={(date) => !allowedDateKeys.has(formatDateForApi(date))}
                    rangeColors={["#4f7bff"]}
                  />
                  <div className="erPage__dateRangeFooter">
                    <div className="erPage__dateRangeDisplay">
                      {formatDate(tempRange[0].startDate)} -{" "}
                      {formatDate(tempRange[0].endDate)}
                    </div>
                    <div className="erPage__dateRangeActions">
                      <button
                        type="button"
                        className="erPage__btn erPage__btn--reset"
                        onClick={handleCancelDateRange}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="erPage__btn erPage__btn--apply"
                        onClick={handleApplyDateRange}
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          <input
            type="text"
            inputMode="numeric"
            maxLength={8}
            className="erPage__input"
            placeholder="Invitation Id"
            value={invitationId}
            onChange={(e) =>
              setInvitationId(e.target.value.replace(/\D/g, "").slice(0, 8))
            }
          />
        </div>

        <div className="erPage__filtersRow erPage__filtersRow--actions">
          <button
            className="erPage__btn erPage__btn--search"
            onClick={handleSearch}
            disabled={loading}
          >
            Search
          </button>
          <button
            className="erPage__btn erPage__btn--reset"
            onClick={handleReset}
            disabled={loading}
          >
            Reset
          </button>
        </div>
      </div>

      {/* Table Card */}
      <div className="erPage__card erPage__tableCard appCard">
        <div className="erPage__typeTabs" role="tablist" aria-label="Entry type">
          {[
            { value: "guest", label: "Guest" },
            { value: "crew", label: "Crew" },
            // Scans of the Invitation QR Cards (people count = radio 1-5 chosen in the app)
            { value: "invite", label: "Invitation" },
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={entryType === tab.value}
              className={`erPage__typeTab erPage__typeTab--${tab.value} ${entryType === tab.value ? "erPage__typeTab--active" : ""}`}
              disabled={loading}
              onClick={() => {
                if (entryType === tab.value) return;
                setPage(1);
                setEntryType(tab.value);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="erPage__tableToolbar">
          <div className="erPage__toolbarLeft">
            <CommonSelect
              className="erPage__pageSizeSelect"
              value={pageSize}
              onChange={handlePageSizeChange}
              disabled={loading}
              options={ROWS_PER_PAGE_OPTIONS}
            />
          </div>

          <div className="erPage__toolbarCenter">
            <CommonSearch
              containerClassName="erPage__searchBox"
              inputClassName="erPage__searchInput"
              icon={
                <svg
                  className="erPage__searchIcon"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              }
              type="text"
              placeholder="Search..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="erPage__toolbarRight">
            {canAddToHistory && (
              <button
                type="button"
                className="erPage__btn erPage__btn--history"
                onClick={() => setShowHistoryModal(true)}
                disabled={!eventId || selectedCount === 0}
                title={
                  !eventId
                    ? "Select an event first"
                    : selectedCount === 0
                    ? "Tick the entries you want to add"
                    : "Add the selected entries to Event History"
                }
              >
                Add to History{selectedCount > 0 ? ` (${selectedCount})` : ""}
              </button>
            )}
            <CommonExportButton
              onClick={handleExport}
              loading={exportLoading}
              disabled={exportLoading}
              label="Export Booking"
            />
          </div>
        </div>

        {canAddToHistory && !eventId && (
          <div className="erPage__selectionBar erPage__selectionBar--hint">
            Select an event above to tick entries and add them to Event History.
          </div>
        )}

        {canSelectRows && selectedCount > 0 && (
          <div className="erPage__selectionBar">
            {selectAllEntries ? (
              <span>All {totalRecords} entries of this event are selected.</span>
            ) : (
              <span>
                {selectedIds.length} {selectedIds.length === 1 ? "entry" : "entries"} selected.
              </span>
            )}

            {!selectAllEntries &&
              allPageSelected &&
              !hasActiveFilters &&
              totalRecords > pageRowIds.length && (
                <button
                  type="button"
                  className="erPage__selectionLink"
                  onClick={() => setSelectAllEntries(true)}
                >
                  Select all {totalRecords} entries
                </button>
              )}

            <button
              type="button"
              className="erPage__selectionLink"
              onClick={clearSelection}
            >
              Clear selection
            </button>
          </div>
        )}

        <div className="erPage__tableWrap">
          <table className="erPage__table">
            <thead>
              <tr>
                {canAddToHistory && (
                  <th className="erPage__th erPage__th--check">
                    <input
                      type="checkbox"
                      className="erPage__checkbox"
                      checked={canSelectRows && allPageSelected}
                      ref={(el) => {
                        if (el) {
                          el.indeterminate =
                            canSelectRows && somePageSelected && !allPageSelected;
                        }
                      }}
                      onChange={handleTogglePage}
                      disabled={!canSelectRows || pageRowIds.length === 0}
                      aria-label="Select all entries on this page"
                      title={
                        canSelectRows
                          ? "Select all entries on this page"
                          : "Select an event first"
                      }
                    />
                  </th>
                )}
                {COLUMNS.map((col) => (
                  <th key={col} className="erPage__th">
                    <span className="erPage__thContent">
                      <span className="erPage__sortIcon"><FaSort /></span>
                      {col}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Loading state (only until the first rows arrive) */}
              {loading && rows.length === 0 && (
                <tr className="erPage__emptyRow">
                  <td colSpan={columnCount} className="erPage__emptyCell">
                    <CommonLoader
                      wrapperClassName="erPage__emptyState"
                      messageClassName="erPage__emptyText"
                      message="Loading entry reports..."
                    />
                  </td>
                </tr>
              )}

              {/* Error state */}
              {!(loading && rows.length === 0) && errorMessage && (
                <tr className="erPage__emptyRow">
                  <td colSpan={columnCount} className="erPage__emptyCell">
                    <div className="erPage__emptyState">
                      <p className="erPage__emptyText">{errorMessage}</p>
                      <button
                        type="button"
                        className="erPage__btn erPage__btn--search"
                        onClick={handleSearch}
                      >
                        Retry
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {/* Empty state */}
              {!loading && !errorMessage && rows.length === 0 && (
                <tr className="erPage__emptyRow">
                  <td colSpan={columnCount} className="commonEmptyState__cell">
                    <CommonEmptyState
                      wrapperClassName="erPage__emptyState"
                      textClassName="erPage__emptyText"
                      message={
                        selectedEventId || hasSelectedEvent
                          ? "No Entry Reports Found."
                          : "Select an event above to view its entry report."
                      }
                    />
                  </td>
                </tr>
              )}

              {/* Data rows */}
              {!errorMessage &&
                rows.map((row, idx) => {
                  const rowKey = row?._id ?? idx;
                  const serial = (currentPage - 1) * limit + idx + 1;

                  // Flat entry-report API row shape.
                  const bookingIdVal = row?.bookingId ?? "-";
                  const invitationIdVal = row?.invitationId || "-";
                  const qrImage = row?.qrImage ?? null;
                  // Clicking the QR opens the guest's digital pass page. A
                  // data: image can't be opened in a new tab by browsers, so
                  // it is only used as the thumbnail.
                  const qrLink =
                    row?.passUrl ||
                    (qrImage && !String(qrImage).startsWith("data:") ? qrImage : "");
                  const nameVal = row?.name ?? "-";
                  const companyVal = row?.companyName || "-";
                  const guestsVal = row?.guests ?? 1;
                  const mobileNumberVal = row?.mobileNumber ?? "-";
                  const scannedByVal = row?.scannedBy ?? "-";
                  const passDate = formatPassDates(row);
                  const scannedAt = row?.scannedAt
                    ? formatDateTime(row.scannedAt)
                    : "-";

                  return (
                    <tr key={rowKey} className="erPage__tr">
                      {canAddToHistory && (
                        <td className="erPage__td erPage__td--check">
                          <input
                            type="checkbox"
                            className="erPage__checkbox"
                            checked={canSelectRows && isRowSelected(row?._id)}
                            onChange={() => handleToggleRow(row?._id)}
                            disabled={!canSelectRows || !row?._id}
                            aria-label={`Select entry ${serial}`}
                          />
                        </td>
                      )}
                      <td className="erPage__td">{serial}</td>
                      <td className="erPage__td">{nameVal}</td>
                      <td className="erPage__td">{companyVal}</td>
                      <td className="erPage__td">{mobileNumberVal}</td>
                      <td className="erPage__td">{guestsVal}</td>
                      <td className="erPage__td">{scannedByVal}</td>
                      <td className="erPage__td">{scannedAt}</td>
                      <td className="erPage__td">{bookingIdVal}</td>
                      <td className="erPage__td">{invitationIdVal}</td>
                      <td className="erPage__td">
                        {qrImage ? (
                          <button
                            type="button"
                            onClick={() =>
                              qrLink &&
                              window.open(qrLink, "_blank", "noopener,noreferrer")
                            }
                            title={qrLink ? "Click to open the guest pass" : "QR code"}
                            style={{
                              padding: 0,
                              border: "none",
                              background: "transparent",
                              cursor: "pointer",
                              lineHeight: 0,
                            }}
                          >
                            <img
                              src={qrImage}
                              alt="QR Code"
                              style={{
                                width: 32,
                                height: 32,
                                objectFit: "cover",
                                borderRadius: 4,
                              }}
                            />
                          </button>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="erPage__td">{passDate}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        {/* paginations */}
        <CommonPagination
          currentPage={currentPage}
          totalPages={totalPages}
          rangeStart={totalRecords === 0 ? 0 : startIndex + 1}
          rangeEnd={endIndex}
          totalItems={totalRecords}
          showControls={totalPages > 1}
          onPageSelect={(pageNum) => handlePageChange(pageNum)}
          onPrevious={goToPreviousPage}
          onNext={goToNextPage}
          prevDisabled={loading || currentPage === 1}
          nextDisabled={loading || currentPage === totalPages}
          pageButtonDisabled={loading}
          activeButtonClassName="permissionPagePaginationBtn--active"
          inactiveButtonClassName="permissionPagePaginationBtn--reset"
        />
      </div>

      {showHistoryModal && (
        <AddToEventHistoryModal
          eventId={eventId}
          selectedCount={selectedCount}
          selectAll={selectAllEntries}
          ticketIds={selectedIds}
          onClose={() => setShowHistoryModal(false)}
          onDone={() => {
            setShowHistoryModal(false);
            clearSelection();
          }}
        />
      )}
    </CommonListLayout>
  );
}