import Link from "next/link";
import { ActionForm } from "@/components/store/ActionForm";
import { DeleteRequisitionButton } from "@/components/store/DeleteRequisitionButton";
import { DownloadStorePdfButton } from "@/components/store/DownloadStorePdfButton";
import { RequisitionBuilder } from "@/components/store/RequisitionBuilder";
import {
  addRequisitionUnavailableLine,
  createRequisition,
  generateLowStockRequisition,
  updateRequisitionStatus,
} from "@/app/store/(desk)/actions";
import {
  money,
  normalizeRequisitionStatus,
  REQ_STATUS_LABELS,
  schemaHint,
  stockLeftNote,
  type RequisitionStatus,
} from "@/lib/store";
import { requireStore } from "@/lib/store-access";
import { STORE_BASE } from "@/lib/store-nav";

export const metadata = { title: "Requisitions" };

const FILTERS: { id: RequisitionStatus | "all"; label: string }[] = [
  { id: "draft", label: "Drafts" },
  { id: "submitted", label: "Submitted" },
  { id: "all", label: "All" },
];

function dayLabel(iso: string) {
  const stamp = String(iso || "").slice(0, 10);
  if (!stamp) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${stamp}T12:00:00+03:00`));
}

function statusTone(status: RequisitionStatus) {
  return status === "draft" ? "is-mute" : "is-ok";
}

function lineTotal(lines: { qty_requested?: number; unit_price?: number; store_items?: { unit_price?: number } | null }[]) {
  return lines.reduce((sum, line) => {
    const qty = Number(line.qty_requested || 0);
    const price = Number(line.unit_price || line.store_items?.unit_price || 0);
    return sum + qty * price;
  }, 0);
}

export default async function StoreRequisitionsPage({
  searchParams,
}: {
  searchParams?: Promise<{ status?: string; id?: string }>;
}) {
  const auth = await requireStore("requisitions");
  if ("error" in auth) return null;
  const params = (await searchParams) || {};
  const rawFilter = String(params.status || "draft");
  const statusFilter = rawFilter === "submitted" || rawFilter === "all" ? rawFilter : "draft";
  const focusId = String(params.id || "");

  const [{ data: suppliers }, { data: lowItems }, { data: requisitions, error }] = await Promise.all([
    auth.supabase.from("store_suppliers").select("id, name").eq("active", true).order("name"),
    auth.supabase
      .from("store_items")
      .select("id, sku, name, qty_on_hand, reorder_level, unit, unit_price, active")
      .eq("active", true),
    auth.supabase
      .from("store_requisitions")
      .select(
        "id, number, status, source, notes, created_at, store_suppliers(name), store_requisition_lines(id, description, qty_requested, unit_price, notes, item_id, store_items(sku, name, unit_price))",
      )
      .order("created_at", { ascending: false })
      .limit(80),
  ]);
  const hint = schemaHint(error?.message);
  const low = (lowItems || [])
    .filter((row) => Number(row.qty_on_hand) <= Number(row.reorder_level))
    .map((row) => ({
      id: row.id,
      sku: row.sku,
      name: row.name,
      qty_on_hand: Number(row.qty_on_hand),
      reorder_level: Number(row.reorder_level),
      unit: row.unit || "pcs",
      unit_price: Number(row.unit_price || 0),
    }));

  const allRows = (requisitions || []).map((row) => ({
    ...row,
    status: normalizeRequisitionStatus(row.status),
  }));
  const draftCount = allRows.filter((row) => row.status === "draft").length;
  const submittedCount = allRows.filter((row) => row.status === "submitted").length;
  let rows = allRows;
  if (statusFilter !== "all") rows = rows.filter((row) => row.status === statusFilter);

  const focused = focusId
    ? rows.find((row) => row.id === focusId) || allRows.find((row) => row.id === focusId) || null
    : null;
  const focusedStatus = focused ? normalizeRequisitionStatus(focused.status) : null;
  const focusedIsDraft = focusedStatus === "draft";
  const focusedLines =
    ((focused?.store_requisition_lines as {
      id: string;
      description: string;
      qty_requested: number;
      unit_price?: number;
      notes: string;
      item_id: string | null;
      store_items?: { sku?: string; name?: string; unit_price?: number } | null;
    }[]) || []);
  const focusedTotal = focused ? lineTotal(focusedLines) : 0;

  return (
    <div className="app-page ofc-page store-page store-req-page">
      <header className="store-req-top">
        <div className="store-req-top-copy">
          <p className="store-req-eyebrow">
            <i className="fa-solid fa-file-invoice" aria-hidden="true" /> Store · Ordering
          </p>
          <h1>Requisitions</h1>
          <p>Build purchase lists with live stock signals, confirm the estimate, and submit when you are ready to order.</p>
        </div>
        <div className="store-req-top-actions">
          {low.length ? (
            <ActionForm action={generateLowStockRequisition} className="store-inline-form">
              <button className="admin-hero-btn" type="submit">
                Generate from low stock
                <span className="store-req-count">{low.length}</span>
              </button>
            </ActionForm>
          ) : null}
          <a className="admin-hero-btn is-primary" href="#req-create">
            New requisition
          </a>
        </div>
      </header>

      {hint ? (
        <div className="store-notice">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <div>
            <h2>Database not ready</h2>
            <p>{hint}</p>
          </div>
        </div>
      ) : null}

      <div className="store-req-stats" aria-label="Requisition summary">
        <Link href={`${STORE_BASE}/requisitions?status=draft`} className={statusFilter === "draft" ? "is-on" : undefined}>
          <strong>{draftCount}</strong>
          <span>Drafts</span>
        </Link>
        <Link
          href={`${STORE_BASE}/requisitions?status=submitted`}
          className={statusFilter === "submitted" ? "is-on" : undefined}
        >
          <strong>{submittedCount}</strong>
          <span>Submitted</span>
        </Link>
        <div>
          <strong>{low.length}</strong>
          <span>Low stock</span>
        </div>
        <div>
          <strong>{allRows.length}</strong>
          <span>Total</span>
        </div>
      </div>

      <div className={`store-req-workspace${focused ? " is-detail" : ""}`}>
        <section className="store-req-board" aria-labelledby="req-board-title">
          <div className="store-req-board-head">
            <div>
              <h2 id="req-board-title">Inbox</h2>
              <p>
                {statusFilter === "draft"
                  ? "Open drafts you can still edit"
                  : statusFilter === "submitted"
                    ? "Locked lists ready for suppliers"
                    : "Every requisition on file"}
              </p>
            </div>
            <nav className="store-req-tabs" role="tablist" aria-label="Requisition status">
              {FILTERS.map((filter) => (
                <Link
                  key={filter.id}
                  href={`${STORE_BASE}/requisitions?status=${filter.id}`}
                  role="tab"
                  aria-selected={statusFilter === filter.id}
                  className={statusFilter === filter.id ? "is-on" : ""}
                >
                  {filter.label}
                  <em>
                    {filter.id === "draft"
                      ? draftCount
                      : filter.id === "submitted"
                        ? submittedCount
                        : allRows.length}
                  </em>
                </Link>
              ))}
            </nav>
          </div>

          {!rows.length ? (
            <div className="store-req-empty">
              <div className="store-req-empty-mark" aria-hidden="true">
                <i className="fa-solid fa-file-invoice" />
              </div>
              <strong>
                {statusFilter === "submitted"
                  ? "No submitted requisitions"
                  : statusFilter === "all"
                    ? "No requisitions yet"
                    : "No drafts yet"}
              </strong>
              <p>
                {statusFilter === "submitted"
                  ? "Submit a draft when the list is complete."
                  : "Create a request on the right, or generate one from low stock."}
              </p>
              <a className="store-btn is-soft" href="#req-create">
                Start a requisition
              </a>
            </div>
          ) : (
            <ul className="store-req-list">
              {rows.map((row) => {
                const supplier = row.store_suppliers as { name?: string } | null;
                const lines =
                  (row.store_requisition_lines as {
                    description?: string;
                    qty_requested?: number;
                    unit_price?: number;
                    store_items?: { unit_price?: number } | null;
                  }[]) || [];
                const status = normalizeRequisitionStatus(row.status);
                const preview = lines
                  .slice(0, 2)
                  .map((line) => line.description)
                  .filter(Boolean)
                  .join(" · ");
                const isActive = focused?.id === row.id;
                const total = lineTotal(lines);
                return (
                  <li key={row.id} className="store-req-row">
                    <Link
                      href={`${STORE_BASE}/requisitions?id=${row.id}&status=${statusFilter}`}
                      className={`store-req-strip${isActive ? " is-active" : ""}${status === "submitted" ? " is-submitted" : ""}`}
                    >
                      <span className="store-req-strip-main">
                        <span className="store-req-strip-title">
                          <strong>{row.number}</strong>
                          <span className={`store-badge ${statusTone(status)}`}>{REQ_STATUS_LABELS[status]}</span>
                        </span>
                        <small>
                          {row.source === "low_stock" ? "Low stock" : "Manual"}
                          {supplier?.name ? ` · ${supplier.name}` : ""}
                          {" · "}
                          {dayLabel(row.created_at)}
                        </small>
                        <em>{preview || "No lines yet"}{lines.length > 2 ? ` · +${lines.length - 2} more` : ""}</em>
                      </span>
                      <span className="store-req-strip-side">
                        <strong>{money(total)}</strong>
                        <small>
                          {lines.length} line{lines.length === 1 ? "" : "s"}
                        </small>
                      </span>
                    </Link>
                    <DeleteRequisitionButton id={row.id} number={row.number} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="store-req-stage" aria-live="polite">
          {focused ? (
            <section className={`store-req-focus${focusedIsDraft ? "" : " is-submitted"}`}>
              <div className="store-req-focus-head">
                <div>
                  <p className="store-req-eyebrow">Open requisition</p>
                  <h2>{focused.number}</h2>
                  <p>
                    {(focused.store_suppliers as { name?: string } | null)?.name ||
                      (focused.source === "low_stock" ? "From low stock" : "Manual request")}
                    <span aria-hidden="true"> · </span>
                    {dayLabel(focused.created_at)}
                  </p>
                </div>
                <div className="store-req-focus-tools-top">
                  <span className={`store-badge ${statusTone(focusedStatus!)}`}>
                    {REQ_STATUS_LABELS[focusedStatus!]}
                  </span>
                  <Link className="store-btn is-ghost is-compact" href={`${STORE_BASE}/requisitions?status=${statusFilter}`}>
                    Close
                  </Link>
                </div>
              </div>

              <div className="store-req-focus-summary">
                <div>
                  <em>Lines</em>
                  <strong>{focusedLines.length}</strong>
                </div>
                <div>
                  <em>Estimate</em>
                  <strong>{money(focusedTotal)}</strong>
                </div>
                <div>
                  <em>Source</em>
                  <strong>{focused.source === "low_stock" ? "Low stock" : "Manual"}</strong>
                </div>
              </div>

              {focusedIsDraft ? (
                <div className="store-req-cta">
                  <div>
                    <strong>Ready to submit?</strong>
                    <p>Submitting locks this list for ordering. You can reopen it as a draft later.</p>
                  </div>
                  <div className="store-req-cta-actions">
                    <DownloadStorePdfButton
                      href={`${STORE_BASE}/requisitions/${focused.id}/pdf`}
                      filename={`KJA-Store-Requisition-${focused.number}.pdf`}
                      label="PDF"
                      statusLabel="Building requisition"
                    />
                    <ActionForm action={updateRequisitionStatus} className="store-inline-form">
                      <input type="hidden" name="id" value={focused.id} />
                      <input type="hidden" name="status" value="submitted" />
                      <button className="store-btn is-navy" type="submit">
                        Submit
                      </button>
                    </ActionForm>
                  </div>
                </div>
              ) : (
                <div className="store-req-cta is-done">
                  <div>
                    <strong>Submitted</strong>
                    <p>Download the PDF for suppliers, or reopen as a draft to edit.</p>
                  </div>
                  <div className="store-req-cta-actions">
                    <DownloadStorePdfButton
                      href={`${STORE_BASE}/requisitions/${focused.id}/pdf`}
                      filename={`KJA-Store-Requisition-${focused.number}.pdf`}
                      label="PDF"
                      statusLabel="Building requisition"
                    />
                    <ActionForm action={updateRequisitionStatus} className="store-inline-form">
                      <input type="hidden" name="id" value={focused.id} />
                      <input type="hidden" name="status" value="draft" />
                      <button className="store-btn is-soft" type="submit">
                        Return to draft
                      </button>
                    </ActionForm>
                  </div>
                </div>
              )}

              {focused.notes ? <p className="store-req-focus-notes">{focused.notes}</p> : null}

              <div className="store-req-focus-lines-head">
                <h3>Line items</h3>
                <DeleteRequisitionButton id={focused.id} number={focused.number} compact={false} />
              </div>

              <ul className="store-req-focus-lines">
                {focusedLines.map((line, index) => {
                  const unitPrice = Number(line.unit_price || line.store_items?.unit_price || 0);
                  const qtyValue = Number(line.qty_requested || 0);
                  return (
                    <li key={line.id}>
                      <span className="store-req-line-index" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div>
                        <strong>
                          {line.description ||
                            `${line.store_items?.sku || ""} · ${line.store_items?.name || "Item"}`.trim()}
                        </strong>
                        <small>
                          {money(unitPrice)} each
                          {line.notes ? ` · ${line.notes}` : ""}
                        </small>
                      </div>
                      <div className="store-req-focus-line-metrics">
                        <span>
                          <em>Qty</em>
                          <strong>{qtyValue}</strong>
                        </span>
                        <span>
                          <em>Line</em>
                          <strong>{money(qtyValue * unitPrice)}</strong>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {focusedIsDraft ? (
                <div className="store-req-focus-tools">
                  <ActionForm action={addRequisitionUnavailableLine} className="store-form store-req-add-line">
                    <input type="hidden" name="requisition_id" value={focused.id} />
                    <div className="store-req-add-line-grid">
                      <label>
                        Add another item
                        <input name="description" required placeholder="Anything missing — even off-catalogue" />
                      </label>
                      <label>
                        Qty
                        <input name="qty_requested" type="number" min="0.001" step="any" required defaultValue="1" />
                      </label>
                      <label>
                        Unit price
                        <input name="unit_price" type="number" min="0" step="any" defaultValue="0" />
                      </label>
                      <label>
                        Notes
                        <input name="notes" defaultValue={stockLeftNote(0)} />
                      </label>
                      <button className="store-btn is-soft" type="submit">
                        Add
                      </button>
                    </div>
                  </ActionForm>
                </div>
              ) : null}
            </section>
          ) : (
            <section className="store-req-compose" id="req-create">
              <div className="store-req-compose-head">
                <div>
                  <p className="store-req-eyebrow">Create</p>
                  <h2>New requisition</h2>
                  <p>Add catalogue or custom lines, then save a draft or submit immediately.</p>
                </div>
                {low.length ? <span className="store-req-pill">{low.length} low-stock tips</span> : null}
              </div>

              <ActionForm action={createRequisition} className="store-form store-req-form">
                <div className="store-req-meta">
                  <label>
                    Preferred supplier
                    <select name="supplier_id" defaultValue="">
                      <option value="">Optional</option>
                      {(suppliers || []).map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Notes
                    <input name="notes" placeholder="Delivery timing, classroom, or other context" />
                  </label>
                </div>

                <RequisitionBuilder suggestions={low} />

                <div className="store-req-submit">
                  <button className="store-btn is-soft" type="submit" name="intent" value="draft">
                    Save draft
                  </button>
                  <button className="store-btn is-navy" type="submit" name="intent" value="submit">
                    Submit now
                  </button>
                </div>
              </ActionForm>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
