# Love Letter (Para Kenthia)

A personal, interactive love letter built as a single-page web experience. It presents a digital flower that "blooms" to reveal a heartfelt letter, followed by a timeline of shared memories. New memories can be added in-page (with photo uploads and Spotify tracks), and the whole experience runs entirely in the browser with no accounts required.

This project was built with [Lovable](https://lovable.dev).

## Features

- Interactive flower animation that blooms to reveal the letter.
- Love letter content written in `src/data/letter.ts`.
- Memories timeline with photos and optional Spotify tracks.
- Add new memories in-page, including image uploads to Cloudinary.
- Optional Supabase backend for persisting/syncing memories.
- Optional Resend email notifications when a new memory is added.
- Responsive, accessible UI built on Radix primitives and Tailwind CSS.

## Tech Stack

- **Framework**: TanStack Start (Vite + TanStack Router)
- **Language**: TypeScript
- **UI**: React 19, Radix UI primitives, shadcn-style components (`src/components/ui`)
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`), `tailwind-merge`, `clsx`
- **Forms & Validation**: React Hook Form, Zod, `@hookform/resolvers`
- **Data Fetching / State**: TanStack React Query
- **Icons**: lucide-react
- **Dates**: date-fns
- **Charts**: recharts
- **Notifications**: sonner
- **Carousel**: embla-carousel-react
- **Backend (optional)**: Supabase (`@supabase/supabase-js`)
- **Media uploads**: Cloudinary (unsigned upload preset)
- **Email (optional)**: Resend
- **Testing**: Vitest, Testing Library, jsdom
- **Linting / Formatting**: ESLint, Prettier
- **Bundler / Dev Server**: Vite

## Project Structure

```
src/
  components/       # UI components (Timeline, Flower, Letter, etc.)
  components/ui/    # shadcn-style primitives (Button, Dialog, ...)
  data/             # Static content: letter.ts, memories.ts
  lib/              # cloudinary.ts, supabase.ts, utils
  routes/           # File-based routes (TanStack Start)
  styles.css        # Love-note visual system
public/
  memories/         # Photos referenced by src/data/memories.ts
supabase/
  schema.sql        # Optional Supabase schema for memories
```

## Getting Started

### Prerequisites

- Node.js (LTS) and npm (or bun). Install Node via [nvm](https://github.com/nvm-sh/nvm#installing-and-updating).
- (Optional) A Cloudinary account for photo uploads.
- (Optional) A Supabase project for shared/persistent memories.
- (Optional) A Resend account for email notifications.

### Install & Run

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

The dev server starts at `http://localhost:3000` (Vite default may vary).

### Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start dev server |
| `npm run build` | Production build |
| `npm run build:dev` | Development build |
| `npm run preview` | Preview production build |
| `npm run lint` | Lint with ESLint |
| `npm run format` | Format with Prettier |
| `npm test` | Run tests with Vitest |
| `npm run test:watch` | Run tests in watch mode |

## Configuration

Copy `.env.example` to `.env.local` and fill in the values you need.

### Cloudinary photo uploads

Create an unsigned upload preset named `love-letter` in Cloudinary and set
`VITE_CLOUDINARY_CLOUD_NAME` to your Cloudinary cloud name. Copy `.env.example`
to `.env.local` for local development, and configure the same variable in your
deployment environment. The cloud name and unsigned preset are public client-side
configuration; do not put an API secret in a `VITE_` variable.

New photos are uploaded to Cloudinary, while their URLs and descriptions are
saved in the current browser's `localStorage`. They are not synchronized
between devices until a shared database is connected.

### Supabase (optional)

To persist and sync memories and calendar dates across devices, run
`supabase/schema.sql` against your Supabase project and set `VITE_SUPABASE_URL`
and `VITE_SUPABASE_ANON_KEY`. The schema enables anonymous read/insert/delete
access for the shared calendar and adds its table to Supabase Realtime. If the
calendar cannot reach Supabase, appointments remain available only in that
browser and the calendar shows a local-only status.

On Android, WorkManager syncs shared dates from Supabase at app startup and
polls while the app is closed, with a 15-minute minimum interval and a network
connection. Each installation schedules its own local reminders after syncing;
new shared dates may take up to the next poll to reach the other phone. Dates
saved only on one device can only remind that device. Android may delay
background work because of battery or manufacturer restrictions, so this is
best-effort rather than instant push. Once scheduled, Android can show the
reminder while the app is closed.

### Resend (optional)

Set `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `RESEND_TO_EMAIL` to send an
email notification whenever a new memory is added.

## Content & Memories

- Timeline memories come from `src/data/memories.ts` (photos in `public/memories/`).
  Add a photo to `public/memories/` and reference its path (e.g. `/memories/first-date.jpg`)
  in `src/data/memories.ts`.
- Memories added in-page are saved only in the browser (`localStorage`), keeping the
  site self-hostable without a backend.
- The letter text lives in `src/data/letter.ts`.

## Deployment

Build with `npm run build` and deploy the resulting output. The project is
deployable to Vercel / Cloudflare (Wrangler config present) and other static
hosts. Ensure environment variables are configured in the deployment platform.

## License

Personal project. All rights reserved.
