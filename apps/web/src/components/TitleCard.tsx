import Link from "next/link";
import { Title } from "@/lib/api";

export function TitleCard({ title, index = 0 }: { title: Title; index?: number }) {
  return (
    <Link href={`/title/${title.id}`} className="title-card" style={{ animationDelay: `${index * 45}ms` }}>
      <div className="poster-wrap">
        <img src={title.posterUrl} alt="" className="poster" loading="lazy" />
        <span className="card-play" aria-hidden="true">▶</span>
      </div>
      <div className="card-info">
        <div><h3>{title.title}</h3><p>{title.year} <span>·</span> {title.category}</p></div>
        <span className="card-rating">{title.rating}</span>
      </div>
    </Link>
  );
}
