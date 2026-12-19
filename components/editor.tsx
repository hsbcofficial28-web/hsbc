"use client";
import { LoadingLabel } from "@/components/admin-loading";
import { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { transactions, metrics, money } from "@/lib/demo";
import { draft as schema } from "@/lib/schema";
import { calculateBatches } from "@/lib/content";
import { transactionDeletion } from "@/lib/transaction-delete";
import { displayTransactionReference, transactionName } from "@/lib/transaction-name";
import type { z } from "zod";

type Draft = z.infer<typeof schema>;
type Scenario = { id: string; name: string; revision: number; draft: unknown };
type SubmittedPayment = { id: string; beneficiary_name: string; amount_paise: number; method: string; remarks: string; status: string; created_at: string; name?: string };
const original = { name: "Indigo Market", opening: 12500000, transactions };
const options = {
  type: ["Payment", "Refund", "Settlement"],
  method: ["Card", "Net banking", "NEFT", "RTGS"],
  status: ["Successful", "Processed", "Pending", "Failed"],
};

function rememberScenario(id: string) {
  document.cookie = "aster-scenario="+encodeURIComponent(id)+"; Path=/admin; SameSite=Lax";
}

export default function Editor(props: { scenarios: Scenario[]; section: string }) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}><EditorContent {...props} /></QueryClientProvider>;
}

function EditorContent({
  scenarios,
  section,
}: {
  scenarios: Scenario[];
  section: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const submittedPayments = useQuery({
    queryKey: ["demo-payments"], enabled: section === "transactions", refetchInterval: 15000,
    queryFn: async () => {
      const response = await fetch("/api/payments", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load submitted payments.");
      return (await response.json()).data as SubmittedPayment[];
    },
  });
  const [editingPayment, setEditingPayment] = useState<SubmittedPayment | null>(null);
  const [selected, select] = useState(scenarios[0]);
  const [draft, edit] = useState<Draft>(() =>
    schema.parse(selected?.draft ?? original),
  );
  const [editingRows, setEditingRows] = useState<number[]>([]);
  const [query, search] = useState("");
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [message, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [bulkSelected, setBulkSelected] = useState<string[]>([]);
  const [bulkDate, setBulkDate] = useState("");
  const [editingDates, setEditingDates] = useState<string[]>([]);
  const [dateInputs, setDateInputs] = useState<Record<number, string>>({});
  const visibleTransactions = draft.transactions.filter((item, index) => editingRows.includes(index) || [displayTransactionReference(item.reference), ...Object.values(item)].join(" ").toLowerCase().includes(query.toLowerCase()));
  const visiblePayments = (submittedPayments.data ?? []).filter((payment) => Object.values({ ...payment, reference: `PAY-${payment.id}`, displayName: payment.name || `Payment to ${payment.beneficiary_name}` }).join(" ").toLowerCase().includes(query.toLowerCase()) || editingPayment?.id === payment.id);
  const activity = [...visibleTransactions.map((item) => ({ kind: "transaction" as const, item, date: item.date })), ...visiblePayments.map((item) => ({ kind: "payment" as const, item, date: item.created_at }))].sort((a, b) => b.date.localeCompare(a.date));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(activity.length / 10) - 1));
  const pageTransactions = activity.slice(currentPage * 10, currentPage * 10 + 10);
  const cardAmounts = draft.cardAmounts ?? {
    available: metrics("2026-11-13", "2026-12-12", draft.transactions, draft.opening, calculateBatches(draft.transactions, draft.batches)).balance,
    pending: 65000,
    scheduled: 385000,
  };
  function changeRow(index: number, field: keyof Draft["transactions"][number], value: string) {
    if (field === "reference") { setBulkSelected([]); setEditingDates([]); }
    edit({
      ...draft,
      transactions: draft.transactions.map((item, i) =>
        i === index
          ? { ...item, [field]: field === "amount" ? Number(value) : value }
          : item,
      ),
    });
  }
  async function saveTransaction(index: number) {
    const item = draft.transactions[index];
    let updated = draft;
    if ((item.type !== "Payment" || item.status !== "Successful") && (draft.batches.some((batch) => batch.items.includes(item.reference)) || draft.content.refunds.some((refund) => refund.link === item.reference) || draft.content.disputes.some((dispute) => dispute.link === item.reference))) {
      const impact = transactionDeletion(draft, item.reference);
      const consequences = [impact.refundTransactions && `${impact.refundTransactions} linked refund transaction(s)`, impact.refundRecords && `${impact.refundRecords} refund record(s)`, impact.disputes && `${impact.disputes} dispute(s)`, impact.batches && `links in ${impact.batches} settlement batch(es)`].filter(Boolean);
      if (consequences.length) {
        if (!confirm(`Saving this change removes ${consequences.join(", ")}. Empty settlement batches are removed. Continue?`)) return false;
        updated = { ...impact.updated, transactions: draft.transactions.filter((transaction) => transaction.reference === item.reference || impact.updated.transactions.some((remaining) => remaining.reference === transaction.reference)) };
      }
    }
    return submit("publish", updated, undefined, `save-transaction-${index}`);
  }
  async function submit(action: string, updated: Draft = draft, ignoredDateIndex?: number, actionKey = "publish"): Promise<boolean> {
    if (
      action === "reset" &&
      !confirm("Replace this draft with the original retail scenario?")
    )
      return false;
    if (Object.entries(dateInputs).some(([index, value]) => Number(index) !== ignoredDateIndex && (!value || Number.isNaN(new Date(`${value}Z`).getTime())))) {
      notify("Complete each date and time before saving.");
      return false;
    }
    const result = schema.safeParse(action === "reset" ? original : updated);
    if (!result.success) {
      notify(
        result.error.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join("; "),
      );
      return false;
    }
    setBusy(true); setBusyAction(actionKey);
    try {
      const response = await fetch("/api/admin/scenarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          id: selected?.id ?? "",
          revision: selected?.revision ?? 0,
          draft: result.data,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.error);
      rememberScenario(body.id);
      select({
        id: body.id,
        name: result.data.name,
        draft: result.data,
        revision: action === "create" ? 1 : selected.revision + 1,
      });
      edit(result.data);
      notify("Changes saved.");
      router.refresh();
      return true;
    } catch (e) {
      notify(e instanceof Error ? e.message : "Request failed");
      return false;
    } finally {
      setBusy(false); setBusyAction("");
    }
  }
  return (
    <>

      {submittedPayments.isLoading && section === "transactions" && <LoadingLabel>Loading submitted payments...</LoadingLabel>}
      {scenarios.length > 1 && <label>
        Published dataset
        <select
          value={selected?.id ?? ""}
          onChange={(e) => {
            const item = scenarios.find((s) => s.id === e.target.value);
            if (item) {
              rememberScenario(item.id);
              select(item);
              edit(schema.parse(item.draft));
              setEditingRows([]);
              setBulkSelected([]);
              setEditingDates([]);
              setDateInputs({});
            }
          }}
        >
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} Â· revision {s.revision}
            </option>
          ))}
        </select>
      </label>}
      {section === "overview" && <section className="admin-editor-panel">
        <h2>Dashboard card amounts</h2>
        <p>Enter amounts in dollars. New pending payments are added to the pending payment amount.</p>
        <div className="admin-card-fields">
          {([ ["available", "Available balance"], ["pending", "Pending payment"], ["scheduled", "Scheduled payment"] ] as const).map(([key, label]) => <label key={key}>{label} (â‚¹)
            <input type="number" min="0" step="0.01" value={cardAmounts[key] / 100} onChange={(event) => edit({ ...draft, cardAmounts: { ...cardAmounts, [key]: Math.round(Number(event.target.value) * 100) } })} />
          </label>)}
        </div>
      </section>}
      {section === "transactions" && (
        <>
          <section className="admin-transactions">
            <h2>Transaction activity</h2>
            <div className="admin-table-toolbar"><button type="button" className="primary" disabled={busy || !selected} onClick={() => setCreating(true)}>Create transaction</button></div>
            <p role="status">{message}</p>
            <p>Click a scenario transaction date to edit it, or select scenario transactions to change their dates together. Dates for payments that are not successful can be edited on the Submitted payments page.</p>
            <label className="admin-transaction-search">Search<input placeholder="Description, reference or store" value={query} onChange={(e) => { search(e.target.value); setPage(0); }} /></label>
            <div className="admin-bulk-actions">
              <span>{bulkSelected.length} selected</span>
              <label>New date and time (UTC)<input type="datetime-local" value={bulkDate} onChange={(event) => setBulkDate(event.target.value)} /></label>
              <button type="button" disabled={!bulkSelected.length || !bulkDate || busy || !selected} onClick={async () => {
                const date = new Date(`${bulkDate}Z`);
                if (Number.isNaN(date.getTime())) { notify("Enter a valid date and time."); return; }
                const next = { ...draft, transactions: draft.transactions.map((item) => bulkSelected.includes(item.reference) ? { ...item, date: date.toISOString() } : item) };
                if (await submit("publish", next, undefined, "bulk")) {
                  setDateInputs((current) => { const values = { ...current }; draft.transactions.forEach((item, index) => { if (bulkSelected.includes(item.reference)) values[index] = bulkDate; }); return values; });
                  setBulkSelected([]);
                }
              }}>{busyAction === "bulk" ? <LoadingLabel>Updating...</LoadingLabel> : "Update selected dates"}</button>
            </div>
            {submittedPayments.isError && <p role="alert">Could not load submitted payments.</p>}
            <p>{activity.length} {activity.length === 1 ? "transaction" : "transactions"} - Dates and times in UTC</p>
            <div className="scroll admin-transaction-table"><table>
              <thead><tr><th><input type="checkbox" aria-label="Select all filtered transactions" checked={visibleTransactions.length > 0 && visibleTransactions.every((item) => bulkSelected.includes(item.reference))} onChange={(event) => {
                const visible = visibleTransactions.map((item) => item.reference);
                setBulkSelected(event.target.checked ? Array.from(new Set([...bulkSelected, ...visible])) : bulkSelected.filter((reference) => !visible.includes(reference)));
              }} /></th><th>Transaction</th><th>Date &amp; time (UTC)</th><th>Payment method</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
              {pageTransactions.map((row) => {
                if (row.kind === "payment") {
                  const payment = row.item;
                  const edited = editingPayment?.id === payment.id ? editingPayment : null;
                  return <tbody key={payment.id}><tr>
                    <td></td>
                    <td>{edited ? <label>Transaction name<input aria-label="Transaction name" maxLength={120} placeholder={`Payment to ${payment.beneficiary_name}`} value={edited.name ?? ""} onChange={(event) => setEditingPayment({ ...edited, name: event.target.value })} /></label> : <span className="ledger-transaction"><strong>{payment.name || `Payment to ${payment.beneficiary_name}`}</strong><span className="table-reference" title={`PAY-${payment.id}`}>PAY-{payment.id}</span></span>}</td>
                    <td>{edited ? <input aria-label={`Date and time for PAY-${payment.id} (UTC)`} type="datetime-local" value={edited.created_at ? edited.created_at.slice(0, 16) : ""} onChange={(event) => setEditingPayment({ ...edited, created_at: event.target.value ? `${event.target.value}:00Z` : "" })} /> : new Date(payment.created_at).toLocaleString("en-IN", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })}</td>
                    <td>{edited ? <select aria-label="Payment method" value={edited.method} onChange={(event) => setEditingPayment({ ...edited, method: event.target.value })}><option>IMPS</option><option>NEFT</option><option>RTGS</option></select> : payment.method}</td>
                    <td>{edited ? <input aria-label="Amount in dollars" type="number" min="0.01" step="0.01" value={edited.amount_paise / 100} onChange={(event) => setEditingPayment({ ...edited, amount_paise: Math.round(Number(event.target.value) * 100) })} /> : money(payment.amount_paise)}</td>
                    <td>{edited ? <select aria-label="Status" value={edited.status} onChange={(event) => setEditingPayment({ ...edited, status: event.target.value })}>{options.status.map((status) => <option key={status}>{status}</option>)}</select> : <span className={`pill ${payment.status}`}>{payment.status}</span>}</td>
                    <td><button type="button" disabled={busy} onClick={async () => {
                      if (!edited) { setEditingPayment(payment); return; }
                      setBusy(true); setBusyAction(`save-payment-${payment.id}`); notify("");
                      try {
                        if (!edited.created_at || Number.isNaN(new Date(edited.created_at).getTime())) throw new Error("Enter a valid date and time.");
                        const response = await fetch(`/api/admin/payments/${payment.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount_paise: edited.amount_paise, method: edited.method, remarks: edited.remarks, status: edited.status, name: edited.name ?? "", created_at: new Date(edited.created_at).toISOString() }) });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || "Could not update payment.");
                        queryClient.setQueryData<SubmittedPayment[]>(["demo-payments"], (current) => current?.map((item) => item.id === payment.id ? result.data : item));
                        setEditingPayment(null); notify("Payment updated.");
                      } catch (error) { notify(error instanceof Error ? error.message : "Could not update payment."); }
                      finally { setBusy(false); setBusyAction(""); }
                    }}>{busyAction === `save-payment-${payment.id}` ? <LoadingLabel>Saving...</LoadingLabel> : edited ? "Save" : "Edit"}</button>{edited && <> <button type="button" disabled={busy} onClick={() => setEditingPayment(null)}>Cancel</button></>} <button type="button" disabled={busy} onClick={async () => {
                      if (!confirm(`Delete payment PAY-${payment.id}?`)) return;
                      setBusy(true); setBusyAction(`delete-payment-${payment.id}`); notify("");
                      try {
                        const response = await fetch(`/api/admin/payments/${payment.id}`, { method: "DELETE" });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || "Could not delete payment.");
                        queryClient.setQueryData<SubmittedPayment[]>(["demo-payments"], (current) => current?.filter((item) => item.id !== payment.id));
                        if (editingPayment?.id === payment.id) setEditingPayment(null);
                        notify("Payment deleted.");
                      } catch (error) { notify(error instanceof Error ? error.message : "Could not delete payment."); }
                      finally { setBusy(false); setBusyAction(""); }
                    }}>{busyAction === `delete-payment-${payment.id}` ? <LoadingLabel>Deleting...</LoadingLabel> : "Delete"}</button></td>
                  </tr></tbody>;
                }
                const item = row.item;
                const itemIndex = draft.transactions.indexOf(item);
                return <tbody key={itemIndex}><tr>
                  <td><input type="checkbox" aria-label={`Select ${item.reference}`} checked={bulkSelected.includes(item.reference)} onChange={(event) => setBulkSelected(event.target.checked ? [...bulkSelected, item.reference] : bulkSelected.filter((reference) => reference !== item.reference))} /></td>
                  <td>{editingRows.includes(itemIndex) ? <div className="admin-row-fields"><label>Transaction name<input aria-label="Transaction name" maxLength={120} placeholder={transactionName({ ...item, name: undefined })} value={item.name ?? ""} onChange={(event) => changeRow(itemIndex, "name", event.target.value)} /></label></div> : <button type="button" className="ledger-transaction" onClick={() => setEditingRows([...editingRows, itemIndex])}><strong>{transactionName(item)}</strong><span className="table-reference" title={displayTransactionReference(item.reference)}>{displayTransactionReference(item.reference)}</span></button>}</td>
                  <td>{editingDates.includes(item.reference) || editingRows.includes(itemIndex) ? <input aria-label={`Date and time for ${item.reference} (UTC)`} type="datetime-local" value={dateInputs[itemIndex] ?? item.date.slice(0, 16)} onChange={(event) => {
                    setDateInputs((current) => ({ ...current, [itemIndex]: event.target.value }));
                    if (!event.target.value) return;
                    const date = new Date(`${event.target.value}Z`);
                    if (!Number.isNaN(date.getTime())) changeRow(itemIndex, "date", date.toISOString());
                  }} /> : <button type="button" className="admin-date-button" onClick={() => setEditingDates([...editingDates, item.reference])}>{new Date(item.date).toLocaleString("en-IN", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} <span>Edit</span></button>}</td>
                  <td>{editingRows.includes(itemIndex) ? <select aria-label="Payment method" value={item.method} onChange={(event) => changeRow(itemIndex, "method", event.target.value)}>{options.method.map((value) => <option key={value}>{value}</option>)}</select> : item.method}</td>
                  <td>{editingRows.includes(itemIndex) ? <input aria-label="Amount in dollars" type="number" min="0.01" step="0.01" value={item.amount / 100} onChange={(event) => changeRow(itemIndex, "amount", String(Math.round(Number(event.target.value) * 100)))} /> : money(item.amount)}</td>
                  <td>{editingRows.includes(itemIndex) ? <select aria-label="Status" value={item.status} onChange={(event) => changeRow(itemIndex, "status", event.target.value)}>{options.status.map((value) => <option key={value}>{value}</option>)}</select> : <span className={`pill ${item.status}`}>{item.status}</span>}</td>
                  <td><button type="button" disabled={busy} onClick={async () => { if (editingRows.includes(itemIndex) || editingDates.includes(item.reference)) { if (await saveTransaction(itemIndex)) { setEditingRows(editingRows.filter((i) => i !== itemIndex)); setEditingDates(editingDates.filter((reference) => reference !== item.reference)); } } else setEditingRows([...editingRows, itemIndex]); }}>{busyAction === `save-transaction-${itemIndex}` ? <LoadingLabel>Saving...</LoadingLabel> : editingRows.includes(itemIndex) || editingDates.includes(item.reference) ? "Save" : "Edit"}</button> <button type="button" disabled={busy} onClick={async () => {
                    const impact = transactionDeletion(draft, item.reference);
                    const consequences = [impact.refundTransactions && `${impact.refundTransactions} linked refund transaction(s)`, impact.refundRecords && `${impact.refundRecords} refund record(s)`, impact.disputes && `${impact.disputes} dispute(s)`, impact.batches && `links in ${impact.batches} settlement batch(es)`].filter(Boolean);
                    const warning = consequences.length ? `\n\nThis also removes ${consequences.join(", ")}. Empty settlement batches are removed.` : "";
                    if (confirm(`Delete ${item.reference}?${warning}`) && await submit("publish", impact.updated, itemIndex, `delete-transaction-${itemIndex}`)) {
                      setEditingRows([]); setDateInputs({}); setBulkSelected([]); setEditingDates([]);
                    }
                  }}>{busyAction === `delete-transaction-${itemIndex}` ? <LoadingLabel>Deleting...</LoadingLabel> : "Delete"}</button></td>
                </tr></tbody>;
              })}
            </table>{!activity.length && <p>No transactions found.</p>}</div>
            <div className="admin-table-toolbar" aria-label="Transaction pages"><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage + 1} of {Math.max(1, Math.ceil(activity.length / 10))}</span><button type="button" disabled={(currentPage + 1) * 10 >= activity.length} onClick={() => setPage(currentPage + 1)}>Next</button></div>
          </section>
        </>
      )}
      {creating && <div className="admin-modal-backdrop" onKeyDown={(event) => { if (event.key === "Escape" && !busy) setCreating(false); }}><div className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="create-transaction-title"><h2 id="create-transaction-title">Create transaction</h2><p>Enter the transaction details. Dates and times use UTC.</p><form className="admin-create-form" onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const date = new Date(`${form.get("date")}Z`);
        if (Number.isNaN(date.getTime())) { notify("Enter a valid date and time."); return; }
        if (!String(form.get("name")).trim()) { notify("Enter a transaction name."); return; }
        const item = { name: String(form.get("name")).trim(), reference: "DEMO-PAY-" + crypto.randomUUID().toUpperCase(), date: date.toISOString(), store: draft.content.stores[0]?.label ?? "", type: "Payment" as const, method: String(form.get("method")) as "RTGS" | "Net banking" | "NEFT", amount: Math.round(Number(form.get("amount")) * 100), status: String(form.get("status")) as "Successful" | "Processed" | "Pending" | "Failed" };
        if (await submit("publish", { ...draft, transactions: [item, ...draft.transactions] }, undefined, "create")) { setCreating(false); setPage(0); search(""); setEditingRows([]); setDateInputs({}); }
      }}><label>Transaction name<input name="name" maxLength={120} required autoFocus /></label><label>Date and time (UTC)<input name="date" type="datetime-local" required /></label><label>Amount (USD)<input name="amount" type="number" min="0.01" step="0.01" required /></label><label>Payment method<select name="method">{options.method.filter((method) => method !== "Card").map((method) => <option key={method}>{method}</option>)}</select></label><label>Status<select name="status">{options.status.map((status) => <option key={status}>{status}</option>)}</select></label><p role="status">{message}</p><div className="admin-table-toolbar"><button type="button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button><button type="submit" className="primary" disabled={busy}>{busyAction === "create" ? <LoadingLabel>Creating...</LoadingLabel> : "Create transaction"}</button></div></form></div></div>}
      {section !== "transactions" && <><div className="filters"><button className="primary" disabled={busy || !selected} onClick={() => submit("publish")}>{busy ? <LoadingLabel>Saving...</LoadingLabel> : "Save and publish"}</button></div><p role="status">{message}</p></>}
    </>
  );
}
