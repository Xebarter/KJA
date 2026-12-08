import Link from "next/link";
import { isLowStock, money, schemaHint, todayKampala } from "@/lib/store";
import { requireStore } from "@/lib/store-access";
import { STORE_BASE } from "@/lib/store-nav";

export const metadata = { title: "Overview" };

function weekAgoFrom(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  date.setUTCDate(date.getUTCDate() - 6);
  return date.toISOString().slice(0, 10);
}

function whenLabel(iso: string) {
  const stamp = String(iso || "");
  if (!stamp) return "-";
  return stamp.slice(0, 16).replace("T", " ");
}

function dayLabel(iso: string) {
  const stamp = String(iso || "").slice(0, 10);
  if (!stamp) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    day: "numeric",
    month: "short",
  }).format(new Date(`${stamp}T12:00:00+03:00`));
}

export default async function StoreOverviewPage() {
  const auth = await requireStore();
  if ("error" in auth) return null;
  const today = todayKampala();
  const weekAgo = weekAgoFrom(today);

  const [
    itemsPack,
    issuesToday,
    issuesWeek,
    draftReqs,
    purchasesWeek,
    suppliersCount,
    recentIssues,
    recentPurchases,
    lowItems,
  ] = await Promise.all([
    auth.supabase.from("store_items").select("id, qty_on_hand, reorder_level, unit_cost, unit_price, active").eq("active", true),
    auth.supabase
      .from("store_issues")
      .select("id", { count: "exact", head: true })
      .is("voided_at", null)
      .gte("issued_at", `${today}T00:00:00+03:00`),
    auth.supabase
      .from("store_issues")
      .select("id", { count: "exact", head: true })
      .is("voided_at", null)
      .gte("issued_at", `${weekAgo}T00:00:00+03:00`),
    auth.supabase
      .from("store_requisitions")
      .select("id", { count: "exact", head: true })
      .eq("status", "draft"),
    auth.supabase
      .from("store_purchases")
      .select("id", { count: "exact", head: true })
      .gte("received_on", weekAgo),
    auth.supabase.from("store_suppliers").select("id", { count: "exact", head: true }).eq("active", true),
    auth.supabase
      .from("store_issues")
      .select(
        "id, number, issued_at, recipient_kind, students(full_name), teaching_staff(full_name), store_issue_lines(qty)",
      )
      .is("voided_at", null)
      .order("issued_at", { ascending: false })
      .limit(6),
    auth.supabase
      .from("store_purchases")
      .select("id, number, received_on, reference, store_suppliers(name), store_purchase_lines(qty, unit_cost)")
      .order("received_on", { ascending: false })
      .limit(6),
    auth.supabase
      .from("store_items")
      .select("id, sku, name, qty_on_hand, reorder_level, unit, active")
      .eq("active", true)
      .order("qty_on_hand")
      .limit(200),
  ]);

  const hint = schemaHint(itemsPack.error?.message || issuesToday.error?.message);
  const items = itemsPack.data || [];
  const lowList = (lowItems.data || []).filter((row) => isLowStock(row)).slice(0, 5);
  const lowCount = (lowItems.data || []).filter((row) => isLowStock(row)).length;
  const stockValue = items.reduce((sum, row) => sum + Number(row.qty_on_hand || 0) * Number(row.unit_cost || 0), 0);
  const catalogueCount = items.length;
  const draftCount = draftReqs.count ?? 0;
  const needsCount = lowCount + draftCount;
  const issuesTodayCount = issuesToday.count ?? 0;
  const issuesWeekCount = issuesWeek.count ?? 0;
  const purchasesWeekCount = purchasesWeek.count ?? 0;
  const suppliersActive = suppliersCount.count ?? 0;

  const portals = [
    {
      href: `${STORE_BASE}/issues`,
      icon: "fa-hand-holding",
      label: "Issue desk",
      detail: `${issuesTodayCount.toLocaleString("en-GB")} issued today`,
    },
    {
      href: `${STORE_BASE}/stock`,
      icon: "fa-warehouse",
      label: "Stock board",
      detail: lowCount ? `${lowCount} below reorder` : "All levels healthy",
      tone: lowCount ? "is-warn" : "",
    },
    {
      href: `${STORE_BASE}/requisitions`,
      icon: "fa-file-invoice",
      label: "Requisitions",
      detail: `${draftCount.toLocaleString("en-GB")} draft${draftCount === 1 ? "" : "s"} open`,
      tone: draftCount ? "is-warn" : "",
    },
    {
      href: `${STORE_BASE}/purchases`,
      icon: "fa-dolly",
      label: "Goods received",
      detail: `${purchasesWeekCount.toLocaleString("en-GB")} in the last 7 days`,
    },
    {
      href: `${STORE_BASE}/items`,
      icon: "fa-boxes-stacked",
      label: "Catalogue",
      detail: `${catalogueCount.toLocaleString("en-GB")} active items`,
    },
    {
      href: `${STORE_BASE}/reports`,
      icon: "fa-chart-column",
      label: "Reports",
      detail: `${money(stockValue)} stock value`,
    },
  ];

  const attention = [
    {
      href: `${STORE_BASE}/stock`,
      icon: "fa-triangle-exclamation",
      label: "Low stock",
      detail: "At or below reorder level",
      value: lowCount,
      done: !lowCount,
      tone: lowCount ? "is-warn" : "is-ok",
    },
    {
      href: `${STORE_BASE}/requisitions?status=draft`,
      icon: "fa-file-invoice",
      label: "Draft requisitions",
      detail: "Ready to review and submit",
      value: draftCount,
      done: !draftCount,
      tone: draftCount ? "is-warn" : "is-ok",
    },
    {
      href: `${STORE_BASE}/purchases`,
      icon: "fa-dolly",
      label: "Receive goods",
      detail: "Post a GRN when stock arrives",
      value: purchasesWeekCount,
      done: false,
      tone: "",
    },
    {
      href: `${STORE_BASE}/issues`,
      icon: "fa-hand-holding",
      label: "Issue desk",
      detail: "Teachers and pupils",
      value: issuesTodayCount,
      done: false,
      tone: "",
    },
  ];

  return (
    <div className="app-page ofc-page store-page store-overview">
      <header className="store-ov-top">
        <div className="store-ov-top-main">
          <div className="store-ov-top-copy">
            <p className="store-ov-eyebrow">
              <i className="fa-solid fa-store" aria-hidden="true" /> Store · Desk
            </p>
            <h1>Store desk</h1>
            <p>Issue materials, watch reorder levels, and keep purchasing moving from one calm workspace.</p>
          </div>
          <div className="store-ov-top-actions">
            <Link className="admin-hero-btn is-primary" href={`${STORE_BASE}/issues`}>
              New issue
            </Link>
            <Link className="admin-hero-btn" href={`${STORE_BASE}/requisitions`}>
              Requisitions
            </Link>
          </div>
        </div>

        <aside className="store-ov-todo" aria-label="Needs attention">
          <div className="store-ov-todo-head">
            <span>Needs you</span>
            <em className={needsCount ? undefined : "is-clear"}>{needsCount ? needsCount : "Clear"}</em>
          </div>
          <ul>
            {attention.map((item) => (
              <li key={item.href + item.label}>
                <Link href={item.href} className={`${item.tone}${item.done ? " is-done" : ""}`.trim()}>
                  <span className="store-ov-todo-icon" aria-hidden="true">
                    <i className={`fa-solid ${item.icon}`} />
                  </span>
                  <span className="store-ov-todo-copy">
                    <strong>{item.label}</strong>
                    <small>{item.detail}</small>
                  </span>
                  <em>{item.value}</em>
                  <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </aside>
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

      <div className="store-ov-stats" aria-label="Store summary">
        <Link href={`${STORE_BASE}/stock`} className={lowCount ? "is-warn" : undefined}>
          <strong>{lowCount.toLocaleString("en-GB")}</strong>
          <span>Low stock</span>
        </Link>
        <Link href={`${STORE_BASE}/requisitions?status=draft`} className={draftCount ? "is-warn" : undefined}>
          <strong>{draftCount.toLocaleString("en-GB")}</strong>
          <span>Drafts</span>
        </Link>
        <Link href={`${STORE_BASE}/issues`}>
          <strong>{issuesTodayCount.toLocaleString("en-GB")}</strong>
          <span>Issues today</span>
          <em>{issuesWeekCount.toLocaleString("en-GB")} this week</em>
        </Link>
        <Link href={`${STORE_BASE}/reports`}>
          <strong>{money(stockValue)}</strong>
          <span>Stock value</span>
          <em>At cost</em>
        </Link>
      </div>

      <section className="store-ov-nav" aria-label="Store areas">
        <div className="store-ov-panel-head">
          <div>
            <p className="store-ov-eyebrow">Navigate</p>
            <h2>Desk areas</h2>
            <p>Jump straight into the work surface you need.</p>
          </div>
        </div>
        <div className="store-ov-nav-grid">
          {portals.map((item) => (
            <Link key={item.href} href={item.href} className={`store-ov-nav-card${item.tone ? ` ${item.tone}` : ""}`}>
              <span className="store-ov-nav-icon" aria-hidden="true">
                <i className={`fa-solid ${item.icon}`} />
              </span>
              <span className="store-ov-nav-copy">
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <div className="store-ov-grid">
        <section className="store-ov-panel">
          <div className="store-ov-panel-head">
            <div>
              <h2>Inventory</h2>
              <p>Active catalogue at a glance</p>
            </div>
            <Link className="store-ov-link" href={`${STORE_BASE}/items`}>
              Catalogue
            </Link>
          </div>
          <ul className="store-ov-facts">
            <li>
              <span>Active items</span>
              <strong>{catalogueCount.toLocaleString("en-GB")}</strong>
            </li>
            <li>
              <span>Below reorder</span>
              <strong className={lowCount ? "is-warn" : undefined}>{lowCount.toLocaleString("en-GB")}</strong>
            </li>
            <li>
              <span>Stock value (cost)</span>
              <strong>{money(stockValue)}</strong>
            </li>
            <li>
              <span>Active suppliers</span>
              <strong>{suppliersActive.toLocaleString("en-GB")}</strong>
            </li>
            <li>
              <span>GRNs this week</span>
              <strong>{purchasesWeekCount.toLocaleString("en-GB")}</strong>
            </li>
          </ul>
          {lowList.length ? (
            <div className="store-ov-low">
              <p className="store-ov-eyebrow">Lowest stock</p>
              <ul className="store-ov-feed">
                {lowList.map((row) => (
                  <li key={row.id}>
                    <Link href={`${STORE_BASE}/items?edit=${row.id}`}>
                      <span>
                        <strong>{row.name}</strong>
                        <small>
                          {row.sku} · on hand {row.qty_on_hand} {row.unit}
                        </small>
                      </span>
                      <em>Reorder {row.reorder_level}</em>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="store-ov-blank">All active items are above reorder level.</p>
          )}
        </section>

        <section className="store-ov-panel">
          <div className="store-ov-panel-head">
            <div>
              <h2>This week</h2>
              <p>Activity since {dayLabel(weekAgo)}</p>
            </div>
            <Link className="store-ov-link" href={`${STORE_BASE}/reports`}>
              Reports
            </Link>
          </div>
          <ul className="store-ov-facts">
            <li>
              <span>Issues</span>
              <strong>{issuesWeekCount.toLocaleString("en-GB")}</strong>
            </li>
            <li>
              <span>Goods receipts</span>
              <strong>{purchasesWeekCount.toLocaleString("en-GB")}</strong>
            </li>
            <li>
              <span>Draft requisitions</span>
              <strong>{draftCount.toLocaleString("en-GB")}</strong>
            </li>
          </ul>
        </section>

        <section className="store-ov-panel">
          <div className="store-ov-panel-head">
            <div>
              <h2>Recent issues</h2>
              <p>Latest slips from the counter</p>
            </div>
            <Link className="store-ov-link" href={`${STORE_BASE}/issues`}>
              Issue desk
            </Link>
          </div>
          {!recentIssues.data?.length ? (
            <p className="store-ov-blank">
              <i className="fa-solid fa-hand-holding" aria-hidden="true" />
              No issues yet — start from the issue desk.
            </p>
          ) : (
            <ul className="store-ov-feed">
              {(recentIssues.data || []).map((row) => {
                const pupil = row.students as { full_name?: string } | null;
                const teacher = row.teaching_staff as { full_name?: string } | null;
                const name = row.recipient_kind === "pupil" ? pupil?.full_name : teacher?.full_name;
                const lines = (row.store_issue_lines as { qty: number }[]) || [];
                const pieceCount = lines.reduce((sum, line) => sum + Number(line.qty || 0), 0);
                return (
                  <li key={row.id}>
                    <Link href={`${STORE_BASE}/issues/${row.id}/pdf`}>
                      <span>
                        <strong>
                          {row.number} · {name || "Recipient"}
                        </strong>
                        <small>
                          {row.recipient_kind === "pupil" ? "Pupil" : "Teacher"} · {pieceCount} issued
                        </small>
                      </span>
                      <em>{whenLabel(row.issued_at)}</em>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="store-ov-panel">
          <div className="store-ov-panel-head">
            <div>
              <h2>Recent purchases</h2>
              <p>Goods received into stock</p>
            </div>
            <Link className="store-ov-link" href={`${STORE_BASE}/purchases`}>
              Purchases
            </Link>
          </div>
          {!recentPurchases.data?.length ? (
            <p className="store-ov-blank">
              <i className="fa-solid fa-dolly" aria-hidden="true" />
              No goods receipts yet.
            </p>
          ) : (
            <ul className="store-ov-feed">
              {(recentPurchases.data || []).map((row) => {
                const supplier = row.store_suppliers as { name?: string } | null;
                const lines = (row.store_purchase_lines as { qty: number; unit_cost: number }[]) || [];
                const total = lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.unit_cost), 0);
                return (
                  <li key={row.id}>
                    <div className="store-ov-feed-row">
                      <span>
                        <strong>
                          {row.number} · {supplier?.name || "Supplier"}
                        </strong>
                        <small>
                          {row.reference || "No reference"} · {money(total)}
                        </small>
                      </span>
                      <em>{row.received_on}</em>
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
