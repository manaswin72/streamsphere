"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api, getAuth, Title } from "@/lib/api";
import { TitleCard } from "@/components/TitleCard";

type CatalogResponse = { data: Title[]; pagination: { total: number } };

export default function HomePage() {
  const [titles, setTitles] = useState<Title[]>([]);
  const [query, setQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [category, setCategory] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [recommendations, setRecommendations] = useState<Title[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ limit: "24" });
    if (query.trim()) params.set("q", query.trim());
    if (category) params.set("category", category);
    api<CatalogResponse>(`/catalog?${params}`, {}, false)
      .then((result) => { if (active) { setTitles(result.data); setError(""); } })
      .catch((reason: Error) => { if (active) setError(reason.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, category, reloadKey]);

  useEffect(() => {
    if (!getAuth()) return;
    api<{ data: Title[] }>("/recommendations")
      .then((result) => setRecommendations(result.data))
      .catch(() => setRecommendations([]));
  }, []);

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setQuery(searchInput.trim());
  }

  const featured = titles[0];
  return (
    <div className="page-shell">
      {featured && !query && !category && <section className="hero" style={{ backgroundImage: `linear-gradient(90deg, #090a0d 2%, rgba(9,10,13,.83) 36%, rgba(9,10,13,.12) 100%), linear-gradient(0deg,#090a0d 0%,transparent 55%),url("${featured.backdropUrl}")` }}>
        <div className="hero-copy">
          <span className="eyebrow"><span className="eyebrow-dot" /> STREAMSPHERE ORIGINAL</span>
          <h1>{featured.title}</h1>
          <p className="hero-meta">{featured.year} <span>·</span> {featured.category} <span>·</span> {featured.rating} <span>·</span> {Math.floor(featured.durationSec / 60)} min</p>
          <p className="hero-description">{featured.description}</p>
          <div className="hero-actions"><Link href={`/title/${featured.id}`} className="button"><span>▶</span> Watch now</Link><Link href={`/title/${featured.id}`} className="button button-glass">More info <span>↗</span></Link></div>
          <div className="hero-count"><span>01</span><i /><span>04</span></div>
        </div>
        <span className="hero-caption">FEATURED THIS WEEK</span>
      </section>}
      <section className="catalog-section">
        <div className="section-heading">
          <div><span className="eyebrow muted-eyebrow">YOUR NEXT OBSESSION</span><h2>{query ? `Results for “${query}”` : category || "Explore the collection"}</h2></div>
          <form onSubmit={onSearch} className="search-box"><span>⌕</span><input name="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search titles, genres..." aria-label="Search titles" /><kbd>↵</kbd></form>
        </div>
        <div className="filter-row">
          <button onClick={() => setCategory("")} className={`filter-chip ${!category ? "active" : ""}`}>All titles</button>
          {["Drama", "Sci-Fi", "Thriller", "Documentary", "Comedy", "Adventure"].map((item) => <button key={item} className={`filter-chip ${category === item ? "active" : ""}`} onClick={() => setCategory(category === item ? "" : item)}>{item}</button>)}
        </div>
        {error && <div className="notice error-notice">{error} <button onClick={() => setReloadKey((value) => value + 1)}>Try again</button></div>}
        {loading ? <div className="loading-grid">{Array.from({ length: 8 }, (_, i) => <div className="skeleton" key={i} />)}</div> :
          titles.length ? <div className="title-grid">{titles.map((title, index) => <TitleCard key={title.id} title={title} index={index} />)}</div> :
            <div className="empty-state"><span>◌</span><h3>No titles found</h3><p>Try another search or choose a different genre.</p><button className="button button-quiet" onClick={() => { setCategory(""); setQuery(""); setSearchInput(""); }}>Clear filters</button></div>}
      </section>
      {recommendations.length > 0 && <section className="recommendation-section"><div className="section-heading"><div><span className="eyebrow muted-eyebrow">PICKED FOR YOU</span><h2>Your next favorites</h2></div></div><div className="title-grid">{recommendations.slice(0, 4).map((title, index) => <TitleCard key={title.id} title={title} index={index} />)}</div></section>}
      <section className="membership-banner"><div className="membership-icon">✳</div><div><span className="eyebrow muted-eyebrow">THE GOOD STUFF, ALL IN ONE PLACE</span><h2>One membership. <em>Endless stories.</em></h2></div><Link href="/account" className="button button-outline">Explore plans <span>→</span></Link></section>
    </div>
  );
}
