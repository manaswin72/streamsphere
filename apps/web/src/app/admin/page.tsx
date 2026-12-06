"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api, AuthState, getAuth, Title } from "@/lib/api";

type AdminTitle = Title & { status: string; assets: { status: string; storageKey: string }[] };
type Metrics = { users: number; publishedTitles: number; activeSubscriptions: number; watchProgressLast7Days: number };
type ProcessingJob = { id: string; status: string; error: string | null; asset: { content: { title: string } } };
const blank = { title: "", description: "", type: "MOVIE", category: "Drama", year: new Date().getFullYear(), durationSec: 5400, rating: "PG-13", posterUrl: "", backdropUrl: "", tags: "" };

export default function AdminPage() {
  const [user, setUser] = useState<AuthState["user"] | null>(null);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<AdminTitle[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const role = getAuth()?.user.role;
      const titles = await api<{ data: AdminTitle[] }>("/admin/content");
      setItems(titles.data);
      if (role === "ADMIN") {
        const [stats, processingJobs] = await Promise.all([
          api<{ data: Metrics }>("/admin/analytics"),
          api<{ data: ProcessingJob[] }>("/admin/jobs"),
        ]);
        setMetrics(stats.data);
        setJobs(processingJobs.data);
      } else if (role === "MEDIA_OPS") {
        setJobs((await api<{ data: ProcessingJob[] }>("/admin/jobs")).data);
      }
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load studio."); }
  }
  useEffect(() => {
    const auth = getAuth();
    setUser(auth?.user ?? null);
    setReady(true);
    if (auth) void load();
  }, []);
  const hasActiveJobs = jobs.some((job) => job.status === "QUEUED" || job.status === "PROCESSING");
  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [hasActiveJobs]);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      title: String(form.get("title")), description: String(form.get("description")),
      type: String(form.get("type")), category: String(form.get("category")),
      year: Number(form.get("year")), durationSec: Number(form.get("durationSec")),
      rating: String(form.get("rating")), posterUrl: String(form.get("posterUrl")),
      backdropUrl: String(form.get("backdropUrl")),
      tags: String(form.get("tags")).split(",").map((tag) => tag.trim()).filter(Boolean),
    };
    try {
      await api("/admin/content", { method: "POST", body: JSON.stringify(payload) });
      formElement.reset();
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to create title."); }
    finally { setBusy(false); }
  }
  async function upload(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    setError("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api(`/admin/content/${id}/assets`, { method: "POST", body: form });
      formElement.reset();
      await load();
      setError("Upload accepted. Processing status will update automatically.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Upload failed."); }
  }
  async function retryJob(id: string) {
    try {
      await api(`/admin/jobs/${id}/retry`, { method: "POST" });
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to retry processing."); }
  }
  async function publish(id: string) {
    try {
      await api(`/admin/content/${id}`, { method: "PATCH", body: JSON.stringify({ status: "PUBLISHED" }) });
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to publish title."); }
  }
  if (!ready) return <div className="page-shell narrow-page"><div className="empty-state"><p>Loading studio...</p></div></div>;
  if (!user || !["ADMIN", "EDITOR", "MEDIA_OPS"].includes(user.role)) return <div className="page-shell narrow-page"><div className="empty-state"><h2>Studio access required</h2><p>Sign in with an authorized studio account to manage the catalog.</p><Link className="button" href="/login">Sign in</Link></div></div>;
  return <div className="page-shell account-page"><div className="page-title"><span className="eyebrow muted-eyebrow">STREAMSPHERE STUDIO</span><h1>Make something worth watching.</h1><p>Manage your catalog, uploads, and processing pipeline.</p></div>
    {metrics && <div className="metric-grid">{[["Published titles", metrics.publishedTitles], ["Members", metrics.users], ["Active plans", metrics.activeSubscriptions], ["Progress events · 7 days", metrics.watchProgressLast7Days]].map(([label, value]) => <div className="metric-card" key={label}><span>{label}</span><b>{value}</b></div>)}</div>}
    {error && <div className="notice">{error}</div>}
    {["ADMIN", "EDITOR"].includes(user.role) && <section className="studio-section"><div className="section-heading"><div><span className="eyebrow muted-eyebrow">CATALOG</span><h2>Create a title</h2></div></div>
      <form className="studio-form" onSubmit={create}>
        <label>Title<input name="title" required maxLength={160} /></label><label>Category<input name="category" required defaultValue={blank.category} maxLength={60} /></label>
        <label>Type<select name="type" defaultValue="MOVIE"><option value="MOVIE">Movie</option><option value="SERIES">Series</option></select></label><label>Year<input name="year" type="number" min="1888" max="2100" defaultValue={blank.year} required /></label>
        <label>Duration (seconds)<input name="durationSec" type="number" min="1" defaultValue={blank.durationSec} required /></label><label>Rating<input name="rating" defaultValue={blank.rating} maxLength={10} /></label>
        <label className="span-two">Poster URL<input name="posterUrl" type="url" required placeholder="https://..." /></label><label className="span-two">Backdrop URL<input name="backdropUrl" type="url" required placeholder="https://..." /></label>
        <label className="span-two">Description<textarea name="description" rows={3} maxLength={10000} /></label><label className="span-two">Tags <small>comma separated</small><input name="tags" placeholder="space, mystery, future" /></label>
        <button className="button" disabled={busy}>{busy ? "Saving..." : "Create draft →"}</button>
      </form>
    </section>}
    <section className="studio-section"><div className="section-heading"><div><span className="eyebrow muted-eyebrow">CONTENT OPERATIONS</span><h2>Titles & media</h2></div><button className="button button-quiet button-small" onClick={() => void load()}>↻ Refresh</button></div>
      <div className="admin-title-list">{items.map((item) => <div className="admin-title-row" key={item.id}><img src={item.posterUrl} alt="" /><div className="admin-title-text"><h3>{item.title}</h3><span>{item.category} · {item.year}</span></div><span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status}</span><span className="asset-status">{item.assets[0]?.status ?? "NO MEDIA"}</span>
        {item.assets[0]?.status === "READY" && item.status !== "PUBLISHED" && ["ADMIN", "EDITOR"].includes(user.role) && <button className="button button-small" onClick={() => void publish(item.id)}>Publish</button>}
        {["ADMIN", "MEDIA_OPS"].includes(user.role) && <form className="upload-form" onSubmit={(event) => void upload(event, item.id)}><label className="upload-button">Upload video<input type="file" name="file" accept="video/mp4,video/webm,video/quicktime" required /></label><button className="button button-small">Queue</button></form>}
      </div>)}</div>
      {!items.length && <p className="subtle-copy">No studio titles have been created yet.</p>}
    </section>
    {["ADMIN", "MEDIA_OPS"].includes(user.role) && <section className="studio-section"><div className="section-heading"><div><span className="eyebrow muted-eyebrow">PROCESSING</span><h2>Media jobs</h2></div></div>
      {jobs.length ? <div className="admin-title-list">{jobs.map((job) => <div className="admin-title-row" key={job.id}><div className="admin-title-text"><h3>{job.asset.content.title}</h3><span>{job.error ?? `Job ${job.id.slice(0, 8)}`}</span></div><span className={`status-pill status-${job.status.toLowerCase()}`}>{job.status}</span>{job.status === "FAILED" && <button className="button button-small" onClick={() => void retryJob(job.id)}>Retry</button>}</div>)}</div> : <p className="subtle-copy">Uploaded media jobs will appear here.</p>}
    </section>}
  </div>;
}
