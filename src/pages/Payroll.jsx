import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { Upload } from "lucide-react";
import {
  previewPayroll,
  getAttendanceSources,
  calculateSinglePayroll,
  calculateBulkPayroll,
  getAllPayrollRecords,
  approvePayrollEntry,
  deletePayrollEntry,
  bulkApprovePayrolls,
  sendPayslipEmail,
  reopenPayroll,
  releasePayroll,
  addPayrollAdjustment,
  removePayrollAdjustment,
  downloadWageSheet,
} from "../services/payrollService";
import { useAllEmployees } from "../hooks/useEmployees";
import { useDepartments } from "../hooks/useDepartments";
import { isSiteVendor } from "../utils/vendorIdhelper";
import { getCurrentUser } from "../services/authService";
import { getStoredUser, canManagePayroll } from "../utils/roles";
import { MONTH_NUMBER_TO_NAME, MONTH_NAME_TO_NUMBER, getAvailableMonths } from "../utils/payrollConstants";
import { payrollHasBreakdown, enrichPayrollRecord } from "../utils/payrollRecord";
import { downloadPayrollPdf } from "../utils/generateSalarySlipPdf";
import { saveDownload } from "../utils/saveDownload";
import PayrollManager from "../components/payroll/PayrollManager";
import PayrollAgentChat, { AGENT_GREETING } from "../components/payroll/PayrollAgentChat";
import PayslipsTab from "../components/payroll/PayslipsTab";
import ConsultancyPayslipsTab from "../components/payroll/ConsultancyPayslipsTab";
import PayrollTabs from "../components/payroll/PayrollTabs";
import PayrollBreakdownDrawer from "../components/PayrollBreakdownDrawer";
import PayrollStatusBanner from "../components/payroll/PayrollStatusBanner";
import PayrollBulkStructureModal from "../components/payroll/PayrollBulkStructureModal";
import "./Payroll.css";
import MainLayout from "../layouts/MainLayout";

export default function Payroll() {
  const storedUser = getStoredUser();
  const isAdminOrHR = canManagePayroll(storedUser?.role);
  const [user, setUser] = useState(storedUser);
  const isConsultancyUser = !isAdminOrHR && Boolean(user?.isConsultancy);
  const [searchParams] = useSearchParams();
  const tabFromUrl = searchParams.get("tab");

  const [activeTab, setActiveTab] = useState(tabFromUrl || (isAdminOrHR ? "payroll" : "payslips"));
  // Records / Payslips period filter
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  // Calculator period (independent of records filter)
  const [calcMonth, setCalcMonth] = useState(new Date().getMonth() + 1);
  const [calcYear, setCalcYear] = useState(new Date().getFullYear());
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [payrollPagination, setPayrollPagination] = useState({
    page: 1,
    limit: 25,
    total: 0,
    pages: 0,
  });
  const [payrollSummary, setPayrollSummary] = useState({
    total: 0,
    pending: 0,
    approved: 0,
    totalGross: 0,
    totalNet: 0,
    totalDeductions: 0,
    canDownloadWageSheet: false,
  });
  const [payrollReviewFilter, setPayrollReviewFilter] = useState("all");
  const [payslipTypeFilter, setPayslipTypeFilter] = useState("all");
  const [listLoading, setListLoading] = useState(false);
  // Department/site scoping: bulk calculator + wage sheet download.
  // ("Site" label for site vendors, "Department" otherwise.)
  const siteLabel = isSiteVendor() ? "Site" : "Department";
  const [calcDeptId, setCalcDeptId] = useState("");
  const [wageDeptId, setWageDeptId] = useState("");
  // Department/site filter for the payroll records list (Payroll tab).
  const [recordDeptId, setRecordDeptId] = useState("");

  const { data: employees = [], refetch: refetchEmployees } = useAllEmployees({ enabled: isAdminOrHR });
  const { data: departments = [] } = useDepartments(storedUser?.vendorId, {
    enabled: isAdminOrHR && Boolean(storedUser?.vendorId),
  });
  const [payrolls, setPayrolls] = useState([]);
  const [notLinkedToEmployee, setNotLinkedToEmployee] = useState(false);

  const [selectedRecord, setSelectedRecord] = useState(null);
  const [showDetailsPopup, setShowDetailsPopup] = useState(false);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [downloadingWageSheet, setDownloadingWageSheet] = useState(false);
  const [statusMessage, setStatusMessage] = useState({ type: "", text: "" });
  const [bulkResult, setBulkResult] = useState(null);
  const [showAllSkipped, setShowAllSkipped] = useState(false);
  const [showStructureModal, setShowStructureModal] = useState(false);

  const [confirmModal, setConfirmModal] = useState({ open: false, title: "", message: "", onConfirm: null });
  const [deleteModal, setDeleteModal] = useState({ open: false, payrollId: null });
  // Open when employees in scope have both daily attendance and uploaded working days.
  const [sourceChoice, setSourceChoice] = useState(null); // { summary, period, value, resolve }
  // Assistant chat history lives HERE (page level), not in the chat panel —
  // switching tabs unmounts the panel, and this keeps the conversation until refresh.
  const [agentMessages, setAgentMessages] = useState([AGENT_GREETING]);

  const handleYearChange = (newYear) => {
    setSelectedYear(newYear);
    const available = getAvailableMonths(newYear);
    setSelectedMonth((prev) => {
      const maxMonth = available[available.length - 1]?.value || 12;
      return prev > maxMonth ? maxMonth : prev;
    });
  };

  const handleCalcYearChange = (newYear) => {
    setCalcYear(newYear);
    const available = getAvailableMonths(newYear);
    setCalcMonth((prev) => {
      const maxMonth = available[available.length - 1]?.value || 12;
      return prev > maxMonth ? maxMonth : prev;
    });
  };

  const closeDetailsPopup = () => {
    setShowDetailsPopup(false);
    setBreakdownLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setPayrollPagination((p) => ({ ...p, page: 1 }));
  }, [debouncedSearch, selectedMonth, selectedYear, activeTab, payrollReviewFilter, payslipTypeFilter, recordDeptId, wageDeptId]);

  const loadPayrollList = useCallback(
    async (clearMessage = true) => {
      if (!user) return;
      if (clearMessage) {
        setStatusMessage({ type: "", text: "" });
        setBulkResult(null);
      }

      setListLoading(true);
      try {
        const params = {
          month: MONTH_NUMBER_TO_NAME[selectedMonth],
          year: selectedYear,
          page: payrollPagination.page,
          limit: payrollPagination.limit,
        };
        if (debouncedSearch) params.search = debouncedSearch;
        // Site filter is per-tab: records filter on the Payroll tab,
        // wage-sheet/site filter on the Payslips tab.
        const activeDeptId = activeTab === "payslips" ? wageDeptId : recordDeptId;
        if (activeDeptId) params.departmentId = activeDeptId;
        if (activeTab === "payroll" && isAdminOrHR && payrollReviewFilter !== "all") {
          params.reviewStatus = payrollReviewFilter;
        }
        if (activeTab === "payslips" && payslipTypeFilter !== "all") {
          params.payrollType = payslipTypeFilter;
        }

        const payrollRes = await getAllPayrollRecords(params);
        setPayrolls(payrollRes.data?.data || []);
        setNotLinkedToEmployee(Boolean(payrollRes.data?.notLinked));

        const pag = payrollRes.data?.pagination;
        if (pag) {
          setPayrollPagination((prev) => ({
            ...prev,
            page: pag.page,
            limit: pag.limit,
            total: pag.total,
            pages: pag.pages,
          }));
        }
        if (payrollRes.data?.summary) {
          setPayrollSummary(payrollRes.data.summary);
        }
      } catch (error) {
        console.error("Error loading payroll data:", error);
        setStatusMessage({ type: "error", text: "Failed to load payroll data. Please refresh." });
      } finally {
        setListLoading(false);
      }
    },
    [
      user,
      selectedMonth,
      selectedYear,
      debouncedSearch,
      payrollPagination.page,
      payrollPagination.limit,
      activeTab,
      isAdminOrHR,
      payrollReviewFilter,
      payslipTypeFilter,
      recordDeptId,
      wageDeptId,
    ]
  );

  const loadData = async (clearMessage = true) => {
    await loadPayrollList(clearMessage);
  };

  useEffect(() => {
    if (isAdminOrHR) return;
    const bootstrap = async () => {
      try {
        const me = await getCurrentUser();
        if (me?.user) {
          localStorage.setItem("user", JSON.stringify(me.user));
          setUser(me.user);
        }
      } catch {
        // keep stored user
      }
    };
    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadPayrollList(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedMonth,
    selectedYear,
    debouncedSearch,
    payrollPagination.page,
    payrollPagination.limit,
    activeTab,
    payrollReviewFilter,
    payslipTypeFilter,
    recordDeptId,
    wageDeptId,
    user?.vendorId,
    user?.employeeCode,
  ]);

  useEffect(() => {
    if (tabFromUrl && isAdminOrHR) setActiveTab(tabFromUrl);
  }, [tabFromUrl, isAdminOrHR]);

  // Clear banners when switching tabs (Payroll ↔ Payslips etc.)
  useEffect(() => {
    setStatusMessage({ type: "", text: "" });
    setBulkResult(null);
    setShowAllSkipped(false);
  }, [activeTab]);

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    setStatusMessage({ type: "", text: "" });
    setBulkResult(null);
    setShowAllSkipped(false);
  };

  /**
   * Monthly payroll only: when some employees in scope have BOTH daily attendance
   * and uploaded working days, ask which one to use. Resolves "daily" | "monthly",
   * undefined when there is nothing to choose, or null when cancelled / the check failed.
   */
  const chooseAttendanceSource = async ({ month, year, payrollType, employeeIds, departmentId }) => {
    if (payrollType === "daily") return undefined;
    let summary;
    try {
      const res = await getAttendanceSources({
        month,
        year,
        employeeIds: employeeIds?.length ? employeeIds.join(",") : undefined,
        departmentId: departmentId || undefined,
      });
      summary = res.data?.data;
    } catch (error) {
      setStatusMessage({
        type: "error",
        text: error.response?.data?.message || "Could not check attendance for this period. Please try again.",
      });
      return null;
    }
    if (!summary?.both) return undefined;
    return new Promise((resolve) =>
      setSourceChoice({ summary, period: `${MONTH_NUMBER_TO_NAME[month]} ${year}`, value: "", resolve })
    );
  };

  const closeSourceChoice = (value) => {
    sourceChoice?.resolve(value);
    setSourceChoice(null);
  };

  const handlePreview = async (params) => {
    setStatusMessage({ type: "", text: "" });
    const emp = employees.find((e) => e.employeeCode === params.employeeId);
    const attendanceSource = await chooseAttendanceSource({ ...params, employeeIds: emp?._id ? [emp._id] : undefined });
    if (attendanceSource === null) return;
    setActionLoading(true);
    try {
      setSelectedRecord(
        enrichPayrollRecord(
          {
            employeeCode: params.employeeId,
            employeeName: emp?.name || params.employeeId,
            month: MONTH_NUMBER_TO_NAME[selectedMonth],
            year: selectedYear,
          },
          employees
        )
      );
      setShowDetailsPopup(true);
      setBreakdownLoading(true);

      const monthStr = `${params.year}-${String(params.month).padStart(2, "0")}`;
      const res = await previewPayroll({
        employeeId: params.employeeId,
        month: monthStr,
        payrollType: params.payrollType,
        payrollDate: params.payrollDate,
        attendanceSource,
      });
      if (res.data?.success) {
        setSelectedRecord(enrichPayrollRecord(res.data.data, employees));
      } else {
        throw new Error(res.data?.message || "Failed to generate preview");
      }
    } catch (error) {
      closeDetailsPopup();
      setStatusMessage({
        type: "error",
        text: error.response?.data?.message || error.message || "Failed to preview payroll.",
      });
    } finally {
      setBreakdownLoading(false);
      setActionLoading(false);
    }
  };

  const handleCalculateSingle = async (params) => {
    setStatusMessage({ type: "", text: "" });
    const attendanceSource = await chooseAttendanceSource({ ...params, employeeIds: [params.employeeId] });
    if (attendanceSource === null) return;
    setActionLoading(true);
    try {
      const res = await calculateSinglePayroll({ ...params, attendanceSource });
      if (res.data?.success) {
        setStatusMessage({
          type: "success",
          text: `Payroll calculated for ${params.employeeId}. Review and approve.`,
        });
        loadData();
      } else {
        throw new Error(res.data?.message || "Calculation failed");
      }
    } catch (error) {
      setStatusMessage({
        type: "error",
        text: error.response?.data?.message || error.message || "Failed to calculate payroll.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleBulkCalculate = async (params) => {
    setStatusMessage({ type: "", text: "" });
    const attendanceSource = await chooseAttendanceSource(params);
    if (attendanceSource === null) return;
    const sourceNote =
      attendanceSource === "daily"
        ? " Employees with both will use daily attendance."
        : attendanceSource === "monthly"
          ? " Employees with both will use uploaded working days."
          : "";
    const empCount = params.employeeIds ? params.employeeIds.length : "all";
    const deptName = params.departmentId
      ? departments.find((d) => String(d._id) === String(params.departmentId))?.name
      : "";
    const scopeNote = deptName ? ` in ${siteLabel} "${deptName}"` : "";
    setConfirmModal({
      open: true,
      title: "Bulk Calculate",
      message: `Calculate payroll for ${empCount} employees${scopeNote}? This will overwrite any existing calculations for this period.${sourceNote}`,
      onConfirm: async () => {
        setConfirmModal({ open: false, title: "", message: "", onConfirm: null });
        setActionLoading(true);
        setStatusMessage({ type: "", text: "" });
        try {
          const res = await calculateBulkPayroll({
            month: params.month,
            year: params.year,
            employeeIds: params.employeeIds,
            payrollType: params.payrollType,
            payrollDate: params.payrollDate,
            departmentId: params.departmentId || undefined,
            attendanceSource,
          });
          const data = res.data?.data;
          const skipped = data?.skipped || [];
          const skippedCount = skipped.length;
          const successCount = data?.success?.length || 0;
          const failedCount = data?.failed?.length || 0;
          const skipNote = skippedCount > 0 ? `, ${skippedCount} skipped` : "";
          let messageText = res.data?.message || `Payroll calculated: ${successCount} succeeded, ${failedCount} failed${skipNote}.`;
          const missingCTC = skipped.filter((s) => /CTC\/Salary Structure|salary structure/i.test(s.reason || ""));
          const otherSkipped = skipped.filter((s) => !/CTC\/Salary Structure|salary structure/i.test(s.reason || ""));
          // Short status message — detailed list shown in formatted panel below
          if (skippedCount > 0 && missingCTC.length > 0) {
            messageText = `Payroll calculated: ${successCount} succeeded, ${failedCount} failed, ${skippedCount} skipped. CTC/Salary Structure not assigned for ${missingCTC.length} employee(s) — details below.`;
          } else if (skippedCount > 0) {
            messageText = `Payroll calculated: ${successCount} succeeded, ${failedCount} failed, ${skippedCount} skipped — details below.`;
          }
          const hasOnlySkipped = successCount === 0 && failedCount === 0 && skippedCount > 0;
          const msgType = hasOnlySkipped || (missingCTC.length > 0 && successCount === 0) ? "error" : "success";
          setStatusMessage({ type: msgType, text: messageText });
          // Store structured result for formatted display (only after bulk calculate)
          setBulkResult({
            successCount,
            failedCount,
            skippedCount,
            missingCTC,
            otherSkipped,
            skipped,
            success: data?.success || [],
            failed: data?.failed || [],
            period: { month: params.month, year: params.year, payrollType: params.payrollType, departmentName: deptName || "" },
          });
          setShowAllSkipped(false);
          loadData(false);
        } catch (error) {
          setStatusMessage({
            type: "error",
            text: error.response?.data?.message || error.message || "Failed to run bulk calculation.",
          });
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleApproveSingle = async (payrollId) => {
    setActionLoading(true);
    try {
      await approvePayrollEntry(payrollId);
      setStatusMessage({ type: "success", text: "Payroll approved." });
      loadData();
    } catch (error) {
      setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteSingle = async (payrollId) => {
    setDeleteModal({ open: true, payrollId });
  };

  const handleDeleteConfirm = async () => {
    const { payrollId } = deleteModal;
    setDeleteModal({ open: false, payrollId: null });
    setActionLoading(true);
    try {
      await deletePayrollEntry(payrollId);
      setStatusMessage({ type: "success", text: "Payroll deleted." });
      loadData();
    } catch (error) {
      setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleBulkApprove = async (payrollIds, comment) => {
    setConfirmModal({
      open: true,
      title: "Bulk Approve",
      message: `Approve ${payrollIds.length} payroll record(s)? This action cannot be undone.`,
      onConfirm: async () => {
        setConfirmModal({ open: false, title: "", message: "", onConfirm: null });
        setActionLoading(true);
        try {
          const res = await bulkApprovePayrolls(payrollIds, comment);
          const data = res.data?.data;
          setStatusMessage({
            type: "success",
            text: `Bulk approve: ${data?.approved || 0} approved, ${data?.failed || 0} failed.`,
          });
          loadData();
        } catch (error) {
          setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleViewBreakdown = async (record) => {
    const enriched = enrichPayrollRecord(record, employees);
    setSelectedRecord(enriched);
    setShowDetailsPopup(true);
    if (payrollHasBreakdown(enriched)) return;

    setBreakdownLoading(true);
    try {
      const monthNum = MONTH_NAME_TO_NUMBER[record.month] || 1;
      const monthStr = `${record.year}-${String(monthNum).padStart(2, "0")}`;
      const previewRes = await previewPayroll({ employeeId: record.employeeCode, month: monthStr });
      setSelectedRecord(
        enrichPayrollRecord(
          {
            ...previewRes.data.data,
            _id: record._id,
            status: record.status,
            approvalStatus: record.approvalStatus,
            oneOffAdjustments: record.oneOffAdjustments || [],
            payrollCode: record.payrollCode,
          },
          employees
        )
      );
    } catch (err) {
      setStatusMessage({ type: "error", text: err.response?.data?.message || err.message || "Failed to load breakdown." });
    } finally {
      setBreakdownLoading(false);
    }
  };

  const handleDownloadPDF = async (record) => {
    setDownloadingId(record._id);
    try {
      await downloadPayrollPdf(record, { isAdminOrHR });
    } catch (err) {
      setStatusMessage({ type: "error", text: "Failed to compile PDF: " + (err.response?.data?.message || err.message) });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadWageSheet = async () => {
    const monthName = MONTH_NUMBER_TO_NAME[selectedMonth];
    if (!payrollSummary.canDownloadWageSheet) {
      setStatusMessage({
        type: "error",
        text: `No payroll records found for ${monthName} ${selectedYear}. Generate payroll first, then download the Wage Sheet.`,
      });
      return;
    }
    const wageDeptName = wageDeptId
      ? departments.find((d) => String(d._id) === String(wageDeptId))?.name
      : "";
    setDownloadingWageSheet(true);
    try {
      const res = await downloadWageSheet(selectedMonth, selectedYear, wageDeptId || null);
      const blob = new Blob([res.data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const deptSuffix = wageDeptName ? ` - ${wageDeptName}` : "";
      await saveDownload(
        blob,
        `Wage Sheet ${MONTH_NUMBER_TO_NAME[selectedMonth].slice(0, 3)} ${selectedYear}${deptSuffix}.xlsx`
      );
      setStatusMessage({
        type: "success",
        text: `Wage sheet for ${MONTH_NUMBER_TO_NAME[selectedMonth]} ${selectedYear}${wageDeptName ? ` (${siteLabel}: ${wageDeptName})` : ""} downloaded.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text:
          err.response?.data?.message ||
          err.message ||
          "Failed to download wage sheet.",
      });
    } finally {
      setDownloadingWageSheet(false);
    }
  };

  const handleSendPayslipEmail = async (record) => {
    if (!record?._id) return;
    setActionLoading(true);
    try {
      await sendPayslipEmail(record._id);
      setStatusMessage({ type: "success", text: `Payslip emailed to ${record.employeeName}.` });
      loadData();
    } catch (error) {
      setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleReopenPayroll = async (record) => {
    if (!record?._id) return;
    setConfirmModal({
      open: true,
      title: "Reopen Payroll",
      message: `Reopen payslip for ${record.employeeName}? This will reset the approval status.`,
      onConfirm: async () => {
        setConfirmModal({ open: false, title: "", message: "", onConfirm: null });
        setActionLoading(true);
        try {
          const res = await reopenPayroll(record._id);
          setStatusMessage({ type: "success", text: res.data?.message || `Payslip reopened for ${record.employeeName}.` });
          loadData();
        } catch (error) {
          setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleReleasePayroll = async (record) => {
    if (!record?._id) return;
    setActionLoading(true);
    try {
      const res = await releasePayroll(record._id);
      setStatusMessage({ type: "success", text: res.data?.message || `Payslip released for ${record.employeeName}.` });
      loadData();
    } catch (error) {
      setStatusMessage({ type: "error", text: error.response?.data?.message || error.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddAdjustment = async (payload) => {
    if (!selectedRecord?._id) throw new Error("Save payroll before adding adjustments");
    setActionLoading(true);
    try {
      const res = await addPayrollAdjustment(selectedRecord._id, payload);
      if (res.data?.data) setSelectedRecord(enrichPayrollRecord(res.data.data, employees));
      loadData();
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveAdjustment = async (adjId) => {
    if (!selectedRecord?._id) return;
    setConfirmModal({
      open: true,
      title: "Remove Adjustment",
      message: "Remove this adjustment?",
      onConfirm: async () => {
        setConfirmModal({ open: false, title: "", message: "", onConfirm: null });
        setActionLoading(true);
        try {
          const res = await removePayrollAdjustment(selectedRecord._id, adjId);
          if (res.data?.data) setSelectedRecord(enrichPayrollRecord(res.data.data, employees));
          loadData();
        } catch (err) {
          setStatusMessage({ type: "error", text: err.response?.data?.message || err.message });
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  // const metrics = useMemo(() => {
  //   let totalPayroll = 0, earnings = 0, deductions = 0;
  //   filteredHistory.forEach((item) => {
  //     totalPayroll += item.netSalary || 0;
  //     earnings += item.totalEarnings || 0;
  //     deductions += item.totalDeduction || 0;
  //   });
  //   return { totalPayroll, earnings, deductions, processed: filteredHistory.length };
  // }, [filteredHistory]);

  return (
    <MainLayout>
      <main className={`payroll-page${isAdminOrHR && activeTab === "assistant" ? " payroll-page--assistant" : ""}`}>
        <PayrollStatusBanner
          message={statusMessage}
          onDismiss={() => setStatusMessage({ type: "", text: "" })}
        />

        {bulkResult && (
          <div className="bulk-result-panel glass-morphism">
            <div className="bulk-result-header">
              <div>
                <h3 className="bulk-result-title">
                  Bulk Calculation Result — {MONTH_NUMBER_TO_NAME[bulkResult.period.month]} {bulkResult.period.year}
                  <span className="bulk-result-type"> {bulkResult.period.payrollType === "daily" ? "Daily" : "Monthly"}</span>
                  {bulkResult.period.departmentName ? (
                    <span className="bulk-result-type"> · {siteLabel}: {bulkResult.period.departmentName}</span>
                  ) : null}
                </h3>
                <p className="bulk-result-subtitle">
                  {bulkResult.successCount} succeeded · {bulkResult.failedCount} failed · {bulkResult.skippedCount} skipped out of{" "}
                  {bulkResult.successCount + bulkResult.failedCount + bulkResult.skippedCount} employees
                </p>
              </div>
              <button className="bulk-result-close" onClick={() => setBulkResult(null)} type="button" aria-label="Close">
                ×
              </button>
            </div>

            <div className="bulk-result-stats">
              <span className="bulk-stat bulk-stat--success">
                <strong>{bulkResult.successCount}</strong> Succeeded
              </span>
              <span className="bulk-stat bulk-stat--failed">
                <strong>{bulkResult.failedCount}</strong> Failed
              </span>
              <span className="bulk-stat bulk-stat--skipped">
                <strong>{bulkResult.skippedCount}</strong> Skipped
              </span>
            </div>

            {bulkResult.missingCTC.length > 0 && (
              <div className="bulk-result-section">
                <h4 className="bulk-result-section-title">
                  CTC/Salary Structure not assigned <span className="bulk-result-count">({bulkResult.missingCTC.length})</span>
                </h4>
                <p className="bulk-result-hint">
                  These employees were skipped. Please assign their salary structure before payroll calculation.
                </p>
                <div className="bulk-skipped-list">
                  {(showAllSkipped ? bulkResult.missingCTC : bulkResult.missingCTC.slice(0, 20)).map((s) => (
                    <span key={s.employeeCode} className="bulk-skipped-chip" title={`${s.name} (${s.employeeCode}) — ${s.reason}`}>
                      {s.name} <em>({s.employeeCode})</em>
                    </span>
                  ))}
                </div>
                {bulkResult.missingCTC.length > 20 && (
                  <button
                    className="bulk-result-toggle"
                    onClick={() => setShowAllSkipped((v) => !v)}
                    type="button"
                  >
                    {showAllSkipped ? "Show less" : `Show all ${bulkResult.missingCTC.length} employees`}
                  </button>
                )}
              </div>
            )}

            {bulkResult.otherSkipped.length > 0 && (
              <div className="bulk-result-section">
                <h4 className="bulk-result-section-title">
                  Other skipped <span className="bulk-result-count">({bulkResult.otherSkipped.length})</span>
                </h4>
                <div className="bulk-skipped-list">
                  {(showAllSkipped ? bulkResult.otherSkipped : bulkResult.otherSkipped.slice(0, 20)).map((s) => (
                    <span key={s.employeeCode} className="bulk-skipped-chip" title={`${s.reason}`}>
                      {s.name} ({s.employeeCode}) — {s.reason}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {bulkResult.failed.length > 0 && (
              <div className="bulk-result-section">
                <h4 className="bulk-result-section-title">
                  Failed <span className="bulk-result-count">({bulkResult.failed.length})</span>
                </h4>
                <div className="bulk-skipped-list">
                  {bulkResult.failed.map((f) => (
                    <span key={f.employeeCode} className="bulk-skipped-chip bulk-skipped-chip--failed" title={f.error}>
                      {f.name} ({f.employeeCode}) — {f.error}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <PayrollTabs isAdminOrHR={isAdminOrHR} activeTab={activeTab} onTabChange={handleTabChange} />

        {isAdminOrHR && activeTab === "payroll" && (
          <div className="payroll-page-actions">
            <button
              type="button"
              className="payroll-bulk-structure-btn"
              onClick={() => setShowStructureModal(true)}
            >
              <Upload size={16} />
              Bulk Assign Salary Structure
            </button>
          </div>
        )}

        {isAdminOrHR && activeTab === "payroll" && (
          <PayrollManager
            employees={employees}
            payrolls={payrolls}
            payrollSummary={payrollSummary}
            listLoading={listLoading}
            searchQuery={searchQuery}
            reviewFilter={payrollReviewFilter}
            pagination={payrollPagination}
            actionLoading={actionLoading}
            listMonth={selectedMonth}
            listYear={selectedYear}
            onListMonthChange={setSelectedMonth}
            onListYearChange={handleYearChange}
            calcMonth={calcMonth}
            calcYear={calcYear}
            onCalcMonthChange={setCalcMonth}
            onCalcYearChange={handleCalcYearChange}
            departments={departments}
            siteLabel={siteLabel}
            calcDeptId={calcDeptId}
            onCalcDeptChange={setCalcDeptId}
            recordDeptId={recordDeptId}
            onRecordDeptChange={setRecordDeptId}
            onSearchChange={setSearchQuery}
            onReviewFilterChange={setPayrollReviewFilter}
            onPageChange={(page) => setPayrollPagination((p) => ({ ...p, page }))}
            onPageSizeChange={(limit) => setPayrollPagination((p) => ({ ...p, limit, page: 1 }))}
            onPreview={handlePreview}
            onCalculateSingle={handleCalculateSingle}
            onBulkCalculate={handleBulkCalculate}
            onApproveSingle={handleApproveSingle}
            onDeleteSingle={handleDeleteSingle}
            onBulkApprove={handleBulkApprove}
            onViewBreakdown={handleViewBreakdown}
            statusMessage={statusMessage}
          />
        )}

        {isAdminOrHR && activeTab === "assistant" && (
          <PayrollAgentChat messages={agentMessages} onMessagesChange={setAgentMessages} />
        )}

        {activeTab === "payslips" && (
          <>
            {/* converted people keep both histories in their own view —
                current-role section first, past-role records below as history. */}
            {!isAdminOrHR && isConsultancyUser ? <ConsultancyPayslipsTab /> : null}
            <PayslipsTab
              isAdminOrHR={isAdminOrHR}
            notLinkedToEmployee={notLinkedToEmployee}
            selectedMonth={selectedMonth}
            selectedYear={selectedYear}
            searchQuery={searchQuery}
            records={payrolls}
            listLoading={listLoading}
            payrollSummary={payrollSummary}
            typeFilter={payslipTypeFilter}
            pagination={payrollPagination}
            actionLoading={actionLoading}
            downloadingId={downloadingId}
            departments={departments}
            siteLabel={siteLabel}
            wageDeptId={wageDeptId}
            onWageDeptChange={setWageDeptId}
            onMonthChange={setSelectedMonth}
            onYearChange={handleYearChange}
            onSearchChange={setSearchQuery}
            onTypeFilterChange={setPayslipTypeFilter}
            onPageChange={(page) => setPayrollPagination((p) => ({ ...p, page }))}
            onPageSizeChange={(limit) => setPayrollPagination((p) => ({ ...p, limit, page: 1 }))}
            onDownloadPdf={handleDownloadPDF}
            onDownloadWageSheet={handleDownloadWageSheet}
            downloadingWageSheet={downloadingWageSheet}
            onEmailPayslip={handleSendPayslipEmail}
            onReopenPayroll={handleReopenPayroll}
            onReleasePayroll={handleReleasePayroll}
            onViewBreakdown={handleViewBreakdown}
          />
            {!isAdminOrHR && !isConsultancyUser ? <ConsultancyPayslipsTab hideIfEmpty /> : null}
          </>
        )}

        <PayrollBulkStructureModal
          open={showStructureModal}
          vendorId={storedUser?.vendorId}
          employees={employees}
          onClose={() => setShowStructureModal(false)}
          onUploaded={() => refetchEmployees()}
        />

        <PayrollBreakdownDrawer
          open={showDetailsPopup}
          record={selectedRecord}
          loading={breakdownLoading}
          onClose={closeDetailsPopup}
          isAdminOrHR={isAdminOrHR}
          actionLoading={actionLoading}
          onConfirmSave={() => {
            if (!selectedRecord) return;
            // Recalculate the record's own period, not the page-level filter.
            const recordMonth =
              MONTH_NAME_TO_NUMBER[selectedRecord.month] || selectedMonth;
            const isDailyRecord =
              (selectedRecord.payrollType || "monthly") === "daily";
            handleCalculateSingle({
              employeeId: selectedRecord.employeeId || selectedRecord.employeeCode,
              month: recordMonth,
              year: selectedRecord.year || selectedYear,
              payrollType: selectedRecord.payrollType || "monthly",
              payrollDate: isDailyRecord ? selectedRecord.payrollDate : undefined,
            });
          }}
          onAddAdjustment={handleAddAdjustment}
          onRemoveAdjustment={handleRemoveAdjustment}
        />

        {sourceChoice && (
          <div className="upload-overlay" onClick={() => closeSourceChoice(null)}>
            <div
              className="upload-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="attendance-source-title"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="attendance-source-title">Choose attendance for payroll</h2>
              <p>
                {sourceChoice.summary.both} employee(s) have both daily attendance and uploaded working days for{" "}
                {sourceChoice.period}
                {sourceChoice.summary.employees?.length
                  ? `: ${sourceChoice.summary.employees.map((e) => e.employeeCode || e.name).join(", ")}${
                      sourceChoice.summary.both > sourceChoice.summary.employees.length ? ", …" : ""
                    }`
                  : ""}
                . Which one should payroll use for them? Employees with only one kind use that one.
              </p>
              <div className="attendance-source-options" role="radiogroup" aria-label="Attendance source">
                {[
                  {
                    value: "daily",
                    label: "Daily attendance",
                    hint: "Check-ins, approved leave, week-offs and holidays",
                  },
                  {
                    value: "monthly",
                    label: "Uploaded working days",
                    hint: "Total working days, incentive days and OT hours entered or uploaded by HR",
                  },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className={`attendance-source-option${sourceChoice.value === opt.value ? " is-selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="attendance-source"
                      value={opt.value}
                      checked={sourceChoice.value === opt.value}
                      onChange={() => setSourceChoice((prev) => ({ ...prev, value: opt.value }))}
                    />
                    <span>
                      <strong>{opt.label}</strong>
                      <small>{opt.hint}</small>
                    </span>
                  </label>
                ))}
              </div>
              <div className="modal-actions" style={{ marginTop: 20 }}>
                <button className="btn-cancel" onClick={() => closeSourceChoice(null)} type="button">
                  Cancel
                </button>
                <button
                  className="btn-primary-commit"
                  onClick={() => closeSourceChoice(sourceChoice.value)}
                  disabled={!sourceChoice.value}
                  type="button"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmModal.open && (
          <div className="upload-overlay" onClick={() => setConfirmModal({ open: false, title: "", message: "", onConfirm: null })}>
            <div className="upload-modal" onClick={(e) => e.stopPropagation()}>
              <h2>{confirmModal.title}</h2>
              <p>{confirmModal.message}</p>
              <div className="modal-actions" style={{ marginTop: 20 }}>
                <button className="btn-cancel" onClick={() => setConfirmModal({ open: false, title: "", message: "", onConfirm: null })} type="button">
                  Cancel
                </button>
                <button className="btn-primary-commit" onClick={confirmModal.onConfirm} type="button">
                  Confirm
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteModal.open && (
          <div className="upload-overlay" onClick={() => setDeleteModal({ open: false, payrollId: null })}>
            <div className="upload-modal" onClick={(e) => e.stopPropagation()}>
              <h2>Delete Payroll</h2>
              <p>Are you sure you want to delete this payroll record? This action cannot be undone.</p>
              <div className="modal-actions">
                <button className="btn-cancel" onClick={() => setDeleteModal({ open: false, payrollId: null })} type="button">
                  Cancel
                </button>
                <button className="btn-primary-commit" onClick={handleDeleteConfirm} style={{ background: "#ef4444" }} type="button">
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </MainLayout>
  );
}
