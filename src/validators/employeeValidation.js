import * as Yup from "yup";
import { PATTERNS, isValidEmailFormat } from "../utils/inputValidation";
import {
  EMPLOYEE_CODE_PATTERN,
  EMPLOYEE_CODE_MAX_LENGTH,
  EMPLOYEE_CODE_HINT,
} from "../utils/employeeCodeFormat";

export const MIN_EMPLOYEE_AGE = 18;

export const getMaxDateOfBirth = () => {
  const maxDob = new Date();
  maxDob.setHours(0, 0, 0, 0);
  maxDob.setFullYear(maxDob.getFullYear() - MIN_EMPLOYEE_AGE);
  return maxDob;
};

export const getMaxDateOfBirthInputValue = () =>
  getMaxDateOfBirth().toISOString().slice(0, 10);

export const employeeValidationSchema = Yup.object().shape({
  // Optional manual code (blank auto-generates server-side). Strict format:
  // 1–10 letters, one optional hyphen, 1–8 digits, max 20 chars, at least
  // one non-zero digit. Uniqueness is checked by the server.
  employeeCode: Yup.string()
    .trim()
    .uppercase()
    .max(
      EMPLOYEE_CODE_MAX_LENGTH,
      `Employee Code must be at most ${EMPLOYEE_CODE_MAX_LENGTH} characters`
    )
    .matches(EMPLOYEE_CODE_PATTERN, {
      message: EMPLOYEE_CODE_HINT,
      excludeEmptyString: true,
    })
    .test(
      "non-zero-digit",
      "Employee Code must contain at least one non-zero digit",
      (value) => {
        if (!value) return true;
        const digits = String(value).replace(/\D/g, "");
        return digits.length > 0 && !/^0+$/.test(digits);
      }
    )
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .default(null),
  name: Yup.string()
    .trim()
    .required("Name is required")
    .matches(PATTERNS.PERSON_NAME, "Name must start with a letter and contain no numbers"),

  email: Yup.string()
    .trim()
    .lowercase()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    // NOTE: Yup .email() bahut loose hai — "2@h", "a@b", "test@test" ko bhi
    // pass kar deta hai. Isliye strict regex + format check (employee /
    // consultant add-edit dono ke liye).
    .matches(PATTERNS.EMAIL, "Invalid email format")
    .test("strict-email", "Invalid email format", (value) => {
      if (value == null || value === "") return true;
      return isValidEmailFormat(value);
    }),

  phone: Yup.string()
    .trim()
    .matches(PATTERNS.PHONE_IN, "Phone number must be exactly 10 digits")
    .nullable()
    .transform((value) => (value === "" ? null : value)),

  designation: Yup.string()
    .trim()
    .required("Designation is required"),

  departmentId: Yup.string()
    .trim()
    .required("Department is required."),

  location: Yup.string().trim().default(""),

  // Optional per-employee shift timing override (HH:MM 24-hour). Both must be
  // set together; blank means the department shift timing is used.
  shiftStartTime: Yup.string()
    .trim()
    .matches(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, {
      message: "Shift start time must be in HH:MM 24-hour format",
      excludeEmptyString: true,
    })
    .test(
      "shift-time-pair",
      "Shift end time is required when shift start time is set",
      function (value) {
        const start = String(value || "").trim();
        const end = String(this.parent.shiftEndTime || "").trim();
        return (!start && !end) || (Boolean(start) === Boolean(end));
      }
    )
    .test(
      "shift-time-order",
      "Shift end time must be greater than shift start time",
      function (value) {
        const start = String(value || "").trim().slice(0, 5);
        const end = String(this.parent.shiftEndTime || "").trim().slice(0, 5);
        if (!start || !end) return true;
        return end > start;
      }
    )
    .default(""),

  shiftEndTime: Yup.string()
    .trim()
    .matches(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, {
      message: "Shift end time must be in HH:MM 24-hour format",
      excludeEmptyString: true,
    })
    .test(
      "shift-time-pair",
      "Shift start time is required when shift end time is set",
      function (value) {
        const start = String(this.parent.shiftStartTime || "").trim();
        const end = String(value || "").trim();
        return (!start && !end) || (Boolean(start) === Boolean(end));
      }
    )
    .test(
      "shift-time-order",
      "Shift end time must be greater than shift start time",
      function (value) {
        const start = String(this.parent.shiftStartTime || "").trim().slice(0, 5);
        const end = String(value || "").trim().slice(0, 5);
        if (!start || !end) return true;
        return end > start;
      }
    )
    .default(""),

  dob: Yup.date()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .max(new Date(), "Date of birth cannot be in the future")
    .test(
      "min-age",
      `Employee must be at least ${MIN_EMPLOYEE_AGE} years old`,
      (value) => {
        if (!value) return true;
        const dob = new Date(value);
        dob.setHours(0, 0, 0, 0);
        return dob <= getMaxDateOfBirth();
      }
    )
    .default(null),

  bloodGroup: Yup.string().trim().default(""),

  emergencyContact: Yup.string().trim().default(""),

  // ---- Family & Personal ----
  gender: Yup.string()
    .trim()
    .oneOf(["", "Male", "Female", "Other"], "Invalid gender")
    .default(""),

  fatherHusbandName: Yup.string()
    .trim()
    .matches(PATTERNS.PERSON_NAME, {
      message: "Name must start with a letter and contain no numbers",
      excludeEmptyString: true,
    })
    .default(""),

  relationWithMember: Yup.string()
    .trim()
    .oneOf(["", "Father", "Husband", "Spouse"], "Invalid relationship")
    .default(""),

  nationality: Yup.string().trim().default(""),

  maritalStatus: Yup.string()
    .trim()
    .oneOf(["", "Single", "Married"], "Invalid marital status")
    .default(""),

  // ---- Address ----
  permanentAddress: Yup.string().trim().default(""),

  // ---- Identity & Compliance ----
  aadhaarNumber: Yup.string()
    .trim()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.AADHAAR, "Aadhaar number must be exactly 12 digits")
    .default(null),

  nameAsPerAadhaar: Yup.string()
    .trim()
    .matches(PATTERNS.PERSON_NAME, {
      message: "Name must start with a letter and contain no numbers",
      excludeEmptyString: true,
    })
    .default(""),

  panNumber: Yup.string()
    .trim()
    .uppercase()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.PAN, "Invalid PAN card format")
    .default(null),

  nameAsPerPan: Yup.string()
    .trim()
    .matches(PATTERNS.PERSON_NAME, {
      message: "Name must start with a letter and contain no numbers",
      excludeEmptyString: true,
    })
    .default(""),

  pfNumber: Yup.string().trim().default(""),

  managerId: Yup.string()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),

  peopleManagerId: Yup.string()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),

  bankName: Yup.string().trim().default(""),
  accountHolderName: Yup.string().trim().default(""),

  accountNumber: Yup.string()
    .trim()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.BANK_ACCOUNT, "Invalid account number length")
    .default(null),

  ifscCode: Yup.string()
    .trim()
    .uppercase()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.IFSC, "Invalid IFSC code format")
    .default(null),

  highestQualification: Yup.string().trim().default(""),

  uan: Yup.string()
    .trim()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.UAN, "UAN must be exactly 12 digits")
    .default(null),

  esicNumber: Yup.string()
    .trim()
    .nullable()
    .transform((value) => (value === "" ? null : value))
    .matches(PATTERNS.ESIC, "ESIC number must be exactly 10 digits")
    .default(null),

  // ---- Employment ----
  client: Yup.string().trim().default(""),

  monthlyConsultancyPay: Yup.number()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .nullable()
    .min(0, "Consultancy Pay cannot be negative.")
    .test(
      "consultancy-pay-required",
      "Monthly Consultancy Pay must be greater than ₹0.",
      function (value) {
        const { isConsultancy } = this.parent || {};
        if (!isConsultancy) return true;
        return Number.isFinite(Number(value)) && Number(value) > 0;
      }
    )
    .default(null),

  tdsPercent: Yup.number()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .nullable()
    .min(0, "TDS must be between 0% and 100%.")
    .max(100, "TDS must be between 0% and 100%.")
    .default(null),

  dateOfJoining: Yup.date()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .required("Date of joining is required")
    .default(null),

  relievingDate: Yup.date()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),

  payType: Yup.string()
    .oneOf(["MONTHLY", "DAILY", "CALENDAR_DAILY"], "Invalid pay type")
    .default("MONTHLY"),

  // ---- Probation / Employment status ----
  // Ye keys form + payload me hain. validateAt(name) inke bina
  // "The schema does not contain the path" throw karta hai,
  // isliye yahan explicitly define karna zaroori hai.
  employmentStatus: Yup.string()
    .oneOf(["probation", "full-time", ""], "Invalid employment status")
    .default("probation"),

  probationStartDate: Yup.date()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),

  probationEndDate: Yup.date()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),

  confirmationDate: Yup.date()
    .nullable()
    .transform((value, originalValue) => (originalValue === "" ? null : value))
    .default(null),
});
