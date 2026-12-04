import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Calculator, Clock, X } from "lucide-react";
import {
  createSalaryComponent,
  updateSalaryComponent,
} from "../services/salaryComponentService";
import Button from "./Button";
import "./SalaryComponentManager.css";

/**
 * Overtime (OT) is a special earning component paid per hour:
 *   payout = overtime hours (from attendance) × hourly rate
 *
 * This dedicated modal only configures the hourly rate, via one of:
 *   - Fixed per-hour rate
 *   - % of a base component (converted to an hourly rate)
 *   - Custom formula (the formula result is the hourly rate)
 *
 * OT is always outside CTC, so category/CTC/threshold/cap are not exposed.
 */
const OT_MODES = [
  { value: "FixedMonthly", label: "Fixed per-hour rate" },
  { value: "PercentOfComponent", label: "% of component (per hour)" },
  { value: "CustomFormula", label: "Custom formula (per hour)" },
];

const OT_MODE_VALUES = new Set(OT_MODES.map((m) => m.value));
const OVERTIME_COMPONENT_CODE = "OT";

const normalizeMode = (calculationType) => {
  if (calculationType === "Manual") return "FixedMonthly";
  if (calculationType === "Formula") return "CustomFormula";
  if (OT_MODE_VALUES.has(calculationType)) return calculationType;
  return "FixedMonthly";
};

const makeEmptyForm = () => ({
  name: "Overtime",
  calculationType: "FixedMonthly",
  rate: 0,
  baseComponent: "",
  ratePercent: 0,
  formulaExpression: "",
});

export function OvertimeComponentModal({
  open,
  component = null,
  components = [],
  onClose,
  onSaved,
}) {
  const editingCode = component?.code || null;
  const [form, setForm] = useState(makeEmptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const mode = normalizeMode(component?.calculationType);
    setForm({
      name: component?.name || "Overtime",
      calculationType: mode,
      rate: mode === "PercentOfComponent" ? 0 : Number(component?.rate) || 0,
      baseComponent: component?.baseComponent || "",
      ratePercent:
        mode === "PercentOfComponent"
          ? Number(((Number(component?.rate) || 0) * 100).toFixed(2))
          : 0,
      formulaExpression: component?.formulaExpression || "",
    });
    setError("");
    setSaving(false);
  }, [open, component]);

  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const baseOptions = useMemo(
    () =>
      (components || []).filter(
        (c) =>
          c &&
          c.category === "Earning" &&
          String(c.code || "").toUpperCase() !== OVERTIME_COMPONENT_CODE &&
          c.enabled !== false
      ),
    [components]
  );

  const baseAmount = useMemo(() => {
    const base = baseOptions.find((c) => c.code === form.baseComponent);
    return Number(base?.defaultValue) || 0;
  }, [baseOptions, form.baseComponent]);

  const hourlyPreview = useMemo(() => {
    if (form.calculationType === "PercentOfComponent") {
      const pct = Number(form.ratePercent) || 0;
      return baseAmount * (pct / 100);
    }
    if (form.calculationType === "CustomFormula") return null;
    return Number(form.rate) || 0;
  }, [form.calculationType, form.rate, form.ratePercent, baseAmount]);

  const handleChange = (field, value) => {
    if (error) setError("");
    if (field === "rate" && value !== "" && Number(value) < 0) return;
    if (field === "ratePercent" && value !== "" && Number(value) < 0) return;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const validate = () => {
    if (!form.name.trim()) return "Component name is required.";
    if (form.calculationType === "FixedMonthly") {
      if (!(Number(form.rate) > 0)) return "Enter a per-hour rate greater than 0.";
    }
    if (form.calculationType === "PercentOfComponent") {
      if (!form.baseComponent) return "Select the base component for the percentage.";
      if (!(Number(form.ratePercent) > 0)) return "Enter a percentage greater than 0.";
    }
    if (form.calculationType === "CustomFormula") {
      const expr = (form.formulaExpression || "").trim();
      if (!expr) return "Enter a formula for the hourly rate.";
      let depth = 0;
      for (const ch of expr) {
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        if (depth < 0) return "Unbalanced parentheses in the formula.";
      }
      if (depth !== 0) return "Unbalanced parentheses in the formula.";
    }
    return "";
  };

  const handleSave = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    const rate =
      form.calculationType === "PercentOfComponent"
        ? (Number(form.ratePercent) || 0) / 100
        : Number(form.rate) || 0;

    const payload = {
      name: form.name.trim(),
      code: OVERTIME_COMPONENT_CODE,
      category: "Earning",
      calculationType: form.calculationType,
      rate,
      baseComponent:
        form.calculationType === "PercentOfComponent" ? form.baseComponent : "",
      formulaExpression:
        form.calculationType === "CustomFormula"
          ? (form.formulaExpression || "").trim()
          : "",
      defaultValue: 0,
      threshold: null,
      cap: null,
      isPartOfCTC: false,
      isStatutory: false,
      isProRata: false,
      isOptional: false,
      showOnPayslip: true,
      hideIfZero: true,
      isEmployerContribution: false,
    };

    try {
      setSaving(true);
      if (editingCode) {
        await updateSalaryComponent(editingCode, payload);
      } else {
        await createSalaryComponent(payload);
      }
      if (isMounted.current) {
        setSaving(false);
        onSaved?.(payload);
        onClose?.();
      }
    } catch (e) {
      if (isMounted.current) {
        setSaving(false);
        setError(e.response?.data?.message || "Failed to save the overtime component.");
      }
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      className="salary-cm__overlay"
      style={{ zIndex: 10000 }}
      onClick={() => !saving && onClose?.()}
    >
      <div
        className="salary-cm__modal"
        style={{ maxWidth: 560, zIndex: 10001 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ot-modal-title"
      >
        <div className="salary-cm__modal-head">
          <div>
            <h3 id="ot-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Clock size={18} />
              {editingCode ? "Update Overtime Component" : "Add Overtime Component"}
            </h3>
            <p className="salary-cm__modal-subtitle">
              Overtime is paid per hour and is always outside CTC.
            </p>
          </div>
          <button
            type="button"
            className="salary-cm__modal-close"
            onClick={() => !saving && onClose?.()}
            aria-label="Close"
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <div className="salary-cm__modal-body">
          {error && (
            <div className="salary-cm__msg error" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <AlertCircle size={16} />
              {error}
            </div>
          )}

          <div className="salary-cm__modal-section">
            <div className="salary-cm__field">
              <label htmlFor="ot-name">Component name <span style={{ color: "#ef4444" }}>*</span></label>
              <input
                id="ot-name"
                type="text"
                value={form.name}
                onChange={(e) => handleChange("name", e.target.value)}
                placeholder="Overtime"
                maxLength={100}
                disabled={saving}
              />
            </div>

            <div className="salary-cm__field" style={{ marginTop: 12 }}>
              <label htmlFor="ot-mode">How is the hourly rate set?</label>
              <select
                id="ot-mode"
                value={form.calculationType}
                onChange={(e) => handleChange("calculationType", e.target.value)}
                disabled={saving}
              >
                {OT_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {form.calculationType === "FixedMonthly" && (
              <div className="salary-cm__field" style={{ marginTop: 12 }}>
                <label htmlFor="ot-rate">Per-hour rate (₹/hr) <span style={{ color: "#ef4444" }}>*</span></label>
                <input
                  id="ot-rate"
                  type="number"
                  min="0"
                  step="1"
                  value={form.rate}
                  onChange={(e) => handleChange("rate", e.target.value)}
                  placeholder="e.g. 250"
                  disabled={saving}
                />
                <div className="salary-cm__hint">
                  Overtime pay = overtime hours × ₹{Number(form.rate) || 0}/hr.
                </div>
              </div>
            )}

            {form.calculationType === "PercentOfComponent" && (
              <>
                <div className="salary-cm__field" style={{ marginTop: 12 }}>
                  <label htmlFor="ot-base">Base component <span style={{ color: "#ef4444" }}>*</span></label>
                  <select
                    id="ot-base"
                    value={form.baseComponent}
                    onChange={(e) => handleChange("baseComponent", e.target.value)}
                    disabled={saving}
                  >
                    <option value="" disabled>
                      Select base component…
                    </option>
                    {baseOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                  <div className="salary-cm__hint">
                    {form.baseComponent
                      ? `Global monthly amount for ${form.baseComponent}: ₹${baseAmount}`
                      : "The percentage is applied to this component's monthly amount."}
                  </div>
                </div>
                <div className="salary-cm__field" style={{ marginTop: 12 }}>
                  <label htmlFor="ot-pct">Percentage (12 = 12%) <span style={{ color: "#ef4444" }}>*</span></label>
                  <input
                    id="ot-pct"
                    type="number"
                    min="0"
                    step="1"
                    value={form.ratePercent}
                    onChange={(e) => handleChange("ratePercent", e.target.value)}
                    placeholder="e.g. 10"
                    disabled={saving}
                  />
                  <div className="salary-cm__hint">
                    Per-hour rate = {Number(form.ratePercent) || 0}% of the base monthly amount
                    {hourlyPreview != null ? ` = ₹${hourlyPreview.toFixed(2)}/hr` : ""}.
                  </div>
                </div>
              </>
            )}

            {form.calculationType === "CustomFormula" && (
              <div className="salary-cm__field" style={{ marginTop: 12 }}>
                <label htmlFor="ot-formula">
                  Hourly-rate formula <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <textarea
                  id="ot-formula"
                  value={form.formulaExpression}
                  onChange={(e) => handleChange("formulaExpression", e.target.value)}
                  placeholder="e.g. BASIC * 0.1"
                  rows={2}
                  disabled={saving}
                  style={{ width: "100%" }}
                />
                <div className="salary-cm__hint">
                  Use component codes like BASIC, HRA, GROSS, CTC with + − × ÷ ( ). The result is the
                  per-hour rate, which is multiplied by overtime hours.
                  <span style={{ display: "block", marginTop: 4 }}>
                    <Calculator size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />
                    Example: BASIC * 0.1
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="salary-cm__modal-foot">
          <Button className="secondary-btn" onClick={() => !saving && onClose?.()} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : editingCode ? "Update Component" : "Add Component"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Backwards-compatible wrapper: renders the OT modal with the same props. */
export default function OvertimeComponentManager(props) {
  return <OvertimeComponentModal {...props} />;
}
