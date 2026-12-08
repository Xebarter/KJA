export default function LoadingReportCard() {
  return (
    <div className="app-page ofc-page rpt-page nav-loading" aria-busy="true" aria-label="Opening report card">
      <span className="is-title" />
      <span style={{ width: "min(28rem, 90%)" }} />
      <span className="is-panel" style={{ minHeight: "28rem" }} />
    </div>
  );
}
