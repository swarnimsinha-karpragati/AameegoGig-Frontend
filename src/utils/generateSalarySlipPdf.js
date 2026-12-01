import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import kpLogo from "../assets/kpLogo.png";
import { previewPayroll, downloadServerPayslip } from "../services/payrollService";
import { resolvePayrollLines, buildPairedPdfRows } from "./payrollLines";
import { convertNumberToWords } from "./currencyWords";
import { MONTH_NAME_TO_NUMBER } from "./payrollConstants";
import { saveDownload } from "./saveDownload";

function formatPdfDate(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}-${month}-${d.getFullYear()}`;
}

export async function generateSalarySlipPdf(data) {
  const doc = new jsPDF("p", "mm", "a4");
  doc.addImage(kpLogo, "JPEG", 80, 5, 50, 25);

  doc.setFontSize(22);
  doc.setTextColor(30, 107, 214);
  doc.text("SALARY SLIP", 105, 35, { align: "center" });

  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`For the Month of ${data.month}`, 105, 42, { align: "center" });

  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text("EMPLOYEE DETAILS", 14, 52);

  autoTable(doc, {
    startY: 55,
    theme: "grid",
    styles: { fontSize: 9 },
    body: [
      ["Employee Name", data.name, "Employee ID", data.empId],
      ["Designation", data.designation, "Department", data.department],
      ["Date of Joining", data.joiningDate, "Location", data.location],
      ["PAN", data.pan, "UAN", data.uan],
      ["PF Number", data.pfNumber || data.uan, "ESIC No.", data.esic],
      ["Bank", data.bankName || "-", "Account No.", data.bankAccount],
      ["IFSC", data.ifscCode || "-", "Account Holder", data.accountHolderName || data.name],
    ],
    columnStyles: {
      0: { fillColor: [241, 245, 249], fontStyle: "bold" },
      2: { fillColor: [241, 245, 249], fontStyle: "bold" },
    },
  });

  const attendanceY = doc.lastAutoTable.finalY + 10;
  doc.text("PAY PERIOD & ATTENDANCE", 14, attendanceY);

  autoTable(doc, {
    startY: attendanceY + 3,
    theme: "grid",
    styles: { fontSize: 9 },
    body: [
      ["Total Days", data.totalDays, "Days Worked", data.daysWorked],
      ["Paid Leave", data.paidLeave, "Loss of Pay", data.lop],
      ["Week Offs", data.weekOffs || 0, "Holidays", data.holidays || 0],
    ],
    columnStyles: {
      0: { cellWidth: 55, fillColor: [241, 245, 249], fontStyle: "bold" },
      1: { cellWidth: 45 },
      2: { cellWidth: 45, fillColor: [241, 245, 249], fontStyle: "bold" },
      3: { cellWidth: 35 },
    },
  });

  const earningsY = doc.lastAutoTable.finalY + 10;
  doc.text("EARNINGS & DEDUCTIONS", 14, earningsY);

  autoTable(doc, {
    startY: earningsY + 3,
    theme: "grid",
    head: [["EARNINGS (Rs.)", "Amount", "DEDUCTIONS (Rs.)", "Amount"]],
    headStyles: { fillColor: [30, 107, 214] },
    body: buildPairedPdfRows(data.earnings || [], data.deductions || []),
  });

  const advanceLoanInfo = data.advanceLoanInfo || [];
  if (advanceLoanInfo.length > 0) {
    const infoY = doc.lastAutoTable.finalY + 6;
    doc.setFontSize(10);
    doc.setTextColor(30, 107, 214);
    doc.text("ADVANCE / LOAN DISBURSEMENT (INFORMATIONAL)", 14, infoY + 4);

    const infoRows = advanceLoanInfo.map((info) => [
      info.label || "Advance / Loan Disbursement",
      `Rs. ${Number(info.amount || 0).toLocaleString()}`,
      info.disbursedDate ? formatPdfDate(info.disbursedDate) : "-",
      "",
    ]);
    autoTable(doc, {
      startY: infoY + 7,
      theme: "grid",
      head: [["Description", "Amount", "Disbursed Date", ""]],
      headStyles: { fillColor: [100, 116, 139] },
      styles: { fontSize: 8 },
      body: infoRows,
    });
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text("Not added to earnings or net pay - shown for information only.", 14, doc.lastAutoTable.finalY + 4);
  }

  const netY = doc.lastAutoTable.finalY + 12;
  doc.setFillColor(30, 107, 214);
  doc.rect(14, netY, 182, 10, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text("NET SALARY PAYABLE", 18, netY + 7);
  doc.text(`Rs. ${data.netSalary.toLocaleString()}`, 185, netY + 7, { align: "right" });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(`Amount in Words: ${data.salaryInWords}`, 16, netY + 18);

  if (data.monthlyCtc) {
    doc.setFontSize(10);
    doc.setTextColor(30, 107, 214);
    doc.text(`Monthly CTC: Rs. ${data.monthlyCtc.toLocaleString()}`, 16, netY + 28);
  }

  const signY = netY + 40;
  doc.line(15, signY, 80, signY);
  doc.line(130, signY, 195, signY);
  doc.text("Employee Signature", 15, signY + 6);
  doc.text("Authorised Signatory", 130, signY + 6);
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text(
    "This is a computer-generated salary slip and does not require a physical signature.",
    105,
    signY + 20,
    { align: "center" }
  );

  await saveDownload(
    doc.output("blob"),
    `${data.empId}-SalarySlip-${data.month.replace(" ", "_")}.pdf`
  );
}

export async function downloadPayrollPdf(record, { isAdminOrHR = false } = {}) {
  if (record._id && (record.status === "Processed" || isAdminOrHR)) {
    try {
      const res = await downloadServerPayslip(record._id);
      const blob = new Blob([res.data], { type: "application/pdf" });
      await saveDownload(blob, `${record.employeeCode}-SalarySlip-${record.month}.pdf`);
      return;
    } catch {
      // fallback to client PDF
    }
  }

  const monthNum = MONTH_NAME_TO_NUMBER[record.month] || 1;
  const monthStr = `${record.year}-${String(monthNum).padStart(2, "0")}`;
  const previewRes = await previewPayroll({ employeeId: record.employeeCode, month: monthStr });
  const details = previewRes.data.data;
  
  // Extract salary structure earnings from record if available, 
  // otherwise use empty object (OT rate computation will fall back to record.overtimePay)
  let salaryStructure = {};
  if (record.structureEarnings) {
    salaryStructure = { earnings: record.structureEarnings };
  } else if (record.structure?.earnings) {
    salaryStructure = { earnings: record.structure.earnings };
  }
  
  const { earnings, deductions } = resolvePayrollLines(details, salaryStructure);

  await generateSalarySlipPdf({
    month: `${details.month} ${details.year}`,
    name: details.employeeName,
    empId: details.employeeCode,
    designation: details.designation,
    department: details.department,
    joiningDate: details.joiningDate,
    location: details.location,
    pan: details.pan,
    bankAccount: details.bankAccount,
    bankName: details.bankName,
    ifscCode: details.ifscCode,
    accountHolderName: details.accountHolderName,
    uan: details.uan,
    pfNumber: details.pfNumber,
    esic: details.esicNumber,
    email: details.email,
    totalDays: details.totalDaysInMonth,
    daysWorked: details.presentDays + details.halfDays * 0.5,
    paidLeave: details.paidLeaveDays,
    lop: details.lopDays,
    weekOffs: details.weekOffDays,
    holidays: details.holidays,
    earnings,
    deductions,
    advanceLoanInfo: details.advanceLoanInfo || [],
    grossSalary: details.grossSalary + (details.overtimePay || 0),
    totalDeduction: details.totalDeduction,
    netSalary: details.netSalary,
    salaryInWords: `${convertNumberToWords(details.netSalary)} Only`,
  });
}
