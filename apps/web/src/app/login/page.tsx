"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { api, AuthState, saveAuth } from "@/lib/api";

export default function LoginPage() {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const payload = {
      email: String(form.get("email")),
      password: String(form.get("password")),
      ...(register ? { name: String(form.get("name")) } : {}),
    };
    try {
      const response = await api<{ data: AuthState }>(register ? "/auth/register" : "/auth/login", { method: "POST", body: JSON.stringify(payload) }, false);
      saveAuth(response.data);
      window.location.href = "/";
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in.");
    } finally { setBusy(false); }
  }
  return <div className="auth-page"><div className="auth-art"><span className="auth-orbit orbit-one" /><span className="auth-orbit orbit-two" /><div className="auth-art-copy"><span className="eyebrow"><span className="eyebrow-dot" /> YOUR SEAT IS WAITING</span><h1>Find your<br />next <em>favorite.</em></h1><p>A universe of stories, picked just for you.</p></div><span className="auth-art-index">SS / 001</span></div>
    <div className="auth-panel"><div className="auth-form-wrap"><span className="eyebrow muted-eyebrow">{register ? "START YOUR STORY" : "WELCOME BACK"}</span><h2>{register ? "Create your account" : "Sign in to StreamSphere"}</h2><p className="subtle-copy">{register ? "Make yourself at home. Your next favorite is waiting." : "Your stories are right where you left them."}</p>
      <form className="form-stack" onSubmit={submit}>
        {register && <label>Your name<input name="name" autoComplete="name" required maxLength={80} placeholder="How should we call you?" /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label>
        <label>Password<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 10 : 1} required placeholder={register ? "At least 10 characters" : "Enter your password"} /></label>
        {error && <div className="notice error-notice">{error}</div>}
        <button className="button full-button" disabled={busy}>{busy ? "One moment..." : register ? "Create account →" : "Sign in →"}</button>
      </form>
      <p className="switch-auth">{register ? "Already have an account?" : "New to StreamSphere?"} <button onClick={() => { setRegister(!register); setError(""); }}>{register ? "Sign in" : "Create account"}</button></p>
      <Link className="back-home" href="/">← Back to discovery</Link>
    </div></div></div>;
}
