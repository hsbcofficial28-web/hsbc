"use client";
import { LoadingLabel } from "@/components/admin-loading";
import { useEffect, useRef, useState } from "react";

type Payment = { id: string; beneficiary_name: string; amount_paise: number; method: string; remarks: string; status: string; created_at: string };

export default function AdminPayments({ includeSuccessful = false }: { includeSuccessful?: boolean }) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [editing, setEditing] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<string[]>([]);
  const [bulkDate, setBulkDate] = useState("");
  const requestVersion = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      const version = requestVersion.current;
      fetch("/api/payments", { signal: controller.signal, cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error("Could not load submitted payments.");
        const result = await response.json();
        if (version !== requestVersion.current) return;
        const submitted: Payment[] = result.data.filter((payment: Payment) => includeSuccessful || payment.status !== "Successful");
        setPayments((current) => submitted.map((payment) => current.find((item) => item.id === payment.id) ?? payment));
        setChecked((current) => current.filter((id) => submitted.some((payment) => payment.id === id)));
      }).catch((error) => { if (!controller.signal.aborted) setMessage(error.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [includeSuccessful]);
  function change(id: string, patch: Partial<Payment>) {
    setPayments((current) => current.map((payment) => payment.id === id ? { ...payment, ...patch } : payment));
  }
  async function updateDates(ids: string[], value: string, bulk = false) {
    requestVersion.current++;
    const date = new Date(`${value}Z`);
    if (Number.isNaN(date.getTime())) { setMessage("Enter a valid date and time."); return; }
    setBusy(true); setBusyAction(bulk ? "bulk" : `date-${ids[0]}`); setMessage("");
    try {
      const response = await fetch("/api/admin/payments/bulk", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, date: date.toISOString() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      requestVersion.current++;
      setPayments((current) => current.map((payment) => {
        const updated = result.data.find((item: Payment) => item.id === payment.id);
        return updated ? { ...payment, created_at: updated.created_at } : payment;
      }));
      setChecked([]); setMessage(`${result.data.length} payment dates updated.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update dates."); }
    finally { setBusy(false); setBusyAction(""); }
  }
  async function save(payment: Payment) {
    requestVersion.current++;
    setBusy(true); setBusyAction(`save-${payment.id}`); setMessage("");
    try {
      const response = await fetch(`/api/admin/payments/${payment.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount_paise: payment.amount_paise, method: payment.method, remarks: payment.remarks, status: payment.status }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      requestVersion.current++;
      setPayments((current) => !includeSuccessful && result.data.status === "Successful" ? current.filter((item) => item.id !== payment.id) : current.map((item) => item.id === payment.id ? result.data : item));
      setChecked((current) => current.filter((id) => id !== payment.id));
      setEditing((current) => current.filter((id) => id !== payment.id));
      setMessage("Payment updated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update payment."); }
    finally { setBusy(false); setBusyAction(""); }
  }
  return <section className="admin-editor-panel admin-transactions">
    <h2>{includeSuccessful ? "Submitted payment activity" : "Submitted payments"}</h2><p>{includeSuccessful ? "View and edit submitted payments of all statuses." : "View and edit payments that are not yet successful."}</p>
    {loading && <LoadingLabel>Loading payments...</LoadingLabel>}
    {busy && <p role="status">Updating payments, please wait...</p>}
    {payments.length > 0 && <>
      <div className="admin-bulk-actions"><span>{checked.length} selected</span><label>New date and time (UTC)<input type="datetime-local" value={bulkDate} onChange={(event) => setBulkDate(event.target.value)} /></label><button type="button" disabled={!checked.length || !bulkDate || busy} onClick={() => updateDates(checked, bulkDate, true)}>{busyAction === "bulk" ? <LoadingLabel>Updating...</LoadingLabel> : "Update selected dates"}</button></div>
      <div className="scroll admin-transaction-table"><table><thead><tr>
        <th><input type="checkbox" aria-label="Select all payments" checked={payments.length > 0 && checked.length === payments.length} onChange={(event) => setChecked(event.target.checked ? payments.map((p) => p.id) : [])} /></th><th>Beneficiary</th><th>Date and time (UTC)</th><th>Method</th><th>Amount</th><th>Status</th><th>Remarks</th><th>Actions</th>
      </tr></thead>{payments.map((payment) => <tbody key={payment.id}><tr>
        <td><input type="checkbox" aria-label={`Select payment for ${payment.beneficiary_name}`} checked={checked.includes(payment.id)} onChange={(event) => setChecked(event.target.checked ? [...checked, payment.id] : checked.filter((id) => id !== payment.id))} /></td>
        <td>{payment.beneficiary_name}</td>
        <td><input aria-label={`Date and time for payment to ${payment.beneficiary_name} (UTC)`} type="datetime-local" defaultValue={new Date(payment.created_at).toISOString().slice(0, 16)} key={payment.created_at} disabled={busy} onChange={(event) => { if (event.target.value) void updateDates([payment.id], event.target.value); }} /></td>
        <td>{payment.method}</td><td>{(payment.amount_paise / 100).toFixed(2)}</td><td><span className={`pill ${payment.status}`}>{payment.status}</span></td><td>{payment.remarks}</td>
        <td><button type="button" onClick={() => setEditing(editing.includes(payment.id) ? editing.filter((id) => id !== payment.id) : [...editing, payment.id])}>{editing.includes(payment.id) ? "Close" : "Edit"}</button></td>
      </tr>{editing.includes(payment.id) && <tr className="admin-inline-editor"><td colSpan={8}><div className="admin-inline-fields">
        <label>Amount (USD)<input type="number" min="0.01" step="0.01" value={payment.amount_paise / 100} onChange={(event) => change(payment.id, { amount_paise: Math.round(Number(event.target.value) * 100) })} /></label>
        <label>Method<select value={payment.method} onChange={(event) => change(payment.id, { method: event.target.value })}><option>IMPS</option><option>NEFT</option><option>RTGS</option></select></label>
        <label>Status<select value={payment.status} onChange={(event) => change(payment.id, { status: event.target.value })}><option>Pending</option><option>Processed</option><option>Successful</option><option>Failed</option></select></label>
        <label>Remarks<input maxLength={200} value={payment.remarks} onChange={(event) => change(payment.id, { remarks: event.target.value })} /></label>
        <button type="button" className="primary" disabled={busy} onClick={() => save(payment)}>{busyAction === `save-${payment.id}` ? <LoadingLabel>Saving...</LoadingLabel> : "Save payment"}</button>
      </div></td></tr>}</tbody>)}</table></div>
    </>}
    {!loading && !payments.length && !message && <p>No payments to display.</p>}
    <p role="status">{message}</p>
  </section>;
}
