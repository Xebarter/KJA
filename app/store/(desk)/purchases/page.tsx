import Link from "next/link";
import { DateField } from "@/components/ui/DateField";
import { ActionForm } from "@/components/store/ActionForm";
import { PurchaseLines } from "@/components/store/PurchaseLines";
import { createPurchase } from "@/app/store/(desk)/actions";
import { money, schemaHint, todayKampala } from "@/lib/store";
import { requireStore } from "@/lib/store-access";
import { STORE_BASE } from "@/lib/store-nav";

export const metadata = { title: "Purchases" };

function weekAgoFrom(today: string) {
  const date = new Date(`${today}T12:00:00+03:00`);
  date.setDate(date.getDate() - 7);
  return date.toISOString().slice(0, 10);
}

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

export default async function StorePurchasesPage({
  searchParams,
}: {
  searchParams?: Promise<{ requisition?: string }>;
}) {
  const auth = await requireStore("purchases");
  if ("error" in auth) return null;
  const params = (await searchParams) || {};
  const preselectReq = String(params.requisition || "");

  const today = todayKampala();
  const weekAgo = weekAgoFrom(today);

  const [{ data: suppliers }, { data: requisitions }, { data: purchases, error }, weekPack] = await Promise.all([
    auth.supabase.from("store_suppliers").select("id, name").eq("active", true).order("name"),
    auth.supabase
      .from("store_requisitions")
      .select("id, number, status, created_at")
      .eq("status", "submitted")
      .order("created_at", { ascending: false })
      .limit(40),
    auth.supabase
      .from("store_purchases")
      .select(
        "id, number, received_on, reference, notes, store_suppliers(name), store_purchase_lines(qty, unit_cost), store_requisitions(number)",
      )
      .order("received_on", { ascending: false })
      .limit(40),
    auth.supabase
      .from("store_purchases")
      .select("id, store_purchase_lines(qty, unit_cost)")
      .gte("received_on", weekAgo),
  ]);
  const hint = schemaHint(error?.message);

  const purchaseRows = purchases || [];
  const weekRows = weekPack.data || [];
  const weekTotal = weekRows.reduce((sum, row) => {
    const lines = (row.store_purchase_lines as { qty: number; unit_cost: number }[]) || [];
    return sum + lines.reduce((inner, line) => inner + Number(line.qty) * Number(line.unit_cost), 0);
  }, 0);
  const awaiting = requisitions || [];
  const supplierCount = (suppliers || []).length;

  const shortcuts = [
    {
      href: "#grn-form",
      icon: "fa-plus",
      label: "Post a GRN",
      detail: "Receive stock from a delivery",
      external: false,
    },
    {
      href: `${STORE_BASE}/requisitions?status=submitted`,
      icon: "fa-file-invoice",
      label: "Link a requisition",
      detail: awaiting.length ? `${awaiting.length} submitted waiting` : "None waiting",
      tone: awaiting.length ? "is-warn" : "",
      external: true,
    },
    {
      href: `${STORE_BASE}/stock`,
      icon: "fa-warehouse",
      label: "Stock board",
      detail: "See counts after posting",
      external: true,
    },
  ];

  return (
    <div className="app-page ofc-page store-page store-po-page">
      <header className="store-po-top">
        <div className="store-po-top-copy">
          <p className="store-po-eyebrow">
            <i className="fa-solid fa-dolly" aria-hidden="true" /> Store · Supply
          </p>
          <h1>Purchases</h1>
          <p>Receive goods into stock. Unit costs update the moment you confirm the GRN.</p>
        </div>
        <div className="store-po-top-actions">
          <Link className="admin-hero-btn" href={`${STORE_BASE}/requisitions?status=submitted`}>
            Submitted reqs
            {awaiting.length ? <span className="store-po-count">{awaiting.length}</span> : null}
          </Link>
          <a className="admin-hero-btn is-primary" href="#grn-form">
            New GRN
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

      <div className="store-po-stats" aria-label="Purchase summary">
        <div>
          <strong>{weekRows.length}</strong>
          <span>This week</span>
          <em>GRNs posted</em>
        </div>
        <div>
          <strong>{money(weekTotal)}</strong>
          <span>Week value</span>
          <em>At unit cost</em>
        </div>
        <Link
          href={`${STORE_BASE}/requisitions?status=submitted`}
          className={awaiting.length ? "is-warn" : undefined}
        >
          <strong>{awaiting.length}</strong>
          <span>Awaiting receipt</span>
          <em>Submitted requisitions</em>
        </Link>
        <Link href={`${STORE_BASE}/suppliers`}>
          <strong>{supplierCount}</strong>
          <span>Suppliers</span>
          <em>Active vendors</em>
        </Link>
      </div>

      <section className="store-po-nav" aria-label="Purchase shortcuts">
        {shortcuts.map((item) =>
          item.external ? (
            <Link key={item.href} href={item.href} className={`store-po-nav-card${item.tone ? ` ${item.tone}` : ""}`}>
              <span className="store-po-nav-icon" aria-hidden="true">
                <i className={`fa-solid ${item.icon}`} />
              </span>
              <span className="store-po-nav-copy">
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </Link>
          ) : (
            <a key={item.href} href={item.href} className="store-po-nav-card">
              <span className="store-po-nav-icon" aria-hidden="true">
                <i className={`fa-solid ${item.icon}`} />
              </span>
              <span className="store-po-nav-copy">
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </a>
          ),
        )}
      </section>

      <div className="store-po-workspace">
        <section className="store-po-compose" id="grn-form" aria-labelledby="po-compose-title">
          <div className="store-po-panel-head">
            <div>
              <p className="store-po-kicker">Create</p>
              <h2 id="po-compose-title">Goods received</h2>
              <p>Supplier delivery note or invoice — stock posts when you confirm.</p>
            </div>
            {awaiting.length ? <span className="store-po-pill">{awaiting.length} reqs ready</span> : null}
          </div>

          <ActionForm action={createPurchase} className="store-form store-po-form">
            <div className="store-po-meta">
              <label>
                Supplier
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
                Linked requisition
                <select name="requisition_id" defaultValue={preselectReq}>
                  <option value="">None</option>
                  {awaiting.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.number}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Received on
                <DateField name="received_on" defaultValue={today} required />
              </label>
              <label>
                Supplier reference
                <input name="reference" placeholder="Invoice / DN no." />
              </label>
              <label className="span-2">
                Notes
                <input name="notes" placeholder="Optional delivery notes" />
              </label>
            </div>

            <PurchaseLines />

            <div className="store-po-submit">
              <span className="store-po-submit-note">Adds stock and updates last unit cost</span>
              <button className="store-btn is-navy" type="submit">
                <i className="fa-solid fa-check" aria-hidden="true" /> Post goods receipt
              </button>
            </div>
          </ActionForm>
        </section>

        <section className="store-po-history" aria-labelledby="po-history-title">
          <div className="store-po-panel-head">
            <div>
              <p className="store-po-kicker">History</p>
              <h2 id="po-history-title">Recent GRNs</h2>
              <p>
                {purchaseRows.length
                  ? `${purchaseRows.length} latest receipt${purchaseRows.length === 1 ? "" : "s"}`
                  : "Nothing posted yet"}
              </p>
            </div>
            <Link className="store-po-link" href={`${STORE_BASE}/reports`}>
              Reports
            </Link>
          </div>

          {!purchaseRows.length ? (
            <div className="store-po-empty">
              <div className="store-po-empty-mark" aria-hidden="true">
                <i className="fa-solid fa-dolly" />
              </div>
              <strong>No purchases yet</strong>
              <p>Post the first goods receipt when a delivery arrives.</p>
              <a className="store-btn is-soft" href="#grn-form">
                New GRN
              </a>
            </div>
          ) : (
            <ul className="store-po-list">
              {purchaseRows.map((row) => {
                const supplier = row.store_suppliers as { name?: string } | null;
                const linked = row.store_requisitions as { number?: string } | null;
                const lines = (row.store_purchase_lines as { qty: number; unit_cost: number }[]) || [];
                const total = lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.unit_cost), 0);
                const pieces = lines.reduce((sum, line) => sum + Number(line.qty || 0), 0);
                return (
                  <li key={row.id}>
                    <div className="store-po-strip">
                      <span className="store-po-strip-main">
                        <span className="store-po-strip-title">
                          <strong>{row.number}</strong>
                          <span className="store-badge is-ok">Received</span>
                        </span>
                        <small>
                          {dayLabel(row.received_on)}
                          {supplier?.name ? ` · ${supplier.name}` : ""}
                          {linked?.number ? ` · ${linked.number}` : ""}
                        </small>
                        <em>
                          {row.reference || "No supplier reference"}
                          {row.notes ? ` · ${row.notes}` : ""}
                        </em>
                      </span>
                      <span className="store-po-strip-side">
                        <strong>{money(total)}</strong>
                        <small>
                          {lines.length} line{lines.length === 1 ? "" : "s"} · {pieces} qty
                        </small>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
