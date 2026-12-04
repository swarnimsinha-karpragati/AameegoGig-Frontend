import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  UserCheck,
  Clock,
  LogIn,
  LogOut,
  MapPin,
  ClipboardCheck,
  Check,
  AlertCircle,
  Upload,
  X,
} from "lucide-react";
import "./Attendance.css";
import MainLayout from "../layouts/MainLayout";
import ConfirmModal from "../components/ConfirmModal";
import { ToastProvider, useToast } from "../components/Toast";
import Pagination from "../components/Pagination";
import SelfieCapture from "../components/SelfieCapture";
import Button from "../components/Button";
import { useAllEmployees } from "../hooks/useEmployees";
import {
  useMarkAttendance,
  useMarkMonthAttendance,
  useCheckIn,
  useCheckOut,
  useBulkUploadMonthAttendance,
} from "../hooks/useAttendance";
import {
  getMonthlyAttendance,
  getAttendanceList,
  getCheckInSelfieUrl,
  buildTodayRowFromAttendanceResponse,
  downloadMonthlyUploadTemplate,
} from "../services/attendanceService";
import {
  getAttendanceViewKey,
  getStoredUser,
  hasLinkedEmployeeProfile,
  canMarkAttendance,
  canViewOrgAttendance,
  canViewTeamAttendance,
  roleHasPermission,
} from "../utils/roles";
import { formatGeoLocation, getAttendanceLocation } from "../utils/geolocation";
import SearchableEmployeeSelectServer from "../components/attendance/SearchableEmployeeSelectServer";
import AttendanceStats from "../components/attendance/AttendanceStats";
import TodayMetricsGrid from "../components/attendance/TodayMetricsGrid";
import SessionList from "../components/attendance/SessionList";
import AttendanceCalendar from "../components/attendance/AttendanceCalendar";
import TodayAttendanceTable from "../components/attendance/TodayAttendanceTable";
import {
  normalizeRecord,
  statusTextClass,
  EMPTY_STATS,
  EMPTY_MY_ROW,
  FILTER_LABELS,
  attendanceSuccessMessage,
  shouldLoadTeamAttendance,
  applyTeamAttendanceListResponse,
} from "../components/attendance/attendanceUtils";
import MonthlyAttendanceReport from "../components/MonthlyAttendanceReport";
import { validateField } from "../utils/inputValidation";
import { useOnLeave } from "../hooks/useLeave";
import { parseBlobError } from "../utils/blobError";
import { saveDownload } from "../utils/saveDownload";

function Attendance() {
  const user = getStoredUser();
  const { employeeId } = user || {};
  const { data:onLeaveData, isPending:onLeavePending } = useOnLeave({ employeeId });
  const viewRole = getAttendanceViewKey(user?.role);
  const [personalViewDate, setPersonalViewDate] = useState(() => new Date());
  const [orgViewDate, setOrgViewDate] = useState(() => new Date());
  const [selectedPersonalDay, setSelectedPersonalDay] = useState(null);
  const [selectedOrgDay, setSelectedOrgDay] = useState(null);
  const [selfCalendar, setSelfCalendar] = useState({
    calendar: {},
    holidays: {},
    weekOffs: {},
    dayRecords: {},
  });
  const [orgCalendar, setOrgCalendar] = useState({
    calendar: {},
    holidays: {},
    weekOffs: {},
    dayRecords: {},
  });
  const [selfRows, setSelfRows] = useState([]);
  const [selfStats, setSelfStats] = useState(EMPTY_STATS);
  const [orgRows, setOrgRows] = useState([]);
  const [orgStats, setOrgStats] = useState(EMPTY_STATS);
  const [teamRows, setTeamRows] = useState([]);
  const [todaySelfRow, setTodaySelfRow] = useState(EMPTY_MY_ROW);
  const [todayLoaded, setTodayLoaded] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [hasTeam, setHasTeam] = useState(false);
  const [loading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [showSelfieModal, setShowSelfieModal] = useState(false);
  const [attendanceAction, setAttendanceAction] = useState("checkin");
  const [checkInMessage, setCheckInMessage] = useState("");
  const [checkInSubmitting, setCheckInSubmitting] = useState(false);
  const [showMonthlyUploadModal, setShowMonthlyUploadModal] = useState(false);
  const [monthlyUploadFile, setMonthlyUploadFile] = useState(null);
  const [monthlyUploadLoading, setMonthlyUploadLoading] = useState(false);
  const [monthlyUploadResult, setMonthlyUploadResult] = useState(null);
  const [monthlyUploadDragActive, setMonthlyUploadDragActive] = useState(false);
  const [monthlyTemplateDownloading, setMonthlyTemplateDownloading] = useState(false);
  const monthlyUploadInputRef = useRef(null);

  const createInitialFilters = () => ({
    filterType: "today",
    search: "",
    startDate: "",
    endDate: "",
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    departmentId: "",
    employeeStatus: "",
  });


  const [selfFilters, setSelfFilters] = useState(createInitialFilters);
  const [orgFilters, setOrgFilters] = useState(createInitialFilters);
  const [teamFilters, setTeamFilters] = useState(createInitialFilters);

  const [selfPagination, setSelfPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 });
  const [orgPagination, setOrgPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 });
  const [teamPagination, setTeamPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 });

  // Organization calendar employee filter — "" means All Employees.
  const [orgEmployeeId, setOrgEmployeeId] = useState("");

  const [markForm, setMarkForm] = useState({
    employeeId: "",
    status: "Present",
    checkIn: "",
    checkOut: "",
    notes: "",
    date: new Date().toISOString().split("T")[0],
  });

  const [modal, setModal] = useState({
    open: false,
    title: "",
    message: "",
    confirmLabel: "Confirm",
    variant: "danger",
    onConfirm: null,
  });

  const toast = useToast();
  const closeModal = () => setModal((m) => ({ ...m, open: false }));

  const canMarkForOthers = canMarkAttendance(user?.role);
  // Org section (stats/table/calendar): attendance:view-org or manage.
  // Mark permission alone does NOT unlock org data.
  const canViewOrg = canViewOrgAttendance(user?.role);
  // My Team: attendance:view-team + Reporting Manager mapping (hasTeam).
  const canViewTeam = canViewTeamAttendance(user?.role);
  // The org calendar employee picker needs the directory for everyone who
  // may view org data — not just users who can mark for others.
  const { data: employees = [] } = useAllEmployees({ enabled: canMarkForOthers || canViewOrg });
  const canManageAttendance = roleHasPermission(user?.role, "attendance:manage");
  const canSelfCheckIn = hasLinkedEmployeeProfile(user);
  const showTeamAttendance = shouldLoadTeamAttendance(hasTeam, canViewTeam);

  const markAttendanceMutation = useMarkAttendance();
  const markMonthAttendanceMutation = useMarkMonthAttendance();
  const checkInMutation = useCheckIn();
  const checkOutMutation = useCheckOut();
  const bulkUploadMutation = useBulkUploadMonthAttendance();

  const personalMonthLabel = personalViewDate.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
  const orgMonthLabel = orgViewDate.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });

  const buildListParams = (target, viewDateObj, selectedDay, filterObj, pagination) => {
    const params = {
      target,
      filterType: filterObj.filterType,
      search: filterObj.search || "",
      page: pagination.page,
      limit: pagination.limit,
      departmentId: filterObj.departmentId || "",
      employeeStatus: filterObj.employeeStatus || "",
    };
    if (selectedDay !== null) {
      params.filterType = "custom";
      const dayStr = `${viewDateObj.getFullYear()}-${String(
        viewDateObj.getMonth() + 1
      ).padStart(2, "0")}-${String(selectedDay).padStart(2, "0")}`;
      params.startDate = dayStr;
      params.endDate = dayStr;
    } else if (filterObj.startDate && filterObj.endDate) {
      params.startDate = filterObj.startDate;
      params.endDate = filterObj.endDate;
    } else {
      params.startDate = "";
      params.endDate = "";
    }
    return params;
  };

  const applyTodayRowUpdate = (response) => {
    if (!user?.employeeId) return;

    const nextRow = buildTodayRowFromAttendanceResponse(response, user);
    setTodaySelfRow(nextRow);
    setSelfRows((prev) => [
      ...prev.filter(
        (row) =>
          String(row.employeeId?._id || row.employeeId) !==
          String(user.employeeId)
      ),
      nextRow,
    ]);
  };

  const loadSelfData = async () => {
    if (viewRole === "Organization") return;
    try {
      const year = personalViewDate.getFullYear();
      const month = personalViewDate.getMonth() + 1;
      const params = buildListParams("self", personalViewDate, selectedPersonalDay, selfFilters, selfPagination);
      const [monthData, listRes] = await Promise.all([
        getMonthlyAttendance(year, month, "self"),
        getAttendanceList(params),
      ]);

      setSelfCalendar({
        calendar: monthData.calendar || {},
        holidays: monthData.holidays || {},
        weekOffs: monthData.weekOffs || {},
        dayRecords: monthData.dayRecords || {},
      });
      setSelfStats(monthData.stats || EMPTY_STATS);
      setSelfRows(listRes.rows || []);
      if (listRes.pagination) {
        setSelfPagination(prev => ({ ...prev, total: listRes.pagination.total, pages: listRes.pagination.pages }));
      }
      if (listRes.hasTeam !== undefined) setHasTeam(listRes.hasTeam);
    } catch (err) {
      if (err.response?.status === 403) return;
      setError(err.response?.data?.message || "Failed to load attendance data");
    }
  };



  const loadOrgData = async () => {
    if (!canViewOrg) return;
    try {
      const year = orgViewDate.getFullYear();
      const month = orgViewDate.getMonth() + 1;
      const params = buildListParams("org", orgViewDate, selectedOrgDay, orgFilters, orgPagination);
      const [monthData, listRes] = await Promise.all([
        getMonthlyAttendance(year, month, "org", orgEmployeeId || undefined),
        getAttendanceList(params),
      ]);

      setOrgCalendar({
        calendar: monthData.calendar || {},
        holidays: monthData.holidays || {},
        weekOffs: monthData.weekOffs || {},
        dayRecords: monthData.dayRecords || {},
      });
      // The org table + stats stay organization-wide; only the calendar
      // narrows to the picked employee.
      if (!orgEmployeeId) {
        setOrgStats(monthData.stats || EMPTY_STATS);
      }
      setOrgRows(listRes.rows || []);
      if (listRes.pagination) {
        setOrgPagination(prev => ({ ...prev, total: listRes.pagination.total, pages: listRes.pagination.pages }));
      }
    } catch (err) {
      if (err.response?.status === 403) return;
      setError(err.response?.data?.message || "Failed to load attendance data");
    }
  };

  // My Team: requires attendance:view-team AND Reporting Manager mapping.
  const loadTeamData = async () => {
    if (!shouldLoadTeamAttendance(hasTeam, canViewTeam)) {
      setTeamRows([]);
      return;
    }
    try {
      const params = buildListParams(
        "team",
        personalViewDate,
        null,
        teamFilters,
        teamPagination
      );
      const listRes = await getAttendanceList(params);
      const next = applyTeamAttendanceListResponse(listRes);
      setTeamRows(next.rows);
      if (next.pagination) {
        setTeamPagination((prev) => ({
          ...prev,
          total: next.pagination.total,
          pages: next.pagination.pages,
        }));
      }
      if (next.hasTeam !== undefined) setHasTeam(next.hasTeam);
    } catch (err) {
      if (err.response?.status === 403) return;
      setError(err.response?.data?.message || "Failed to load team attendance");
    }
  };

  const loadTodaySelf = async () => {
    if (!canSelfCheckIn) return;
    try {
      const listRes = await getAttendanceList({
        target: "self",
        filterType: "today",
      });
      const mine = (listRes.rows || []).find(
        (row) =>
          (user?.employeeId &&
            String(row.employeeId?._id || row.employeeId) ===
            String(user.employeeId)) ||
          row.name?.toLowerCase() === user?.name?.toLowerCase()
      );
      setTodaySelfRow(mine ? { ...EMPTY_MY_ROW, ...mine } : EMPTY_MY_ROW);
    } catch (err) {
      if (err.response?.status === 403) return;
    } finally {
      setTodayLoaded(true);
    }
  };

  // Deep link from the dashboard card: /attendance?action=checkin|checkout
  // opens the correct selfie flow once today's status has been loaded.
  useEffect(() => {
    if (!todayLoaded) return;

    const action = searchParams.get("action");
    if (!action) return;

    // Consume the param so a refresh or back-navigation does not re-open it.
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("action");
    setSearchParams(nextParams, { replace: true });

    if (!canSelfCheckIn || onLeaveData?.isOnLeave) return;

    if (action === "checkin" && !todaySelfRow.isCheckedIn) {
      setAttendanceAction("checkin");
      setShowSelfieModal(true);
    } else if (action === "checkout" && todaySelfRow.isCheckedIn) {
      setAttendanceAction("checkout");
      setShowSelfieModal(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayLoaded, searchParams, canSelfCheckIn, onLeaveData, todaySelfRow.isCheckedIn]);

  useEffect(() => {
    loadTodaySelf();
    // eslint-disable-next-line
  }, [user?.role]);

  // Initial + filter/page/month/employee change loads.
  useEffect(() => {
    loadSelfData();
    loadOrgData();
    loadTeamData();
    // eslint-disable-next-line
  }, [
    personalViewDate,
    selectedPersonalDay,
    orgViewDate,
    selectedOrgDay,
    selfFilters,
    orgFilters,
    teamFilters,
    selfPagination.page,
    selfPagination.limit,
    orgPagination.page,
    orgPagination.limit,
    teamPagination.page,
    teamPagination.limit,
    hasTeam,
    user?.role,
    orgEmployeeId,
  ]);

  useEffect(() => {
    if (employees.length > 0 && (!markForm.employeeId || !markMonthForm.employeeId)) {
      setMarkForm((prev) => ({ ...prev, employeeId: employees[0]._id }));
      setMarkMonthForm((prev) => ({ ...prev, employeeId: employees[0]._id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employees]);

  const applyFilterUpdate = (key, value) => {
    if (key === "clearDates") {
      return { startDate: "", endDate: "", filterType: "today" };
    }

    if (key === "startDate" || key === "endDate") {
      return { [key]: value, filterType: "custom" };
    }

    if (key === "filterType") {
      return { filterType: value, startDate: "", endDate: "" };
    }

    return { [key]: value };
  };

  const handleSelfFilterChange = (key, value) => {
    if (key !== "search") {
      setSelectedPersonalDay(null);
    }
    setSelfFilters((prev) => ({ ...prev, ...applyFilterUpdate(key, value) }));
    setSelfPagination((p) => ({ ...p, page: 1 }));
  };

  const handleOrgFilterChange = (key, value) => {
    if (key !== "search") {
      setSelectedOrgDay(null);
    }
    setOrgFilters((prev) => ({ ...prev, ...applyFilterUpdate(key, value) }));
    setOrgPagination((p) => ({ ...p, page: 1 }));
  };

  const handleTeamFilterChange = (key, value) => {
    setTeamFilters((prev) => ({ ...prev, ...applyFilterUpdate(key, value) }));
    setTeamPagination((p) => ({ ...p, page: 1 }));
  };

  const handlePersonalDaySelect = (day) => {
    setSelectedPersonalDay((prev) => (prev === day ? null : day));
    setSelfPagination((p) => ({ ...p, page: 1 }));
  };

  const handleOrgDaySelect = (day) => {
    setSelectedOrgDay((prev) => (prev === day ? null : day));
    setOrgPagination((p) => ({ ...p, page: 1 }));
  };

  const buildCalendarCells = (viewDateObj, calendarData) => {
    const year = viewDateObj.getFullYear();
    const month = viewDateObj.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = new Date();
    const cells = [];
    const dayRecords = calendarData.dayRecords || {};

    for (let i = 0; i < firstDay; i += 1) {
      cells.push({ key: `empty-${i}`, empty: true });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const isToday =
        year === today.getFullYear() &&
        month === today.getMonth() &&
        day === today.getDate();
      const dayEntries = dayRecords[day] || dayRecords[String(day)] || [];
      const sessionCount = dayEntries.reduce(
        (sum, entry) => sum + (entry.sessionCount || entry.sessions?.length || 0),
        0
      );
      const leaveEntry = dayEntries.find((entry) => entry.status === "Leave");
      const wfhEntry = dayEntries.find((entry) => entry.status === "WFH");

      cells.push({
        key: `day-${day}`,
        day,
        status: calendarData.calendar[day] || "neutral",
        holiday: calendarData.holidays[day] || null,
        weekOff: !calendarData.holidays[day] ? calendarData.weekOffs[day] || null : null,
        isToday,
        hasSessions: sessionCount > 0,
        sessionCount,
        leave: leaveEntry ? leaveEntry.leaveType || "Leave" : null,
        leaveLabel: leaveEntry ? leaveEntry.leaveLabel || leaveEntry.leaveType || "Leave" : null,
        wfh: wfhEntry ? true : null,
      });
    }

    return cells;
  };

  const personalCalendarDays = useMemo(
    () => buildCalendarCells(personalViewDate, selfCalendar),
    [personalViewDate, selfCalendar]
  );

  const orgCalendarDays = useMemo(
    () => buildCalendarCells(orgViewDate, orgCalendar),
    [orgViewDate, orgCalendar]
  );

  const myTodayRow = useMemo(() => {
    if (!todaySelfRow || Object.keys(todaySelfRow).length === 0) return EMPTY_MY_ROW;
    return {
      ...EMPTY_MY_ROW,
      ...todaySelfRow,
      id: todaySelfRow.id || user?.employeeId?.slice?.(-6)?.toUpperCase?.() || "—",
      name: todaySelfRow.name || user?.name || "You",
      initials:
        todaySelfRow.initials ||
        (user?.name || "YO")
          .split(" ")
          .map((part) => part[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
    };
  }, [todaySelfRow, user]);

  const displayedPersonalRows = useMemo(
    () => selfRows.map((r) => normalizeRecord(r)),
    [selfRows]
  );

  const displayedOrgRows = useMemo(
    () => orgRows.map((r) => normalizeRecord(r)),
    [orgRows]
  );

  const displayedTeamRows = useMemo(
    () => teamRows.map((r) => normalizeRecord(r)),
    [teamRows]
  );

  const myLatestCheckInSelfieUrl = useMemo(() => {
    const sessions = myTodayRow.sessions || [];
    for (let i = sessions.length - 1; i >= 0; i -= 1) {
      if (sessions[i]?.checkInSelfieUrl) {
        return getCheckInSelfieUrl(sessions[i].checkInSelfieUrl);
      }
    }
    return null;
  }, [myTodayRow]);

  const myLatestCheckOutSelfieUrl = useMemo(() => {
    const sessions = myTodayRow.sessions || [];
    for (let i = sessions.length - 1; i >= 0; i -= 1) {
      if (sessions[i]?.checkOutSelfieUrl) {
        return getCheckInSelfieUrl(sessions[i].checkOutSelfieUrl);
      }
    }
    return null;
  }, [myTodayRow]);

  const myLatestCheckInLocation = useMemo(() => {
    const sessions = myTodayRow.sessions || [];
    for (let i = sessions.length - 1; i >= 0; i -= 1) {
      if (sessions[i]?.checkInLocation) {
        return formatGeoLocation(sessions[i].checkInLocation);
      }
    }
    return null;
  }, [myTodayRow]);

  const shiftPersonalMonth = (delta) => {
    const newDate = new Date(
      personalViewDate.getFullYear(),
      personalViewDate.getMonth() + delta,
      1
    );
    setPersonalViewDate(newDate);
    setSelectedPersonalDay(null);
    setSelfPagination((p) => ({ ...p, page: 1 }));
  };

  const shiftOrgMonth = (delta) => {
    const newDate = new Date(
      orgViewDate.getFullYear(),
      orgViewDate.getMonth() + delta,
      1
    );
    setOrgViewDate(newDate);
    setSelectedOrgDay(null);
    setOrgPagination((p) => ({ ...p, page: 1 }));
  };

  const formatTimeForApi = (time24) => {
    if (!time24) return "";
    const [hourStr, minuteStr] = time24.split(":");
    let hours = Number(hourStr);
    const meridiem = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${String(hours).padStart(2, "0")}:${minuteStr} ${meridiem}`;
  };

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const [markMonthForm, setMarkMonthForm] = useState({
    employeeId: '',
    month: MONTHS[new Date().getMonth()],
    totalWorkingDays: '',
    // paidDays: '',
    incentiveDays: '0',
    overtimeHours: '0',
  });

  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleMonthMarkChange = (field, value) => {
    setMarkMonthForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
  };

  const validateForm = () => {
    const newErrors = {};

    if (!markMonthForm.employeeId) {
      newErrors.employeeId = 'Please select an employee.';
    }

    if (!markMonthForm.month) {
      newErrors.month = 'Please select an attendance month.';
    }

    const validateDays = (field, label, { required = false } = {}) => {
      const err = validateField({
        name: field,
        label,
        value: markMonthForm[field],
        required,
        kind: "attendance_days",
      });
      if (err) newErrors[field] = err;
    };

    validateDays("totalWorkingDays", "Total working days", { required: true });
    validateDays("incentiveDays", "Incentive days");

    const overtimeHoursErr = validateField({
      name: "overtimeHours",
      label: "Overtime Hours",
      value: markMonthForm.overtimeHours,
      kind: "number",
      min: 0,
    });
    if (overtimeHoursErr) {
      newErrors.overtimeHours = overtimeHoursErr;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleMarkMonthAttendance = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await markMonthAttendanceMutation.mutateAsync(markMonthForm);
      alert(res.message);
      setMarkMonthForm((prev) => ({
        ...prev,
        totalWorkingDays: '',
        paidDays: '',
        incentiveDays: '0',
        overtimeHours: '0',
      }));
      setErrors({});
    } catch (error) {
      const message =
        error?.response?.data?.message ||
        error?.message ||
        'Failed to submit attendance. Please try again.';

      setErrors({ form: message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMonthlyBulkUpload = async () => {
    if (!monthlyUploadFile) {
      setMonthlyUploadResult({ errors: [{ message: "Please select an Excel (.xlsx or .xls) file." }] });
      return;
    }

    setMonthlyUploadLoading(true);
    setMonthlyUploadResult(null);
    try {
      const result = await bulkUploadMutation.mutateAsync(monthlyUploadFile);
      setMonthlyUploadResult(result);
    } catch (uploadError) {
      setMonthlyUploadResult({
        errors: [{ message: uploadError.response?.data?.message || "Monthly attendance upload failed." }],
      });
    } finally {
      clearMonthlyUploadFile();
      setMonthlyUploadLoading(false);
    }
  };

  const clearMonthlyUploadFile = () => {
    setMonthlyUploadFile(null);
    if (monthlyUploadInputRef.current) monthlyUploadInputRef.current.value = "";
  };

  const setMonthlyUploadFileSafely = (file) => {
    setMonthlyUploadResult(null);
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setMonthlyUploadFile(null);
      setMonthlyUploadResult({ errors: [{ message: "Invalid file type. Please upload an .xlsx or .xls file." }] });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMonthlyUploadFile(null);
      setMonthlyUploadResult({ errors: [{ message: "File size exceeds the 5 MB limit." }] });
      return;
    }
    setMonthlyUploadFile(file);
  };

  const handleMonthlyUploadDrag = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setMonthlyUploadDragActive(event.type === "dragenter" || event.type === "dragover");
  };

  const handleMonthlyUploadDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setMonthlyUploadDragActive(false);
    setMonthlyUploadFileSafely(event.dataTransfer.files?.[0]);
  };

  const handleDownloadMonthlyUploadTemplate = async () => {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    setMonthlyTemplateDownloading(true);
    try {
      const blob = await downloadMonthlyUploadTemplate({ month, year });
      const monthName = now.toLocaleString("en-US", { month: "long" });
      await saveDownload(blob, `Monthly_Attendance_Template_${monthName}_${year}.xlsx`);
    } catch (downloadError) {
      const data = (await parseBlobError(downloadError))?.response?.data;
      const parsedMessage = data instanceof Blob ? null : data?.message;
      toast.error(parsedMessage || "Unable to download the template. Please try again.");
    } finally {
      setMonthlyTemplateDownloading(false);
    }
  };

  const handleMarkAttendance = async (e) => {
    e.preventDefault();

    if (!markForm.employeeId) {
      toast.warning("Please select an employee");
      return;
    }

    if (markForm.checkIn && markForm.checkOut) {
      const timeToMinutes = (timeStr) => {
        const [hours, minutes] = timeStr.split(":").map(Number);
        return hours * 60 + minutes;
      };

      const checkInMinutes = timeToMinutes(markForm.checkIn);
      const checkOutMinutes = timeToMinutes(markForm.checkOut);

      if (checkOutMinutes <= checkInMinutes) {
        toast.warning("Check-out time must be later than Check-in time.");
        return;
      }
    }

    try {
      await markAttendanceMutation.mutateAsync({
        ...markForm,
        checkIn: markForm.checkIn ? formatTimeForApi(markForm.checkIn) : "",
        checkOut: markForm.checkOut ? formatTimeForApi(markForm.checkOut) : "",
        date: markForm.date || new Date().toISOString().split("T")[0],
      });
      toast.success("Attendance saved successfully");
      loadOrgData();
      loadSelfData();
    } catch (err) {
      toast.error(err.response?.data?.message || "Unable to save attendance");
    }
  };

  const handleCheckIn = () => {
    setCheckInMessage("");
    setAttendanceAction("checkin");
    setShowSelfieModal(true);
  };

  const handleSelfieCapture = async (payload) => {
    setCheckInSubmitting(true);
    setActionLoading(true);

    try {
      const selfieBlob = payload?.blob || payload;
      const directLocation = payload?.location;
      setCheckInMessage("Detecting your location...");
      let location = directLocation;
      if (!location) {
        location = await getAttendanceLocation(
          attendanceAction === "checkin" ? "check in" : "check out"
        );
      }

      let res;
      if (attendanceAction === "checkin") {
        res = await checkInMutation.mutateAsync({ selfieFile: selfieBlob, options: location });
      } else {
        res = await checkOutMutation.mutateAsync({ selfieFile: selfieBlob, location });
      }

      const successMsg = attendanceSuccessMessage(attendanceAction);

      setCheckInMessage(successMsg);
      toast.success(successMsg);

      applyTodayRowUpdate(res);
      setShowSelfieModal(false);
      await loadTodaySelf();
      await loadSelfData();
    } catch (err) {
      const errorMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Unable to process attendance. Please try again.";

      setCheckInMessage(errorMsg);
      toast.error(errorMsg);
    } finally {
      setActionLoading(false);
      setCheckInSubmitting(false);
    }
  };

  const handleCheckOut = () => {
    setCheckInMessage("");
    setAttendanceAction("checkout");
    setShowSelfieModal(true);
  };

  const [isReportModalOpen,setIsReportModalOpen] = useState(false)

  const handleReportModal = () => {
    setIsReportModalOpen(true);
  }

  const handleReportModalClose = () => {
    setIsReportModalOpen(false);
  }

  const renderCalendarSection = ({ title, viewDateObj, calendarDays, selectedDay, onDaySelect, onPrev, onNext, showLeaveWfh = true, headerFilter = null }) => (
    <AttendanceCalendar
      monthLabel={title}
      calendarDays={calendarDays}
      selectedDay={selectedDay}
      onDaySelect={onDaySelect}
      onPrev={onPrev}
      onNext={onNext}
      showLeaveWfh={showLeaveWfh}
      headerFilter={headerFilter}
    />
  );

  // Organization calendar employee picker — "All Employees" by default,
  // rendered inside the calendar header just before the month arrows.
  const orgSelectedEmployee = orgEmployeeId
    ? employees.find((emp) => String(emp._id) === String(orgEmployeeId))
    : null;
  const orgCalendarTitle = orgSelectedEmployee
    ? `${orgMonthLabel} — ${orgSelectedEmployee.name}`
    : `${orgMonthLabel} — Organization`;

  const orgEmployeeFilter = (
    <span className="calendar-employee-filter">
      <SearchableEmployeeSelectServer
        includeExited
        value={orgEmployeeId}
        onChange={(id) => setOrgEmployeeId(id || "")}
        placeholder="All Employees"
        controlClassName="attendance-control"
        dropDirection="down"
      />
    </span>
  );

  const renderSelfAttendanceSection = (title = "My Check In / Out") => {
    if (!canSelfCheckIn) {
      return (
        <section className="attendance-checkin-card attendance-link-notice">
          <h2>{title}</h2>
          <p className="attendance-sessions-empty">
            Link your user account to an employee profile to check in, check out,
            and track your personal attendance sessions.
          </p>
        </section>
      );
    }

    return (
      <section className="attendance-checkin-card attendance-checkin-card--hero">
        <div className="attendance-checkin-hero">
          <div className="attendance-checkin-hero-text">
            <span className="attendance-checkin-date">
              {new Date().toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </span>
            <h2>{title}</h2>
            <p className="attendance-checkin-subtitle">
              Selfie and location are required for check-in; location is also required for check-out.
            </p>
          </div>
          <span
            className={`attendance-status-pill ${myTodayRow.isCheckedIn
              ? "live"
              : statusTextClass[myTodayRow.status]?.replace("status-text-", "") || "absent"
              }`}
          >
            {myTodayRow.isCheckedIn ? "● Checked In" : (onLeaveData?.isOnLeave?`You are on ${onLeaveData?.leaveDetails?.requestType}`:myTodayRow.status)}
          </span>
        </div>

        <TodayMetricsGrid
          metrics={[
            { key: "in", label: "First In", value: myTodayRow.checkIn, icon: LogIn, accent: "accent-green" },
            { key: "out", label: "Last Out", value: myTodayRow.isCheckedIn ? "—" : myTodayRow.checkOut, icon: LogOut, accent: "accent-slate" },
            { key: "hours", label: "Total Hours", value: myTodayRow.hours, icon: Clock, accent: "accent-blue" },
            { key: "sessions", label: "Sessions", value: myTodayRow.sessionCount || myTodayRow.sessions?.length || 0, icon: UserCheck, accent: "accent-violet" },
          ]}
        />

        <div className="attendance-checkin-actions attendance-checkin-actions--center">
          <Button
            type="button"
            icon={<LogIn size={18} />}
            onClick={handleCheckIn}
            disabled={actionLoading || myTodayRow.isCheckedIn || onLeaveData?.isOnLeave || onLeavePending}
          >
            {actionLoading ? "Processing..." : "Check In"}
          </Button>
          <Button
            type="button"
            className="secondary-btn"
            icon={<LogOut size={18} />}
            onClick={handleCheckOut}
            disabled={actionLoading || !myTodayRow.isCheckedIn || (!myTodayRow.isCheckedIn && onLeaveData?.isOnLeave) || onLeavePending}
          >
            {actionLoading ? "Processing..." : "Check Out"}
          </Button>
        </div>
        {checkInMessage ? <p className="attendance-save-msg">{checkInMessage}</p> : null}
        {myLatestCheckInSelfieUrl ||
          myLatestCheckOutSelfieUrl ||
          myLatestCheckInLocation ? (
          <div className="attendance-checkin-proof">
            {myLatestCheckInSelfieUrl ? (
              <div className="attendance-checkin-selfie">
                <span className="attendance-checkin-label">
                  Latest check-in selfie
                </span>
                <img
                  src={myLatestCheckInSelfieUrl}
                  alt="Latest check-in selfie"
                />
              </div>
            ) : null}
            {myLatestCheckOutSelfieUrl ? (
              <div className="attendance-checkin-selfie">
                <span className="attendance-checkin-label">
                  Latest check-out selfie
                </span>
                <img
                  src={myLatestCheckOutSelfieUrl}
                  alt="Latest check-out selfie"
                />
              </div>
            ) : null}
            {myLatestCheckInLocation ? (
              <div className="attendance-checkin-location">
                <span className="attendance-checkin-label">
                  Latest check-in location
                </span>
                <a
                  href={myLatestCheckInLocation.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="attendance-checkin-location-link"
                >
                  <MapPin size={16} />
                  <span>
                    {myLatestCheckInLocation.label}
                    {myLatestCheckInLocation.accuracy
                      ? ` (${myLatestCheckInLocation.accuracy})`
                      : ""}
                  </span>
                </a>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="attendance-today-sessions" style={{ marginTop: "1.5rem" }}>
          <div className="attendance-today-sessions-header">
            <h3>Today&apos;s Sessions</h3>
            <span className="attendance-today-sessions-count">
              {myTodayRow.sessionCount || myTodayRow.sessions?.length || 0} total
            </span>
          </div>
          <SessionList
            sessions={myTodayRow.sessions}
            totalHours={myTodayRow.hours}
            emptyMessage="No sessions yet. Tap Check In to start your first session."
          />
        </div>
      </section>
    );
  };

  const renderMarkForm = (employeeList, title) => (
    <section className="attendance-panel attendance-glass attendance-mark-card">
      <header className="attendance-panel__head attendance-mark-form__head">
        <div className="attendance-mark-form__title-wrap">
          <h2>
            <ClipboardCheck size={18} strokeWidth={2} />
            {title}
          </h2>
          <p className="attendance-mark-form__subtitle">
            Record or update attendance status, session times, and optional notes
          </p>
        </div>
      </header>
      <form className="attendance-mark-form" onSubmit={handleMarkAttendance}>
        <div className="attendance-mark-form__row">
          <div className="attendance-field attendance-field--employee">
            <label htmlFor="mark-employee">Employee</label>
            <SearchableEmployeeSelectServer
              includeExited
              value={markForm.employeeId}
              onChange={(empId) => setMarkForm((prev) => ({ ...prev, employeeId: empId }))}
              controlClassName="attendance-control"
            />
          </div>

          <div className="attendance-field attendance-field--status">
            <label htmlFor="mark-status">Status</label>
            <select
              id="mark-status"
              className={`attendance-control attendance-control--status attendance-control--status-${markForm.status.replace(/\s+/g, "-").toLowerCase()}`}
              value={markForm.status}
              onChange={(e) =>
                setMarkForm((prev) => ({ ...prev, status: e.target.value }))
              }
            >
              <option>Present</option>
              <option>Absent</option>
              <option>Half Day</option>
              <option>Late</option>
              <option>Leave</option>
              <option>WFH</option>
            </select>
          </div>
        </div>

        <div className="attendance-mark-form__row attendance-mark-form__row--details">
          <div className="attendance-field">
            <label htmlFor="mark-date">Date</label>
            <input
              id="mark-date"
              type="date"
              min={new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)
                .toISOString()
                .split("T")[0]}
              className="attendance-control"
              max={new Date().toISOString().split("T")[0]}
              value={markForm.date}
              onChange={(e) =>
                setMarkForm((prev) => ({ ...prev, date: e.target.value }))
              }
            />
          </div>
          <div className="attendance-field">
            <label htmlFor="mark-check-in">Check In</label>
            <input
              id="mark-check-in"
              type="time"
              className="attendance-control"
              value={markForm.checkIn}
              onChange={(e) =>
                setMarkForm((prev) => ({ ...prev, checkIn: e.target.value }))
              }
              disabled={markForm?.status === "Absent" || markForm?.status === "Leave"}
            />
          </div>

          <div className="attendance-field">
            <label htmlFor="mark-check-out">Check Out</label>
            <input
              id="mark-check-out"
              type="time"
              className="attendance-control"
              value={markForm.checkOut}
              onChange={(e) =>
                setMarkForm((prev) => ({ ...prev, checkOut: e.target.value }))
              }
              disabled={markForm?.status === "Absent" || markForm?.status === "Leave"}
            />
          </div>

          <div className="attendance-field attendance-field--notes">
            <label htmlFor="mark-notes">Notes</label>
            <input
              id="mark-notes"
              type="text"
              className="attendance-control"
              placeholder="Optional notes for this entry"
              value={markForm.notes}
              onChange={(e) =>
                setMarkForm((prev) => ({ ...prev, notes: e.target.value }))
              }
            />
          </div>
        </div>

        {markForm.status === "Absent" || markForm.status === "Leave" ? (
          <p className="attendance-mark-form__hint">
            Check-in and check-out times are not required when status is {markForm.status}.
          </p>
        ) : null}

        <div className="attendance-form-actions">
          <Button type="submit" icon={<Check size={16} />}>
            Save Attendance
          </Button>
        </div>
      </form>
    </section>
  );

  const renderMarkMonthForm = (employeeList, title) => (
    <section className="month-mark-card">
      <header className="month-mark-head">
        <div className="month-mark-title-wrap">
          <h2 className="month-mark-heading">
            <ClipboardCheck size={20} strokeWidth={2} />
            {title}
          </h2>
          <p className="month-mark-subtitle">
            Record or update monthly attendance status and working days summary
          </p>
        </div>
        <div className="month-mark-button-wrap">
          <Button
            className="secondary-btn"
            icon={<Upload size={16} />}
            onClick={() => {
              setMonthlyUploadResult(null);
              clearMonthlyUploadFile();
              setShowMonthlyUploadModal(true);
            }}
          >
            Bulk Upload
          </Button>
          <Button onClick={handleReportModal}>
            Download Report
          </Button>

        </div>
      </header>

      {errors.form && (
        <div className="month-mark-alert month-mark-alert--error" role="alert">
          <AlertCircle size={18} />
          <span>{errors.form}</span>
        </div>
      )}

      <form className="month-mark-form" onSubmit={handleMarkMonthAttendance} noValidate>
        <div className="month-mark-row">
          <div className={`month-mark-field ${errors.employeeId ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="mark-employee" className="month-mark-label">
              Employee
            </label>
            <SearchableEmployeeSelectServer
              includeExited
              value={markMonthForm.employeeId}
              onChange={(empId) => handleMonthMarkChange('employeeId', empId)}
              disabled={isSubmitting}
              hasError={!!errors.employeeId}
            />
            {errors.employeeId && (
              <span className="month-mark-error-msg">{errors.employeeId}</span>
            )}
          </div>
        </div>

        <div className="month-mark-row month-mark-row--split">
          <div className={`month-mark-field ${errors.month ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="attendance-month" className="month-mark-label">
              Attendance Month
            </label>
            <select
              id="attendance-month"
              className="month-mark-control"
              value={markMonthForm.month}
              onChange={(e) => handleMonthMarkChange('month', e.target.value)}
              disabled={isSubmitting}
            >
              {MONTHS
                .filter((_, index) => index <= new Date().getMonth())
                .map((month) => (
                  <option key={month} value={month}>
                    {month}
                  </option>
                ))}
            </select>
            {errors.month && (
              <span className="month-mark-error-msg">{errors.month}</span>
            )}
          </div>

          <div className={`month-mark-field ${errors.totalWorkingDays ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="working-days" className="month-mark-label">
              Total Working Days
            </label>
            <input
              id="working-days"
              type="number"
              min="0"
              max="31"
              step="0.5"
              placeholder="e.g., 27.5"
              className="month-mark-control"
              value={markMonthForm.totalWorkingDays}
              onChange={(e) => handleMonthMarkChange('totalWorkingDays', e.target.value)}
              disabled={isSubmitting}
            />
            {errors.totalWorkingDays && (
              <span className="month-mark-error-msg">{errors.totalWorkingDays}</span>
            )}
          </div>

          {/* <div className={`month-mark-field ${errors.paidDays ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="paid-days" className="month-mark-label">Paid Days</label>
            <input
              id="paid-days"
              type="number"
              min="0"
              max="31"
              step="0.5"
              placeholder="e.g., 22"
              className="month-mark-control"
              value={markMonthForm.paidDays}
              onChange={(e) => handleMonthMarkChange('paidDays', e.target.value)}
              disabled={isSubmitting}
            />
            {errors.paidDays && <span className="month-mark-error-msg">{errors.paidDays}</span>}
          </div> */}

          <div className={`month-mark-field ${errors.incentiveDays ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="incentive-days" className="month-mark-label">Incentive Days</label>
            <input
              id="incentive-days"
              type="number"
              min="0"
              max="31"
              step="0.5"
              className="month-mark-control"
              value={markMonthForm.incentiveDays}
              onChange={(e) => handleMonthMarkChange('incentiveDays', e.target.value)}
              disabled={isSubmitting}
            />
            {errors.incentiveDays && <span className="month-mark-error-msg">{errors.incentiveDays}</span>}
          </div>
        </div>

        <div className="month-mark-row">
          <div className={`month-mark-field ${errors.overtimeHours ? 'month-mark-field--error' : ''}`}>
            <label htmlFor="overtime-hours" className="month-mark-label">Overtime Hours (OT)</label>
            <input
              id="overtime-hours"
              type="number"
              min="0"
              step="any"
              placeholder="e.g., 2.5"
              className="month-mark-control"
              value={markMonthForm.overtimeHours}
              onChange={(e) => handleMonthMarkChange('overtimeHours', e.target.value)}
              disabled={isSubmitting}
            />
            {errors.overtimeHours && <span className="month-mark-error-msg">{errors.overtimeHours}</span>}
          </div>
        </div>

        <div className="month-mark-actions">
          <Button
            type="submit"
            className="month-mark-btn month-mark-btn--primary"
            disabled={isSubmitting}
            icon={<Check size={16} />}
          >
            {isSubmitting ? "Saving..." : "Save Attendance"}
          </Button>
        </div>
      </form>
    </section>
  );

  const getFilterDefaultTitle = (filterObj, base) =>
    FILTER_LABELS[filterObj.filterType] || base || "Attendance";

  const getTableTitle = (defaultTitle, selectedDay, viewDateObj, filterObj) => {
    if (selectedDay !== null && viewDateObj) {
      const targetDate = new Date(viewDateObj);
      targetDate.setDate(selectedDay);

      return `Attendance — ${targetDate.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`;
    }
    if (filterObj.startDate && filterObj.endDate) {
      return `Attendance (${filterObj.startDate} to ${filterObj.endDate})`;
    }
    return defaultTitle;
  };

  const renderOrganizationView = () => (
    <>
      <AttendanceStats stats={orgStats} />
      <h1 className="attendance-title">Organization Attendance</h1>
      {canMarkForOthers ? renderMarkForm(employees, "Mark Attendance") : null}
      {canManageAttendance ? renderMarkMonthForm(employees, "Mark / Month Attendance") : null}
      {renderCalendarSection({
        title: orgCalendarTitle,
        viewDateObj: orgViewDate,
        calendarDays: orgCalendarDays,
        selectedDay: selectedOrgDay,
        onDaySelect: handleOrgDaySelect,
        onPrev: () => shiftOrgMonth(-1),
        onNext: () => shiftOrgMonth(1),
        showLeaveWfh: false,
        headerFilter: orgEmployeeFilter,
      })}
      <TodayAttendanceTable
        key={
          selectedOrgDay
            ? `org-day-${selectedOrgDay}`
            : `org-filter-${orgFilters.filterType}-${orgFilters.startDate}-${orgFilters.endDate}`
        }
        title={getTableTitle(
          `${getFilterDefaultTitle(orgFilters)} — All Employees`,
          selectedOrgDay,
          orgViewDate,
          orgFilters
        )}
        rows={displayedOrgRows}
        loading={loading}
        showActions
        canEdit={canMarkForOthers}
        onRecordEdited={loadOrgData}
        target="org"
        downloadParams={buildListParams("org", orgViewDate, selectedOrgDay, orgFilters, { page: 1, limit: 10 })}
        filters={orgFilters}
        onFilterChange={handleOrgFilterChange}
        holiday={selectedOrgDay !== null ? orgCalendar.holidays[selectedOrgDay] : null}
        weekOff={selectedOrgDay !== null ? orgCalendar.weekOffs[selectedOrgDay] : null}
        isCalendarSelection={selectedOrgDay !== null}
        onClearSelectedDay={() => { setSelectedOrgDay(null); setOrgPagination((p) => ({ ...p, page: 1 })); }}
      />

      {orgPagination.pages > 1 && (
        <Pagination
          currentPage={orgPagination.page}
          totalPages={orgPagination.pages}
          totalRecords={orgPagination.total}
          limit={orgPagination.limit}
          onPageChange={setPage => setOrgPagination(p => ({ ...p, page: setPage }))}
          showPageSize
          onPageSizeChange={limit => setOrgPagination(p => ({ ...p, limit, page: 1 }))}
        />
      )}
    </>
  );

  const renderHRView = () => (
    <>
      <AttendanceStats stats={selfStats} />
      {renderSelfAttendanceSection("My Check In / Out")}
      <div className="attendance-employee-secondary">
        {renderCalendarSection({
          title: `${personalMonthLabel} — My Calendar`,
          viewDateObj: personalViewDate,
          calendarDays: personalCalendarDays,
          selectedDay: selectedPersonalDay,
          onDaySelect: handlePersonalDaySelect,
          onPrev: () => shiftPersonalMonth(-1),
          onNext: () => shiftPersonalMonth(1),
        })}

      </div>
      <TodayAttendanceTable
        key={
          selectedPersonalDay
            ? `self-day-${selectedPersonalDay}`
            : `self-filter-${selfFilters.filterType}-${selfFilters.startDate}-${selfFilters.endDate}`
        }
        title={getTableTitle("My Attendance History", selectedPersonalDay, personalViewDate, selfFilters)}
        rows={displayedPersonalRows}
        loading={loading}
        target="self"
        downloadParams={buildListParams("self", personalViewDate, selectedPersonalDay, selfFilters, { page: 1, limit: 10 })}
        filters={selfFilters}
        onFilterChange={handleSelfFilterChange}
        holiday={selectedPersonalDay !== null ? selfCalendar.holidays[selectedPersonalDay] : null}
        weekOff={selectedPersonalDay !== null ? selfCalendar.weekOffs[selectedPersonalDay] : null}
        isCalendarSelection={selectedPersonalDay !== null}
        onClearSelectedDay={() => { setSelectedPersonalDay(null); setSelfPagination((p) => ({ ...p, page: 1 })); }}
      />

      {selfPagination.pages > 1 && (
        <Pagination
          currentPage={selfPagination.page}
          totalPages={selfPagination.pages}
          totalRecords={selfPagination.total}
          limit={selfPagination.limit}
          onPageChange={setPage => setSelfPagination(p => ({ ...p, page: setPage }))}
          showPageSize
          onPageSizeChange={limit => setSelfPagination(p => ({ ...p, limit, page: 1 }))}
        />
      )}

      {/* My Team: only when RBAC grants attendance:view-team and hasTeam. */}
      {showTeamAttendance ? (
        <div>
          <TodayAttendanceTable
            key={`team-filter-${teamFilters.filterType}-${teamFilters.startDate}-${teamFilters.endDate}`}
            title={`${getFilterDefaultTitle(teamFilters)} — My Team`}
            rows={displayedTeamRows}
            loading={loading}
            target="team"
            downloadParams={buildListParams("team", personalViewDate, null, teamFilters, { page: 1, limit: 10 })}
            filters={teamFilters}
            onFilterChange={handleTeamFilterChange}
          />

          {teamPagination.pages > 1 && (
            <Pagination
              currentPage={teamPagination.page}
              totalPages={teamPagination.pages}
              totalRecords={teamPagination.total}
              limit={teamPagination.limit}
              onPageChange={setPage => setTeamPagination(p => ({ ...p, page: setPage }))}
              showPageSize
              onPageSizeChange={limit => setTeamPagination(p => ({ ...p, limit, page: 1 }))}
            />
          )}
        </div>
      ) : null}
      {(canViewOrg || canMarkForOthers || canManageAttendance) ? (
        <>
          <h1 className="attendance-title">Organization Attendance</h1>
          {/* Separate permissions: Mark/Correct needs attendance:mark,
              Mark/Month needs attendance:manage. Both live only in here. */}
          {canMarkForOthers ? renderMarkForm(employees, "Mark / Correct Attendance") : null}
          {canManageAttendance ? renderMarkMonthForm(employees, "Mark / Month Attendance") : null}

          {/* Today's Attendance — All Employees (table + calendar) needs
              attendance:view-org (manage also unlocks it). */}
          {canViewOrg ? (
            <>
              {renderCalendarSection({
                title: orgCalendarTitle,
                viewDateObj: orgViewDate,
                calendarDays: orgCalendarDays,
                selectedDay: selectedOrgDay,
                onDaySelect: handleOrgDaySelect,
                onPrev: () => shiftOrgMonth(-1),
                onNext: () => shiftOrgMonth(1),
                showLeaveWfh: false,
                headerFilter: orgEmployeeFilter,
              })}
              <TodayAttendanceTable
                key={
                  selectedOrgDay
                    ? `org-day-${selectedOrgDay}`
                    : `org-filter-${orgFilters.filterType}-${orgFilters.startDate}-${orgFilters.endDate}`
                }
                title={getTableTitle(
                  `${getFilterDefaultTitle(orgFilters)} — All Employees`,
                  selectedOrgDay,
                  orgViewDate,
                  orgFilters
                )}
                rows={displayedOrgRows}
                loading={loading}
                showActions
                canEdit={canMarkForOthers}
                onRecordEdited={loadOrgData}
                target="org"
                downloadParams={buildListParams("org", orgViewDate, selectedOrgDay, orgFilters, { page: 1, limit: 10 })}
                filters={orgFilters}
                onFilterChange={handleOrgFilterChange}
                holiday={selectedOrgDay !== null ? orgCalendar.holidays[selectedOrgDay] : null}
                weekOff={selectedOrgDay !== null ? orgCalendar.weekOffs[selectedOrgDay] : null}
                isCalendarSelection={selectedOrgDay !== null}
                onClearSelectedDay={() => { setSelectedOrgDay(null); setOrgPagination((p) => ({ ...p, page: 1 })); }}
              />

              {orgPagination.pages > 1 && (
                <Pagination
                  currentPage={orgPagination.page}
                  totalPages={orgPagination.pages}
                  totalRecords={orgPagination.total}
                  limit={orgPagination.limit}
                  onPageChange={setPage => setOrgPagination(p => ({ ...p, page: setPage }))}
                  showPageSize
                  onPageSizeChange={limit => setOrgPagination(p => ({ ...p, limit, page: 1 }))}
                />
              )}
            </>
          ) : null}
        </>
      ) : null}
    </>
  );

  const renderEmployeeView = () => (
    <>
      <AttendanceStats stats={selfStats} />
      {renderSelfAttendanceSection("Today's Check In / Out")}
      {renderCalendarSection({
        title: `${personalMonthLabel} — My Calendar`,
        viewDateObj: personalViewDate,
        calendarDays: personalCalendarDays,
        selectedDay: selectedPersonalDay,
        onDaySelect: handlePersonalDaySelect,
        onPrev: () => shiftPersonalMonth(-1),
        onNext: () => shiftPersonalMonth(1),
      })}

      <TodayAttendanceTable
        key={
          selectedPersonalDay
            ? `day-${selectedPersonalDay}`
            : `filter-${selfFilters.filterType}-${selfFilters.startDate}-${selfFilters.endDate}`
        }
        title={getTableTitle("My Attendance History", selectedPersonalDay, personalViewDate, selfFilters)}
        rows={displayedPersonalRows}
        loading={loading}
        target="self"
        downloadParams={buildListParams("self", personalViewDate, selectedPersonalDay, selfFilters, { page: 1, limit: 10 })}
        filters={selfFilters}
        onFilterChange={handleSelfFilterChange}
        holiday={selectedPersonalDay !== null ? selfCalendar.holidays[selectedPersonalDay] : null}
        weekOff={selectedPersonalDay !== null ? selfCalendar.weekOffs[selectedPersonalDay] : null}
        isCalendarSelection={selectedPersonalDay !== null}
        onClearSelectedDay={() => { setSelectedPersonalDay(null); setSelfPagination((p) => ({ ...p, page: 1 })); }}
      />

      {selfPagination.pages > 1 && (
        <Pagination
          currentPage={selfPagination.page}
          totalPages={selfPagination.pages}
          totalRecords={selfPagination.total}
          limit={selfPagination.limit}
          onPageChange={setPage => setSelfPagination(p => ({ ...p, page: setPage }))}
          showPageSize
          onPageSizeChange={limit => setSelfPagination(p => ({ ...p, limit, page: 1 }))}
        />
      )}

      {showTeamAttendance && (
        <div>
          <TodayAttendanceTable
            key={`team-filter-${teamFilters.filterType}-${teamFilters.startDate}-${teamFilters.endDate}`}
            title={`${getFilterDefaultTitle(teamFilters)} — My Team`}
            rows={displayedTeamRows}
            loading={loading}
            target="team"
            downloadParams={buildListParams("team", personalViewDate, null, teamFilters, { page: 1, limit: 10 })}
            filters={teamFilters}
            onFilterChange={handleTeamFilterChange}
          />

          {teamPagination.pages > 1 && (
            <Pagination
              currentPage={teamPagination.page}
              totalPages={teamPagination.pages}
              totalRecords={teamPagination.total}
              limit={teamPagination.limit}
              onPageChange={setPage => setTeamPagination(p => ({ ...p, page: setPage }))}
              showPageSize
              onPageSizeChange={limit => setTeamPagination(p => ({ ...p, limit, page: 1 }))}
            />
          )}
        </div>
      )}
    </>
  );

  const roleViews = {
    Organization: renderOrganizationView,
    HR: renderHRView,
    Employee: renderEmployeeView,
  };

  return (
    <MainLayout>
      <div className="attendance-page">
        {error ? <p className="attendance-alert attendance-alert--error">{error}</p> : null}
        {roleViews[viewRole]?.()}

        {/* Selfie Camera Capture Modal */}
        <SelfieCapture
          open={showSelfieModal}
          mode={attendanceAction}
          onClose={() => !checkInSubmitting && setShowSelfieModal(false)}
          onCapture={handleSelfieCapture}
          submitting={checkInSubmitting}
        />

        {isReportModalOpen && <MonthlyAttendanceReport handleReportModalClose={handleReportModalClose}/>}

        {/* Confirmation Modal */}
        <ConfirmModal
          open={modal.open}
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          variant={modal.variant}
          loading={actionLoading}
          onConfirm={modal.onConfirm}
          onCancel={closeModal}
        />

        {showMonthlyUploadModal ? (
          <div className="month-upload-backdrop" role="presentation">
            <section className="month-upload-modal" role="dialog" aria-modal="true" aria-labelledby="month-upload-title">
              <header className="month-upload-modal__header">
                <div>
                  <h2 id="month-upload-title">Bulk Upload Monthly Attendance</h2>
                  <p>Upload an Excel file using Employee Code to identify each employee.</p>
                </div>
                <button
                  type="button"
                  className="month-upload-close"
                  onClick={() => !monthlyUploadLoading && setShowMonthlyUploadModal(false)}
                  aria-label="Close bulk upload"
                >
                  <X size={20} />
                </button>
              </header>

              <div className="month-upload-modal__body">
                <div className="month-upload-template-download">
                  <span>Need the required format?</span>
                  <button type="button" onClick={handleDownloadMonthlyUploadTemplate} disabled={monthlyTemplateDownloading}>
                    {monthlyTemplateDownloading ? "Preparing template..." : "Download Sample Excel Template"}
                  </button>
                </div>
                <div
                  className={`month-upload-drop-zone ${monthlyUploadDragActive ? "drag-active" : ""}`}
                  onDragEnter={handleMonthlyUploadDrag}
                  onDragLeave={handleMonthlyUploadDrag}
                  onDragOver={handleMonthlyUploadDrag}
                  onDrop={handleMonthlyUploadDrop}
                >
                  <input
                    ref={monthlyUploadInputRef}
                    id="monthly-upload-file"
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={(event) => setMonthlyUploadFileSafely(event.target.files?.[0])}
                    disabled={monthlyUploadLoading}
                    hidden
                  />
                  <label htmlFor="monthly-upload-file">
                    {monthlyUploadFile ? (
                      <><strong>{monthlyUploadFile.name}</strong><small>{(monthlyUploadFile.size / 1024).toFixed(1)} KB · Click to replace</small></>
                    ) : (
                      <><strong>Drop your Excel file here</strong><small>or click to browse (.xlsx, .xls · max 5 MB)</small></>
                    )}
                  </label>
                </div>

                {monthlyUploadResult ? (
                  <div className={`month-upload-result ${monthlyUploadResult.errors?.length ? "month-upload-result--errors" : ""}`}>
                    {monthlyUploadResult.totalRows !== undefined ? (
                      <p className="month-upload-summary">
                        Total: {monthlyUploadResult.totalRows} · Uploaded: {monthlyUploadResult.uploaded} · Failed: {monthlyUploadResult.failed} · Skipped (no attendance entered): {monthlyUploadResult.skipped || 0}
                      </p>
                    ) : null}
                    {monthlyUploadResult.errors?.length ? (
                      <ul className="month-upload-errors">
                        {monthlyUploadResult.errors.map((item, index) => (
                          <li key={`${item.row || "error"}-${index}`}>
                            {item}
                            {/* {item.row ? `Row ${item.row} (${item.employeeCode}): ` : ""}{item.message} */}
                          </li>
                        ))}
                      </ul>
                    ) : monthlyUploadResult.uploaded ? (
                      <p className="month-upload-success">
                        {monthlyUploadResult.skipped ? "All filled rows were uploaded successfully." : "All rows were uploaded successfully."}
                      </p>
                    ) : monthlyUploadResult.totalRows !== undefined ? (
                      <p className="month-upload-summary">No attendance was entered in the uploaded file.</p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <footer className="month-upload-modal__actions">
                <Button type="button" variant="secondary" onClick={() => setShowMonthlyUploadModal(false)} disabled={monthlyUploadLoading}>
                  Close
                </Button>
                <Button type="button" icon={<Upload size={16} />} onClick={handleMonthlyBulkUpload} disabled={monthlyUploadLoading || !monthlyUploadFile}>
                  {monthlyUploadLoading ? "Uploading..." : "Upload File"}
                </Button>
              </footer>
            </section>
          </div>
        ) : null}
      </div>
    </MainLayout>
  );
}

export default function AttendancePage() {
  return (
    <ToastProvider>
      <Attendance />
    </ToastProvider>
  );
}
