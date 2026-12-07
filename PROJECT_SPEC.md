# Project Specification: VennSpot — Travel-Time, Mood & Fairness-Based Meetup Finder

## 1. Project Vision
Build **VennSpot**, a fast, mobile-first web application that helps groups of 2–6 friends find the fairest place to meet based on **actual travel time** (per person's transport mode), **group mood/vibe**, and **venue quality (ratings)**—with zero login required.

### Core Differentiators (What Beats Basic Midpoint Apps)
1. **Flexible Location Input:** Add participants via GPS auto-fetch, search-as-you-type autocomplete, or by clicking/dragging pins directly on the map.
2. **Per-Person Transport Mode:** Each participant can pick their own mode (`Car`, `Bike/Scooter`, `Walk`) so travel times reflect reality instead of assuming everyone drives.
3. **Smart Fairness Modes:** Instantly toggle between *Majority Rules* (min total travel time; with only two people both trips are balanced), *Equal Fairness* (minimax / minimize worst commute), and *Custom Weights* (2x VIP/Priority toggle) with **zero extra API calls**.
4. **Mood + Time-Aware Discovery:** Filters rated venues by vibe (*Chill*, *Drinks*, *Fun/Active*, *Food*), optional **"Near a Metro Station"** boost, and **"Open When We Meet"** time filtering.
5. **Frictionless Group Decisions:** One-tap **"Copy for WhatsApp"** venue cards and a zero-login **"Vote & Veto"** shareable poll link.

---

## 2. $0 Hybrid Tech Stack
* **Frontend:** React 18+ with TypeScript and Vite
* **Styling & UI:** Tailwind CSS + `shadcn/ui` (clean, mobile-first split layout: Interactive Map + Ranked Venue Cards)
* **Interactive Map:** `Leaflet` + `react-leaflet` with OpenStreetMap tiles (100% free, no API key)
* **Geocoding / Search Autocomplete:** **Photon API** (`https://photon.komoot.io/api/`) — free, no API key, typo-tolerant search with lat/lon biasing
* **Travel-Time Matrix:** **OpenRouteService Matrix V2 API** (use **`https://api.heigit.org`**, NOT the deprecated `api.openrouteservice.org`)
* **Mood Venues & Ratings:** **Google Places API (New) — Nearby Search** (proxied via serverless function with strict `X-Goog-FieldMask`)
* **Hosting, API Proxy & Poll Storage:** **Cloudflare Pages + Cloudflare Pages Functions + Cloudflare D1** (free tier; one `docs` row per group plan or poll, KV kept as a legacy fallback)

---

## 3. Data Models

```ts
export type MoodType = 'CHILL' | 'DRINKS' | 'FUN' | 'FOOD';
export type FairnessMode = 'MAJORITY_RULES' | 'EQUAL_FAIRNESS' | 'CUSTOM_WEIGHTS';
export type TravelProfile = 'driving-car' | 'cycling-regular' | 'foot-walking';
export type MeetTimeOption =
  | { mode: 'now' }
  | { mode: 'at'; value: string }; // value = local "YYYY-MM-DDTHH:mm"

export interface Participant {
  id: string;
  label: string;          // e.g., "Me", "Rahul", or neighborhood name
  lat: number;
  lng: number;
  profile: TravelProfile; // Per-person transport mode (Car / Bike / Walk)
  weight: number;         // Default 1; toggle to 2 for VIP/Priority in Custom Weights mode
  color: string;          // Distinct marker color on the map
}

export interface Venue {
  id: string;                 // Google Place ID
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating: number;             // e.g., 4.4
  userRatingCount: number;    // e.g., 1250
  openNow?: boolean;
  regularOpeningHours?: {
    periods?: Array<{
      open: { day: number; hour: number; minute: number };
      close?: { day: number; hour: number; minute: number };
    }>;
  };
  googleMapsUri: string;
  primaryType?: string;
  nearestMetro?: {            // Computed client-side from static metro JSON
    name: string;
    distanceMeters: number;
  };
}

export interface RankedVenue extends Venue {
  travelTimesSec: Record<string, number>; // participantId -> travel time in seconds
  totalTimeSec: number;
  maxTimeSec: number;
  weightedScore: number;                  // Combined fairness + rating + metro boost (0–100)
}

export interface GroupPoll {
  pollId: string;
  createdAt: string;
  mood: MoodType;
  participants: Participant[];
  venues: RankedVenue[];                  // Top 5 snapshot
  votes: Record<string, {                 // venueId -> vote counts
    up: number;
    veto: number;
  }>;
}
```

---

## 4. Core Features & Functional Requirements

### Feature 1: Flexible Participant Pinning & Transport Modes
* Support 2 to 6 participants.
* **Three input methods:**
  1. **"Use My Location"** button via `navigator.geolocation` (reverse-geocoded with Photon).
  2. **Search Box with Autocomplete:** Debounced (300ms) Photon API queries biased to the current map center.
  3. **Map Click & Drag:** Click map to add a pin; drag any pin to fine-tune coordinates.
* Each participant chip displays their color, editable name, a quick **Transport Mode toggle** (`Car` / `Bike` / `Walk`), and a `2x Priority` toggle (visible when *Custom Weights* is active).

### Feature 2: Mood, Metro & Time-Aware Filtering
* **Mood Mapping** (Google Places API New `includedTypes`):
  * **Chill:** `["park", "cafe", "botanical_garden", "book_store"]`
  * **Drinks:** `["bar", "pub", "night_club"]`
  * **Fun / Active:** `["bowling_alley", "amusement_center", "video_arcade"]`
  * **Food:** `["restaurant", "bakery", "ice_cream_shop"]`
* **"Near a Metro Station" Toggle:** Bundle a lightweight static JSON of metro station coordinates for major Indian metro networks (Delhi NCR, Mumbai, Bengaluru, Hyderabad, Chennai, Kolkata, Pune, Jaipur, Kochi, Lucknow, Ahmedabad, Nagpur, Kanpur). When enabled, compute Haversine distance client-side, badge venues within **800m** of a station (e.g., *"🚇 450m from Rajiv Chowk · Delhi NCR"*), and apply a score boost. Areas without metro coverage simply get no badge.
* **"Open When We Meet" Selector:** Allow choosing `Now` or a specific date and time from a picker. Filter out or visually dim venues that are closed or closing within 90 minutes of the selected time using `regularOpeningHours`.
* **"Open Only" Toggle:** A switch next to the time picker hides every spot that is closed at the selected time from the result cards, the map and the WhatsApp copy (spots with no listed hours stay visible). The empty state explains that everything nearby is closed rather than claiming the search zone has no spots.

### Feature 3: Two-Stage Search & Instant Re-Ranking Engine
1. **Compute Search Zone:** Calculate the weighted geographic centroid of all participants with a dynamic search radius (3–6 km based on group spread).
2. **Fetch Candidate Venues (1 API Call):** Call `/api/places` (proxying Google Places Nearby Search New) with `maxResultCount: 15`, `rankPreference: "POPULARITY"`, and a strict `X-Goog-FieldMask`:
   `places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.regularOpeningHours.periods,places.googleMapsUri,places.primaryType`
3. **Fetch Per-Mode Travel-Time Matrix (1–3 API Calls):** Group participants by `profile` (`driving-car`, `cycling-regular`, `foot-walking`) and call `/api/matrix` (proxying OpenRouteService Matrix V2 at `https://api.heigit.org`) once per active transport profile to get exact travel durations from each participant to all 15 venues. A fourth `transit` mode is estimated locally from the bundled station list (walk to station + wait + ride at metro speed + walk to venue) with zero API calls, so a 9 km cross-city trip is not reported as a two-hour walk. Metro numbers are always labelled as estimates, never as live routes. A failed or quota-limited ORS mode falls back to a straight-line estimate and is labelled as such in the results instead of blanking the screen.
4. **Instant Client-Side Re-Ranking (0 API Calls):**
   Switching between fairness modes, toggling `2x Priority`, or flipping the **Metro-Friendly** switch re-ranks venues immediately in the browser:
   * **Majority Rules (`MAJORITY_RULES`):** Minimizes `sum(travelTime_i)` for groups of 3+. Two people cannot form a majority, so with exactly two it uses the balanced cost (worst commute + variance penalty) instead of letting one short trip pay for the other's long one.
   * **Equal Fairness (`EQUAL_FAIRNESS`):** Minimizes `max(travelTime_i)` + a small variance penalty.
   * **Custom Weights (`CUSTOM_WEIGHTS`):** Minimizes `sum(weight_i * travelTime_i)`.
   * **Composite Score:** `65% Commute Fairness + 35% Bayesian-Adjusted Rating` (+ optional Metro proximity bonus).

### Feature 4: Actionable Results, WhatsApp Copy & Vote/Veto Poll
  * **Venue Cards:** Show venue name, star rating + review count, Open/Closed status, nearest metro badge (if within 800m), per-friend travel times with mode icons (e.g., `🚗 A: 14m · 🛵 B: 18m · 🚶 C: 12m`), and an **"Open in Google Maps"** link. A time that is an estimate is prefixed `~` (metro always, other modes when routing failed) and one line under the results says why.
* **Map Sync:** Hovering or clicking a venue highlights its pin and draws dashed route-preview lines from each participant to that venue.
* **One-Tap "Copy for WhatsApp":** Copies a clean, formatted text block to clipboard:
  ```text
  📍 [Venue Name] (4.5★ · 1.2k reviews)
  🚗 Rahul: 16m | 🛵 Priya: 19m | 🚗 You: 18m
  🗺️ [Google Maps Link]
  ```
* **Live shared plan:** every plan lives in D1 from the first edit (the app creates the row itself), and is shared by its short `/g/:id` link — the "Copy link" / WhatsApp share use it instead of a hash snapshot. Friends can also open `/join/:id` to add their name + location, and every visible tab polls the row every 5 s, so pins, **names**, moods and rankings update without a reload. A hidden tab stops polling entirely and catches up the moment it is shown, so idle phones cannot drain the free plan's KV quota.
* **Cross-device sync:** the stored group is the lightweight shared DB — it holds the full plan (people, mood, fairness, metro preference, meet time, an optional plan name, and the agreed spot). Each device pulls it every 8 s and pushes its own edits back (debounced, guarded by a plan fingerprint so two tabs cannot ping-pong). The group id rides in the share link's `#g=` parameter, so opening a copied link on another phone resumes the same live plan instead of a static snapshot.
* **Lock the decision:** any card can be **locked in**, which writes `{ venueId, name, lat, lng }` to the shared plan so every phone shows the same banner instead of a private selection. The banner offers an `.ics` calendar download and an Unlock action; a poll's winner can also be posted into its group through `/api/groups/decide`.
* **Group lifecycle:** every write renews the 7-day window, the invite box shows the expiry date and lets anyone rename the plan, and a device can stop syncing without losing the people. A dead link drops its `#g=` and says the plan expired rather than retrying a 404 forever.
* **Result filters:** **Open only** hides spots closed at the selected time, **Veg only** hides places Google marks as not serving vegetarian food, and a **budget** selector caps the price band. Venues with no data on a field stay visible, and the empty state names the filters instead of blaming the search zone.
* **Anchored search zone:** the zone follows the group centroid by default, but can be pinned to a chosen neighbourhood from the map control, so "somewhere near Indiranagar" is expressible without moving anyone's pin.
* **Explain the pick:** the top card states the worst commute and who the choice saves time for versus the runner-up, turning the 0–100 score into something defensible in the group chat.
* **Cost and abuse guards:** `/api/places` and `/api/matrix` are rate-limited per IP in the serving isolate's memory and cache identical searches for a few minutes in the Cache API. Search traffic never reads or writes KV, so it cannot eat into the shared plan's 1,000 daily writes; a forwarded link cannot burn the month's Google or ORS quota either.
* **Shareability:** Open Graph/Twitter tags and a web app manifest with icons make the link unfurl in WhatsApp and install to a phone's home screen; the results panel offers the native share sheet when the browser has one.
* **Zero-Login "Vote & Veto" Poll:** Clicking **"Create Group Poll"** saves the top 5 venues to Cloudflare KV (`/api/polls`) with a 7-day TTL and returns a short shareable URL (`/poll/:id`). Anyone with the link can tap **👍 In** or **👎 Veto**, switch it to the other button, or tap it again to undo (the browser remembers its own choice in `localStorage` and sends it back so the tally moves instead of stacking). The poll is stored on its group plan, so the `/join/:id` page and the plan's "Vote & veto" card link everyone to the same poll, and "Back to VennSpot" from a poll returns to `/g/:id`.

---

## 5. Phased Implementation Plan (Build Order)
Build incrementally and verify each phase before moving on:

* **Phase 1 (Map & Inputs):** Set up Vite + React + TypeScript + Tailwind + `shadcn/ui`. Integrate `react-leaflet` with OpenStreetMap tiles, Photon search autocomplete, GPS button, click-to-drop/drag markers, and per-person transport mode chips.
* **Phase 2 (Ranking Engine & Unit Tests):** Implement `src/lib/ranking.ts` (Majority Rules, Equal Fairness, Custom Weights, Bayesian rating, Metro proximity boost, and "Open When We Meet" time checker) with `Vitest` unit tests covering the "3 nearby, 1 far" scenario.
* **Phase 3 (API Proxies & Mock Mode):** Build `/api/places` and `/api/matrix` Cloudflare Pages Functions with a `MOCK_MODE=true` fallback (realistic sample venues + Haversine travel times) so the entire app works locally before plugging in API keys.
* **Phase 4 (Results UI, WhatsApp Copy & URL State):** Build the mood selector, fairness toggles, venue cards with per-person times, map highlight lines, "Copy for WhatsApp" button, and URL state sharing.
* **Phase 5 (Zero-Login Vote & Veto Polls):** Add `/api/polls` backed by Cloudflare KV and the `/poll/:id` voting view.