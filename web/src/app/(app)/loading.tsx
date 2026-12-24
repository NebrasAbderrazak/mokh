// Shown the instant a tab is tapped, while the server builds the real screen.
// Without it the old screen stays up until the new one is ready, which feels like a slow website.
export default function Loading() {
  return (
    <main className="app still" aria-busy="true" aria-label="Loading">
      <header className="top"><div className="sk" style={{ width: 120, height: 28 }} /></header>
      <div className="sk" style={{ height: 150, borderRadius: 30, marginTop: 6 }} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10 }}>
        <div className="sk" style={{ height: 120 }} />
        <div className="sk" style={{ height: 120 }} />
      </div>
      <div className="sk" style={{ height: 56, marginTop: 10, borderRadius: 18 }} />
      <div className="sk" style={{ height: 56, marginTop: 8, borderRadius: 18 }} />
    </main>
  );
}
