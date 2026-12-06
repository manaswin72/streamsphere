import "dotenv/config";
import { ContentStatus, Role, SubscriptionStatus } from "@prisma/client";
import { prisma } from "../src/db";
import { hashPassword } from "../src/security";

const catalog = [
  {
    title: "The Last Light",
    slug: "the-last-light",
    description: "At the edge of a changing world, a signal from the deep ocean draws a marine biologist into a mystery that could rewrite everything we know about home.",
    category: "Sci-Fi",
    year: 2025,
    durationSec: 6420,
    rating: "PG-13",
    posterUrl: "https://images.unsplash.com/photo-1446776811953-b23d57bd21aa?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&w=2000&q=90",
    tags: ["space", "mystery", "future"],
  },
  {
    title: "A Quiet Kind of Fire",
    slug: "a-quiet-kind-of-fire",
    description: "A family returns to their small coastal hometown and discovers that the stories they inherited are not quite the ones they remember.",
    category: "Drama",
    year: 2024,
    durationSec: 5880,
    rating: "PG-13",
    posterUrl: "https://images.unsplash.com/photo-1478720568477-152d9b164e26?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=2000&q=90",
    tags: ["family", "coast", "mystery"],
  },
  {
    title: "The Vanishing Hour",
    slug: "the-vanishing-hour",
    description: "Every night at 11:17, one minute disappears from the city. A sleep-deprived journalist is the only one keeping track.",
    category: "Thriller",
    year: 2025,
    durationSec: 6240,
    rating: "TV-14",
    posterUrl: "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=2000&q=90",
    tags: ["city", "mystery", "time"],
  },
  {
    title: "Blue Planet, Again",
    slug: "blue-planet-again",
    description: "A breathtaking journey with the people restoring the world's most extraordinary marine habitats.",
    category: "Documentary",
    year: 2024,
    durationSec: 4500,
    rating: "PG",
    posterUrl: "https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=2000&q=90",
    tags: ["nature", "ocean", "people"],
  },
  {
    title: "Sideways Summer",
    slug: "sideways-summer",
    description: "Two strangers, one borrowed van, and a cross-country detour that keeps getting better the more it goes wrong.",
    category: "Comedy",
    year: 2025,
    durationSec: 5700,
    rating: "PG-13",
    posterUrl: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=2000&q=90",
    tags: ["road trip", "friendship", "summer"],
  },
  {
    title: "Atlas of Elsewhere",
    slug: "atlas-of-elsewhere",
    description: "A cartographer inherits a map to a place that isn't supposed to exist—and a reason to find it.",
    category: "Adventure",
    year: 2024,
    durationSec: 6660,
    rating: "PG-13",
    posterUrl: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=2000&q=90",
    tags: ["journey", "mountains", "discovery"],
  },
  {
    title: "After the Orchard",
    slug: "after-the-orchard",
    description: "An ambitious chef takes over a forgotten orchard, only to learn the harvest has a story of its own.",
    category: "Drama",
    year: 2023,
    durationSec: 5340,
    rating: "PG",
    posterUrl: "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=2000&q=90",
    tags: ["food", "family", "small town"],
  },
  {
    title: "Signal / Noise",
    slug: "signal-noise",
    description: "A sound engineer on an isolated research station starts hearing transmissions from a future that might never happen.",
    category: "Sci-Fi",
    year: 2025,
    durationSec: 6120,
    rating: "TV-14",
    posterUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=800&q=85",
    backdropUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=2000&q=90",
    tags: ["space", "sound", "future"],
  },
];

async function seed() {
  for (const item of catalog) {
    await prisma.content.upsert({
      where: { slug: item.slug },
      create: { ...item, type: "MOVIE", status: ContentStatus.PUBLISHED },
      update: { ...item, status: ContentStatus.PUBLISHED },
    });
  }
  const passwordHash = await hashPassword("StreamSphereDemo!2025");
  const admin = await prisma.user.upsert({
    where: { email: "admin@streamsphere.local" },
    create: { email: "admin@streamsphere.local", passwordHash, name: "Studio Admin", role: Role.ADMIN },
    update: { role: Role.ADMIN },
  });
  await prisma.user.upsert({
    where: { email: "viewer@streamsphere.local" },
    create: { email: "viewer@streamsphere.local", passwordHash, name: "Demo Viewer", role: Role.VIEWER },
    update: {},
  });
  if (!(await prisma.subscription.findFirst({ where: { userId: admin.id, status: SubscriptionStatus.ACTIVE } }))) {
    await prisma.subscription.create({
      data: { userId: admin.id, plan: "PREMIUM", status: SubscriptionStatus.ACTIVE, startsAt: new Date(), endsAt: new Date(Date.now() + 365 * 86400000), providerRef: "sandbox_seed_admin" },
    });
  }
}

seed().then(() => prisma.$disconnect()).catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exitCode = 1;
});
