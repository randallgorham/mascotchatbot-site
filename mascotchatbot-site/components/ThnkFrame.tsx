"use client";

// One THNK Social screen inside the admin. The signed link comes from /api/admin/thnk,
// which checks the session and role on the server. It is good for two hours; reloading
// the page makes a new one.
import React, { useEffect, useState } from "react";

export default function ThnkFrame({ view, title, sub }: { view: "review" | "mascot"; title: string; sub: string }) {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"loading" | "ok" | "forbidden" | "error">("loading");
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/admin/thnk?view=" + view, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (r.status === 403) return setStatus("forbidden");
        if (!r.ok || !j.url) { setErr(j.error || "Request failed (" + r.status + ")"); return setStatus("error"); }
        setUrl(j.url);
        setStatus("ok");
      })
      .catch(() => { setErr("Could not load."); setStatus("error"); });
  }, [view]);

  return (
    <main style={wrap}>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>{title}</h1>
      <p style={{ color: "#555", margin: "6px 0 18px", fontSize: 14 }}>{sub}</p>
      {status === "loading" && <p style={{ color: "#555" }}>Loading…</p>}
      {status === "forbidden" && (
        <>
          <p style={{ color: "#b91c1c" }}>You don't have access to this page.</p>
          <p><a href="/admin" style={link}>Sign in to the admin →</a></p>
        </>
      )}
      {status === "error" && <p style={{ color: "#b91c1c" }}>THNK Social is not available right now. {err}</p>}
      {status === "ok" && (
        <iframe
          src={url}
          title={title}
          style={{ width: "100%", height: "calc(100vh - 210px)", minHeight: 640, border: "1px solid #e5e5e5", borderRadius: 12, background: "#fff", display: "block" }}
        />
      )}
    </main>
  );
}

const wrap: React.CSSProperties = { maxWidth: 1180, margin: "0 auto", padding: "28px 20px 80px", fontFamily: "ui-sans-serif,system-ui,Arial,sans-serif", color: "#111" };
const link: React.CSSProperties = { color: "#1597b4", textDecoration: "none" };
