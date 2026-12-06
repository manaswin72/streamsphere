"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, getAuth } from "@/lib/api";

type Subscription = { plan: string; status: string; startsAt: string; endsAt: string };
type Progress = { positionSec: number; completed: boolean; updatedAt: string; content: { id: string; title: string; posterUrl: string } };

export default function AccountPage() {
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [history, setHistory] = useState<Progress[]>([]);
  const [error, setError] = useState("");
  const [user, setUser] = useState<{ name: string; email: string; role: string } | null>(null);
  useEffect(() => {
    setUser(getAuth()?.user ?? null);
    if (!getAuth()) return;
    Promise.all([api<{ data: Subscription | null }>("/subscriptions/me"), api<{ data: Progress[] }>("/watch-progress")])
      .then(([sub, progress]) => { setSubscription(sub.data); setHistory(progress.data); })
      .catch((reason: Error) => setError(reason.message));
  }, []);
  async function subscribe(plan: string) {
    try {
      const result = await api<{ data: { subscription: Subscription; sandboxCheckout: boolean } }>("/subscriptions/checkout", { method: "POST", body: JSON.stringify({ plan }) });
      setSubscription(result.data.subscription);
      setError("Sandbox checkout complete. No real payment was processed.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to subscribe."); }
  }
  async function cancelSubscription() {
    try {
      await api("/subscriptions/me/cancel", { method: "POST" });
      setSubscription(null);
      setError("Your sandbox subscription has been canceled.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to cancel subscription."); }
  }
  if (!user) return <div className="page-shell narrow-page"><div className="empty-state"><h2>Your account lives here</h2><p>Sign in to manage your membership and continue watching.</p><Link className="button" href="/login">Sign in</Link></div></div>;
  return <div className="page-shell account-page"><div className="page-title"><span className="eyebrow muted-eyebrow">YOUR SPACE</span><h1>Good to see you, {user.name.split(" ")[0]}.</h1><p>Manage your StreamSphere experience.</p></div>
    {error && <div className="notice">{error}</div>}
    <div className="account-grid"><section className="account-card profile-card"><div className="profile-avatar">{user.name[0]?.toUpperCase()}</div><div><span className="eyebrow muted-eyebrow">PROFILE</span><h2>{user.name}</h2><p>{user.email}</p></div><span className="role-pill">{user.role}</span></section>
      <section className="account-card plan-card"><div className="card-topline"><span className="eyebrow muted-eyebrow">YOUR MEMBERSHIP</span><span className={`status-pill ${subscription ? "status-active" : ""}`}>{subscription ? subscription.status : "NO PLAN"}</span></div>
        {subscription ? <><h2>{subscription.plan} <em>plan</em></h2><p>Renews / ends {new Date(subscription.endsAt).toLocaleDateString()}</p></> : <><h2>Stories start here.</h2><p>Pick a plan and unlock the whole collection.</p></>}
        <div className="plan-options">{["BASIC", "STANDARD", "PREMIUM"].map((plan, index) => <button key={plan} onClick={() => subscribe(plan)} className={`plan-option ${subscription?.plan === plan ? "selected" : ""}`}><span>{plan}</span><b>${[7.99, 12.99, 17.99][index]}<small>/mo</small></b></button>)}</div>
        <small className="fine-print">Sandbox checkout · no real payment is processed</small>
        {subscription && <button className="button button-quiet button-small cancel-plan" onClick={cancelSubscription}>Cancel membership</button>}
      </section></div>
    <section className="history-section"><div className="section-heading"><div><span className="eyebrow muted-eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>Recently watched</h2></div></div>
      {history.length ? <div className="history-list">{history.map((item) => <Link href={`/title/${item.content.id}`} className="history-item" key={item.content.id}><img src={item.content.posterUrl} alt="" /><div><h3>{item.content.title}</h3><p>{item.completed ? "Finished" : `${Math.floor(item.positionSec / 60)} min watched`}</p></div><span>→</span></Link>)}</div> : <p className="subtle-copy">Your watch history will show up here.</p>}
    </section>
  </div>;
}
