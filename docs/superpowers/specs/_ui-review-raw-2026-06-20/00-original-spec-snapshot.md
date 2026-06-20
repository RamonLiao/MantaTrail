# MantaTrail — UI & Animation Design (for review)

Product: MantaTrail — verifiable quant research/backtest lab. Lineage DAG of dataset→strategy→result artifacts stored on Walrus, hashes verified on Sui. Mascot: bioluminescent manta ray gliding through the lineage DAG, trailing a glowing light trail (= lineage trail). Tagline: "Every backtest leaves a trail you can prove."

Stack target: React + React-Flow for the DAG. Dark bioluminescent deep-sea theme.

## Layout
- App shell: TopBar (56px, logo+manta mark, workspace switcher, network badge, user menu), SideNav (220px collapsible→64px), Main content, StatusBar (28px, live indexer cursor / ws count / network).
- Nav: Lineage (DAG, home) / Artifacts / Backtest / Marketplace / Agents (MOCK) / Settings. Workspace-scoped globally.
- Landing page: hero + manta animation + tagline + "Sign in with Google (zkLogin) / Connect Wallet".

## Color tokens
Backgrounds (deep-sea layers): --bg-abyss #060a14, --bg-surface #0c1322, --bg-raised #131c30, --border #1e2a44.
Bioluminescent accents: --glow-cyan #22d3ee (primary: links/focus/verified), --glow-purple #a78bfa (secondary: strategy/agent), dim variants #0e7490 / #6d28d9.
Artifact kind colors (DAG nodes): dataset #38bdf8, strategy #a78bfa, result #22d3ee, other #64748b.
Semantic: ok/verified #34d399, warn #fbbf24, error/tampered #f87171.
Text: hi #e6edf6, mid #94a3b8, lo #5b6b86.
Glow technique: accent elements use box-shadow 0 0 12px <color>40 + thin border — NOT solid bright fill (avoid neon over-exposure looking cheap).

## Typography
--font-ui Inter / system-ui. --font-mono JetBrains Mono for ALL data (hash, address, blobId, sharpe/return numbers). tabular-nums for changing values (StatusBar cursor, stats) to prevent jitter.

## Spacing / radius / z
radius sm 6 / md 10 / lg 14. spacing 4/8/12/16/24/32. z: base/sticky10/drawer40/modal50/toast60. Compact terminal density (not airy SaaS). Cards radius md, nodes lg.

## Motion (mascot is the hero)
- DAG edge: manta light trail — cyan gradient flowing along edge path via SVG stroke-dashoffset animation, 2-3s loop.
- Verify success: node outer ring cyan glow pulse once + checkmark fade-in.
- Verify fail: red glow shake.
- Landing hero: a glowing manta ray slowly glides across a background DAG (CSS/SVG, not heavy 3D).
- Node added (backtest done): new node "swims in" along the trail and connects.
- Loading: skeleton + faint cyan shimmer.
- Principle: motion serves the "trail/verify" narrative, no decorative motion. prefers-reduced-motion degrades all to static.

## Component tone
Dark cards + 1px --border, hover border → --glow-cyan-dim. Button primary = cyan border + faint glow (not solid fill); danger = error. Chip/badge = kind color 12% alpha bg + that color text + thin border.

## Landing page (Cetus-grade cinematic, pre-login) — separate visual register from the dense in-app terminal
- Full-viewport hero: glowing manta mascot center-bottom, ambient float (±8px, 6-8s), mouse parallax (mascot vs background glow at different depths), radial cyan glow + diagonal deep-sea gradient bg (#060a14→#0a1428).
- Bioluminescent plankton particles drifting upward (cyan/purple, opacity ≤15%, low density).
- Scroll-reveal per section: fade + rise 16px, ease-arrive ~520ms, 80ms stagger, IntersectionObserver once.
- Display headline clamp(40px,7vw,84px) weight 700; gradient-glow primary CTA (cyan→teal + glow, the ONLY place solid-fill glow is allowed).
- Sections: hero / metrics band / Verifiable Lineage (auto-play mini DAG) / Tamper-proof on Walrus / Multi-agent / How it works / footer.
- Landing motion is 1.3x slower & softer easing than in-app (premium = unhurried).
