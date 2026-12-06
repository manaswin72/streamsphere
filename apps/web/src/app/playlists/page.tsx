"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api, getAuth, Title } from "@/lib/api";

type Playlist = { id: string; name: string; items: { content: Title }[] };

export default function PlaylistsPage() {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [error, setError] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [ready, setReady] = useState(false);
  async function load() {
    try { setPlaylists((await api<{ data: Playlist[] }>("/playlists")).data); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load lists."); }
  }
  useEffect(() => {
    const signedIn = Boolean(getAuth());
    setAuthenticated(signedIn);
    setReady(true);
    if (signedIn) void load();
  }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/playlists", { method: "POST", body: JSON.stringify({ name: String(form.get("name")) }) });
      event.currentTarget.reset();
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to create list."); }
  }
  async function remove(playlistId: string, contentId: string) {
    try { await api(`/playlists/${playlistId}/items/${contentId}`, { method: "DELETE" }); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to remove title."); }
  }
  if (!ready) return <div className="page-shell narrow-page"><div className="empty-state"><p>Loading your lists...</p></div></div>;
  if (!authenticated) return <div className="page-shell narrow-page"><div className="empty-state"><h2>Keep your favorites close.</h2><p>Sign in to create and manage your lists.</p><Link href="/login" className="button">Sign in</Link></div></div>;
  return <div className="page-shell account-page"><div className="page-title"><span className="eyebrow muted-eyebrow">CURATED BY YOU</span><h1>Your lists.</h1><p>Make the perfect watchlist for every mood.</p></div>
    <form className="create-list-form" onSubmit={create}><input name="name" placeholder="Give your new list a name..." required maxLength={80} aria-label="New playlist name" /><button className="button button-small">Create list <span>＋</span></button></form>
    {error && <div className="notice error-notice">{error}</div>}
    {playlists.length ? playlists.map((list) => <section className="playlist-section" key={list.id}><div className="section-heading"><div><span className="eyebrow muted-eyebrow">{list.items.length} TITLES</span><h2>{list.name}</h2></div></div>{list.items.length ? <div className="title-grid">{list.items.map(({ content }, index) => <div className="playlist-card" key={content.id}><Link href={`/title/${content.id}`}><img src={content.posterUrl} alt="" /><h3>{content.title}</h3></Link><button className="remove-item" onClick={() => remove(list.id, content.id)} aria-label={`Remove ${content.title}`}>×</button></div>)}</div> : <p className="subtle-copy">This list is ready for its first title. Explore the collection to add one.</p>}</section>) : <div className="empty-state"><h3>Your first list is a blank canvas.</h3><p>Create a list, then save titles as you explore.</p></div>}
  </div>;
}
