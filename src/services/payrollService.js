import API from "./apiClient";

export const previewPayroll = async (params) => {
  return API.get("/payroll/generate", { params });
};

// Counts employees with daily attendance, uploaded working days, or both for a month.
export const getAttendanceSources = async (params) => {
  return API.get("/payroll/attendance-sources", { params });
};

export const calculateSinglePayroll = async (data) => {
  return API.post("/payroll/calculate", data);
};

export const calculateBulkPayroll = async (data) => {
  // Bulk payroll can take minutes for large headcount; default axios timeout is too short.
  return API.post("/payroll/calculate-bulk", data, { timeout: 10 * 60 * 1000 });
};

export const createPayrollEntry = async (data) => {
  return API.post("/payroll/entries", data);
};

export const getAllPayrollRecords = async (params) => {
  return API.get("/payroll/all", { params });
};

export const getMyPayrollRecords = async () => {
  return API.get("/payroll/my-payroll");
};

export const getMyConsultancyPayments = async (params) => {
  return API.get("/consultancy-payments/my", { params });
};

export const downloadConsultancyPayslip = async (id) => {
  return API.get(`/consultancy-payments/payslip/${id}`, {
    responseType: "blob",
  });
};

export const getPayrollByEmployee = async (employeeCode) => {
  return API.get(`/payroll/employee/${employeeCode}`);
};

export const getPayrollById = async (id) => {
  return API.get(`/payroll/${id}`);
};

export const bulkUploadPayrollEntries = async (file, month, year) => {
  const formData = new FormData();
  formData.append("file", file);
  if (month) formData.append("month", month);
  if (year) formData.append("year", year);

  return API.post("/payroll/bulkPayrollUpload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
};

export const createPayrollRun = async (data) => {
  return API.post("/payroll/runs", data);
};

export const listPayrollRuns = async (params) => {
  return API.get("/payroll/runs", { params });
};

export const getPayrollRun = async (id) => {
  return API.get(`/payroll/runs/${id}`);
};

export const calculatePayrollRun = async (id) => {
  return API.post(`/payroll/runs/${id}/calculate`);
};

export const approvePayrollRun = async (id, comment) => {
  return API.post(`/payroll/runs/${id}/approve`, { comment });
};

export const rejectPayrollRun = async (id, comment) => {
  return API.post(`/payroll/runs/${id}/reject`, { comment });
};

export const processPayrollRun = async (id) => {
  return API.post(`/payroll/runs/${id}/process`);
};

export const sendRunPayslips = async (id) => {
  return API.post(`/payroll/runs/${id}/send-payslips`);
};

export const getRunExceptions = async (id) => {
  return API.get(`/payroll/runs/${id}/exceptions`);
};

export const downloadServerPayslip = async (id) => {
  return API.get(`/payroll/${id}/payslip`, { responseType: "blob" });
};

export const sendPayslipEmail = async (id) => {
  return API.post(`/payroll/${id}/send-payslip`);
};

export const reopenPayroll = async (id) => {
  return API.post(`/payroll/${id}/reopen`);
};

export const releasePayroll = async (id) => {
  return API.post(`/payroll/${id}/release`);
};

export const releaseAllPendingPayrolls = async (runId) => {
  return API.post(`/payroll/runs/${runId}/release-pending`);
};

export const getPayrollConfig = async () => {
  return API.get("/payroll/config");
};

export const updatePayrollConfig = async (data) => {
  return API.put("/payroll/config", data);
};

export const getPayments = async (params) => {
  return API.get("/payroll/payments", { params });
};

export const updatePayment = async (id, data) => {
  return API.patch(`/payroll/payments/${id}`, data);
};

export const getPtStates = async () => {
  return API.get("/payroll/pt-states");
};

export const addPayrollAdjustment = async (payrollId, data) => {
  return API.post(`/payroll/${payrollId}/adjustments`, data);
};

export const removePayrollAdjustment = async (payrollId, adjustmentId) => {
  return API.delete(`/payroll/${payrollId}/adjustments/${adjustmentId}`);
};

export const approvePayrollEntry = async (id, comment) => {
  return API.post(`/payroll/${id}/approve`, { comment });
};

export const rejectPayrollEntry = async (id, comment) => {
  return API.post(`/payroll/${id}/reject`, { comment });
};

export const deletePayrollEntry = async (id) => {
  return API.delete(`/payroll/${id}`);
};

export const bulkApprovePayrolls = async (payrollIds, comment) => {
  return API.post("/payroll/bulk-approve", { payrollIds, comment });
};

export const getPayrollSummary = async (params) => {
  return API.get("/payroll/reports/summary", { params });
};

export const exportPayrollSummary = async (params) => {
  return API.get("/payroll/reports/summary/export", {
    params,
    responseType: "blob",
  });
};

export const downloadWageSheet = async (month, year, departmentId = null) => {
  const params = { month, year };
  if (departmentId) params.departmentId = departmentId;
  return API.get("/payroll/reports/wagesheet/export", {
    params,
    responseType: "blob",
  });
};
