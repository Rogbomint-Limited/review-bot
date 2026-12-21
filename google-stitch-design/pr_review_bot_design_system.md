---
name: "PR Review Bot — Crisp Engineering Control Plane"
description: "A light-first, calm, high-density engineering admin design system built around pure white surfaces, hairline slate borders, slate blue accents, and tabular developer typography."
---

## Overview

PR Review Bot is an internal engineering governance dashboard used by software teams to manage automated GitHub and GitLab pull request reviews, versioned business requirement knowledge bases, cross-repository dependencies, and webhook notifications.

The design language is **light-first, crisp, neutral, and calm**, inspired by precision developer tools like Linear, Vercel, and GitHub Enterprise. Hierarchy is established through subtle tonal separation between a soft off-white canvas (`#F8FAFC`) and layered pure white cards (`#FFFFFF`), framed by ultra-fine 1px hairline borders (`#E2E8F0`) and minimal soft, diffuse shadows (`0 1px 3px rgba(0,0,0,0.05)`). Slate blue (`#2563EB`) serves as the single primary interactive accent, while soft-tinted, bordered semantic status pills with micro-icons communicate review verdicts at a glance.

## Colors

The palette pairs cool slate neutrals with a single focused slate blue accent (`#2563EB`). Functional status colors are strictly reserved for review decisions, blocker counts, and verification alerts.

- **Primary (`#2563EB`):** Used for primary CTAs (`Trigger Re-Review`), active navigation indicators, focused input rings, and interactive links.
- **Surfaces & Borders:** Layered pure white (`#FFFFFF`) cards and table surfaces sit on a soft off-white canvas (`#F8FAFC`), separated by ultra-fine 1px `#E2E8F0` borders and minimal diffuse shadows.
- **Semantic Status Pills:** Emerald (`#03543F` on `#DEF7EC` with `#31C48D` border) for *Approved*, amber (`#92400E` on `#FEF3C7` with `#FBBF24` border) for *Requires Verification* or missing linked issues, and rose (`#9B1C1C` on `#FDE8E8` with `#F98080` border) for *Changes Requested* and blockers.
- **Dark Mode Support:** A subtle Light/Dark toggle in the sidebar footer switches surfaces to deep slate neutrals while preserving contrast and status legibility.

```yaml
colors:
  status-approved: "#03543F"
  status-approved-bg: "#DEF7EC"
  status-approved-border: "#31C48D"
  status-warning: "#92400E"
  status-warning-bg: "#FEF3C7"
  status-warning-border: "#FBBF24"
  status-danger: "#9B1C1C"
  status-danger-bg: "#FDE8E8"
  status-danger-border: "#F98080"
  light:
    primary: "#2563EB"
    on-primary: "#FFFFFF"
    primary-container: "#DBEAFE"
    on-primary-container: "#1E40AF"
    secondary: "#475569"
    on-secondary: "#FFFFFF"
    secondary-container: "#F1F5F9"
    on-secondary-container: "#1E293B"
    background: "#F8FAFC"
    on-background: "#0F172A"
    surface: "#FFFFFF"
    on-surface: "#0F172A"
    surface-container-low: "#F8FAFC"
    surface-container: "#F1F5F9"
    surface-container-high: "#E2E8F0"
    on-surface-variant: "#475569"
    outline: "#64748B"
    outline-variant: "#E2E8F0"
    error: "#B91C1C"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#991B1B"
  dark:
    primary: "#3B82F6"
    on-primary: "#0B1120"
    primary-container: "#1E3A8A"
    on-primary-container: "#DBEAFE"
    secondary: "#94A3B8"
    on-secondary: "#0F172A"
    secondary-container: "#1E293B"
    on-secondary-container: "#E2E8F0"
    background: "#0B0F17"
    on-background: "#F1F5F9"
    surface: "#111827"
    on-surface: "#F1F5F9"
    surface-container-low: "#0F172A"
    surface-container: "#1E293B"
    surface-container-high: "#334155"
    on-surface-variant: "#94A3B8"
    outline: "#64748B"
    outline-variant: "#1E293B"
    error: "#FCA5A5"
    on-error: "#450A0A"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
```

## Typography

A two-family technical type system pairs crisp geometric UI typography with high-legibility developer monospace:

- **UI Sans (`Inter`):** Clean geometric sans-serif for headings, KPI figures, table cells, filter controls, and review summaries.
- **Monospace (`JetBrains Mono`):** Dedicated monospace face for repository slugs (`org/payment-service`), PR numbers (`#412`), branch names (`dev`), commit SHAs (`a3f91c2`), and status codes.

All numeric metrics, latency figures, and finding counts use `tabular-nums` so columns align cleanly.

```yaml
typography:
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  headline-sm:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: -0.1px
  metric-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  mono-xs:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a persistent **slim left sidebar** (`224px` wide) paired with a **fluid main workspace** on desktop (`1280px+`). Content inside the main workspace is structured on a 4px/8px grid with compact 16px–24px padding so KPI cards, high-density tables, and the right-side slide-over detail drawer (`480px` wide) coexist without crowding.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 24px
  page-margin: 24px
```

## Elevation & Depth

PR Review Bot uses **layered white surfaces (`#FFFFFF`)** over `#F8FAFC` with ultra-fine `1px solid #E2E8F0` borders and minimal soft, diffuse shadows (`0 1px 3px rgba(0, 0, 0, 0.05)`). Clickable cards, rows, and controls gain crisp hover elevation (`0 2px 6px rgba(15, 23, 42, 0.07)`). The slide-over inspection drawer uses a diffused lateral shadow (`0 10px 30px -10px rgba(15, 23, 42, 0.12)`) to separate its overlay plane from the underlying table.

## Shapes

Corners are crisp and technical—tighter than consumer apps—to reinforce precision and scannability.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 10px
  full: 9999px
```

## Motion & Micro-interaction

Motion is immediate and understated. Hover states on table rows, filter pills, and buttons resolve in 100ms. The right-side slide-over drawer enters with a smooth deceleration curve (`200ms`) and exits cleanly (`150ms`). Nothing loops or bounces.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is concise, technical, and action-oriented.

- **Tone:** Direct, calm, and factual—written for staff engineers and release managers.
- **Capitalisation:** Sentence case for table headers, finding descriptions, and helper text; Title Case for navigation items (`Audit Log`, `Knowledge Base`) and status badges (`Requires Verification`, `Changes Requested`).
- **Terminology:** Use *Pull Request* / *PR*, *SHA*, *Finding*, *Acceptance Criteria*, and *Override*. Avoid marketing fluff.
- **Action Labels:** Verb-first (`Trigger Re-Review`, `View / Override`, `Approve`, `Request Changes`, `Re-run`).
- **Numbers & Timestamps:** Use `tabular-nums` everywhere. Show latencies in seconds (`4.2s`) and relative timestamps (`12m ago`, `2h ago`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Drawer** → `@components/drawer.html` — `drawer-left`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
