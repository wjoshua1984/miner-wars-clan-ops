# Finding Freedom Clan Companion — Product Roadmap & Strategic Architecture
**Project:** GoMining Miner Wars Autonomous Desktop Companion (`finding-freedom-desktop`)  
**Target Clan:** Finding Freedom (ID: `47806`) | **Active Tier:** Horizon VI (League 9)  
**Mainnet Reference:** Bitcoin Mainnet Block Consensus & 7-Day Tuesday Rollover Engine  

---

## Executive Summary
This roadmap establishes the development trajectory for the Finding Freedom Clan Companion, evolving it from an automated tournament listener and auto-clicker into a full-scale GameFi tactical command center. The system leverages a dual-layer architecture combining high-speed native OS events, background API synchronization, Poisson empirical odds modeling, and real-time cloud diagnostic streaming.

---

## Phase 1: Engine Hardening & Telemetry Stability (v1.3.x — Current Milestone)
*Focus: Rock-solid stability, zero-latency modal dismissal, and robust telemetry streaming.*

* **[x] Strict Round vs. Block Height Disambiguation**
  * Isolated Miner Wars tournament rounds (`850,000 – 1,400,000`) from Bitcoin mainnet block heights (`≥ 1,400,000`).
  * Removed ambiguous database primary keys (`roundId`, `id`) from round extraction candidates.
* **[x] Native OS-Level Modal Auto-Dismissal**
  * Injected native Chromium hardware `Escape` keystrokes (`sendInputEvent`) on 350ms intervals with `event.isTrusted = true`.
  * Broadened keyword detection palette (`continue game`, `continue`, `next round`, `claim`, `great`, `awesome`, `got it`, `ok`, `play again`).
* **[x] Live Google Sheet Telemetry Streaming**
  * Repurposed the Google Sheet diagnostic ledger into a live cause-and-effect streaming sink via Google Apps Script webhooks.
  * Throttled routine heartbeats while instantly dispatching state mutations, token captures, and error logs.
* **[x] Roster Isolation & Anti-Contamination Guard**
  * Restricted member ingestion strictly to Finding Freedom (Clan ID `47806`), rejecting global tournament participant payloads.
  * Built in startup self-healing purge (`sanitizeRosterOnBoot`) and rate-limited Telegram join broadcasts to prevent alert spam.
* **[x] Zero-Navigation Background Roster Sync**
  * Replaced legacy URL navigation to `/pool/47806` with background authenticated API queries (`/api/nft-game/clan/get-my`).
  * Maintained full desktop resolution (`width x height - 52`) off-screen to prevent responsive layout collapse.

---

## Phase 2: Economic Intelligence & Reward Analytics (v1.5.34+ — In Progress / Diagnostics Beta)
*Focus: Transparent member payout tracking, hashrate equity modeling, and personal MVP token accounting.*

* **[ ] Hashrate Equity & BTC Reward Calculator**
  * **Objective:** Automatically calculate each verified member's proportional cut of mined Bitcoin block rewards upon victory.
  * **Implementation:** 
    * Real-time calculation: $\text{Round Pool} = (\text{League TH} \times \text{Daily BTC/TH} \times 7) \times \frac{M}{2000}$, and $\text{Member Share} = \frac{\text{Member TH/s}}{\text{Total Clan TH/s}} \times 100$ (100% of BTC split by TH; net payout deducts 7-day cycle maintenance).
    * Display individual payout columns in the **Roster & Upgrades** dashboard tab based on live verified power (`6,010.31 TH/s`).
    * Include estimated BTC satoshi rewards in Telegram block victory announcements for each active member.
* **[ ] Personal MVP & GOMINING Token League Tracker**
  * **Objective:** Track individual member personal victories that qualify for the weekly GOMINING token prize pool.
  * **Implementation:**
    * Ingest personal winner draws from `round/get-last` and `round/find-by-cycleId`.
    * Maintain a weekly personal victory leaderboard accounting for the 5% Clan Owner commission structure (applicable to GMT token rewards only; BTC rewards split 100% by block contribution).
* **[ ] Historical Yield & Efficiency Analytics**
  * **Objective:** Track daily and cycle-level clan yield trends against power consumption and efficiency ($W/\text{TH}$).
  * **Implementation:**
    * Calculate clan-wide power efficiency benchmarks ($W/\text{TH}$) to highlight fleet optimization opportunities.

---

## Phase 3: Tactical Boost Coordination & Spell Advisor (v1.5.0)
*Focus: Maximizing block win probability per GOMINING token spent during high-multiplier windows.*

* **[x] Multiplier-Aware Expected Value (EV) Engine**
  * **Objective:** Prevent token waste on low-multiplier rounds while triggering coordinated boosts on high-yield rounds.
  * **Implementation:**
    * League-tailored threshold evaluation based on Horizon VI's 64x multiplier ceiling.
    * Strategy classification:
      * `1x – 2x Multipliers`: **Conserve Mode** — hold spell tokens, rely on base hashrate (`6,010.31 TH/s`).
      * `4x Multipliers`: **Selective Boost** — light individual boosts if competing clans show low PPS activity.
      * `8x – 64x Multipliers`: **Coordinated Strike** — max boost recommendation; dispatch tactical call-to-arms.
* **[x] Live Arena Spell Timing Advisor Card**
  * **Objective:** In-dashboard visual advisor displaying real-time recommendation badges in the Clan Intelligence tab.
  * **Implementation:**
    * Real-time calculation: $\text{Win Probability} = 1 - e^{-\frac{\text{Clan PPS}}{\text{Estimated League Pool}}}$.
    * Suggest exact PPS targets required to achieve $\ge 50\%$ and $\ge 80\%$ win probabilities on active rounds.
* **[x] Coordinated Telegram Call-to-Arms Broadcasts**
  * **Objective:** Transform multiplier alerts into actionable tactical directives in Topic #216.
  * **Implementation:**
    * Include clear operational directives: `"⚡ 8x Multiplier Active! Recommended Clan Action: Activate Level 2+ Spells Now to Dominate the Pool."`

---

## Phase 4: Two-Way Remote Management & Rollover Automation (v1.6.0)
*Focus: Autonomous weekly tournament lifecycle handling and mobile remote control via Google Sheets.*

* **[ ] Tuesday Rollover & Tournament Re-Seeding Automator**
  * **Objective:** Seamlessly handle the weekly Tuesday 00:00 UTC cycle reset without manual intervention.
  * **Implementation:**
    * **Monday 22:00 UTC:** Pre-cycle audit compiled and dispatched to Admin Diagnostics detailing total blocks won and lowest contributors.
    * **Tuesday 00:00 UTC:** Cycle ledger frozen and archived to database historical records.
    * **Tuesday 00:01 UTC:** Weekly block counters reset, baseline re-synchronized, and new division assignment verified.
* **[ ] Two-Way Google Sheet Remote Command Interface**
  * **Objective:** Enable clan administrators to steer the companion remotely from any device via Google Sheets.
  * **Implementation:**
    * Add a dedicated `Companion Remote Control` tab in the diagnostic Google Sheet.
    * Configurable controls:
      * Multiplier alert toggles (e.g., minimum alert threshold: 4x, 8x, 16x).
      * Alert lifespan slider (15m, 30m, 60m).
      * On-demand trigger buttons: `Force Roster Refresh`, `Dispatch Test Broadcast`, `Trigger Emergency Mute`.
    * The desktop companion polls the remote command row on its routine 30-second cycle and applies updates dynamically.
* **[ ] Multi-Node Redundancy & Heartbeat Monitoring**
  * **Objective:** Provide visual assurance that the desktop companion is actively running and connected.
  * **Implementation:**
    * A 5-minute rolling heartbeat row in Google Sheets showing CPU/RAM usage, uptime, active round, and WebSocket latency.

* **[ ] Verified Clan Roster Raffle & Tiered Prize Engine**
  * **Objective:** Reward long-term clan loyalty and boost retention using provably fair raffles drawn strictly from verified members on the live in-game clan roster.
  * **Implementation:**
    * **Live Roster Eligibility:** Pull eligible entrants directly from the synced `MY CLAN` roster (`db.data.roster`), with optional minimum tenure or activity filters.
    * **Interchangeable Prize Pools:** Support configurable prizes interchangeable between **free Digital Miners** (e.g., GoMining Gifts) and **GOMINING (GMT) tokens**.
    * **Scalable Tiered Winners:** Allow scaling winner count up or down per raffle (e.g., 1st / 2nd / 3rd+ places) with tiered prize values (higher-value miner or GMT payout for top placements, smaller tiers down the ladder).
    * **Telegram Announcement Integration:** Publish raffle entrants, tiered prize pool, and winner draw results directly to the configured Telegram topic.

---

## Phase 5: Freemium Licensing, Tiered Multipliers & Telegram Monetization (v2.0.0 — Final Milestone)
*Focus: Sustainable monetization tailored for clan leaders without intrusive desktop ad networks.*

* **[ ] Freemium + Pro License Tiering**
  * **Objective:** Offer a genuinely useful free tier for clan leaders while gating high-leverage tactical and economic features behind a Pro license.
  * **Implementation:**
    * **Free Tier:** Core round monitoring, modal auto-dismissal, basic victory notifications, and select multiplier alert tiers.
    * **Pro Tier (Paywalled):** Expanded/high-value multiplier alert tiers (specific tier split to be finalized at implementation), Phase 2 BTC Equity & Solo Earnings reports, full roster/upgrade analytics, and Google Sheets diagnostic streaming.
* **[ ] Free-Tier Telegram Footer & Referral Attribution**
  * **Objective:** Capture reach among active clan members reading Telegram broadcasts rather than relying on unattended desktop banners.
  * **Implementation:**
    * Include a clean, non-intrusive attribution/referral footer on free-tier Telegram alerts (removed automatically for Pro license holders).
* **[ ] Managed Cloud Hosting (Post-Free-Launch Evaluation)**
  * **Objective:** Provide a 24/7 hosted option for clan leaders who prefer not to keep a Windows PC running continuously.
  * **Implementation:**
    * Deferred until after the free desktop version is publicly released and stabilized.

---

## Architectural Principles
1. **Zero Game Disruption:** Automation, polling, and data harvesting must never navigate away from or interrupt the active game view.
2. **First-Principles Grounding:** All mathematical models (Poisson probabilities, hashrate shares, ROI) must derive strictly from verified game rules and live telemetry.
3. **Fail-Safe Self-Healing:** The system must assume network latency, token expiration, and DOM mutation can occur, resolving discrepancies through multi-layer consensus.
