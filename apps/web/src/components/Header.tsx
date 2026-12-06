"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, AuthState, getAuth, saveAuth } from "@/lib/api";

export function Header() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => setAuth(getAuth()), []);
  async function signOut() {
    if (auth?.refreshToken) {
      try {
        await api("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: auth.refreshToken }) });
      } catch (reason) {
        setMessage(reason instanceof Error ? reason.message : "Could not revoke the server session.");
      }
    }
    saveAuth(null);
    setAuth(null);
  }
  return (
    <header className="topbar">
      <Link href="/" className="brand"><span className="brand-mark">S</span> StreamSphere</Link>
      <nav aria-label="Main navigation">
        <Link href="/">Discover</Link>
        <Link href="/playlists">My List</Link>
        <Link href="/account">Account</Link>
        {auth?.user.role !== "VIEWER" && auth && <Link href="/admin">Studio</Link>}
      </nav>
      <div className="nav-actions">
        {auth ? <><span className="user-chip">{auth.user.name.split(" ")[0]}</span><button className="button button-quiet" onClick={() => void signOut()}>Sign out</button></> :
          <Link className="button button-small" href="/login">Sign in</Link>}
      </div>
      {message && <span className="nav-feedback" role="status">{message}</span>}
    </header>
  );
}
