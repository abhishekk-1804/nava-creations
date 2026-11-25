# NAVA CREATIONS — Design System (`v2`)

The NAVA Creations Bengaluru storefront and atelier portal follow a unified visual language rooted in warm ivory paper surfaces, heirloom burgundy (`#4A1525`), and antique burnished gold (`#C5A059` accents / `#7A5813` accessible foreground text).

---

## 1. Colour & Contrast Tokens (`app/globals.css`)

| CSS Token | Hex Value | Tailwind Class | Approved Usage | WCAG AA Ratio Check |
| :--- | :--- | :--- | :--- | :--- |
| `--nava-bg-ivory` | `#FDFBF7` | `bg-brand-ivory` | Page canvas background | Base surface |
| `--nava-bg-cream` | `#F7F4EC` | `bg-brand-cream` | Editorial band & callout background | Base tinted surface |
| `--nava-bg-sand` | `#EAE4D7` | `border-brand-sand` | Dividers, subtle borders, pill surfaces | Subtle borders |
| `--nava-text-primary` | `#1C1917` | `text-brand-charcoal` | Primary headings & body copy on light | `16.4:1` on `#FDFBF7` |
| `--nava-text-secondary` | `#44403C` | `text-stone-700` | Section sub-copy & form labels | `9.7:1` on `#FDFBF7` |
| `--nava-text-muted` | `#57534E` | `text-stone-600` | Captions, hints & metadata on light | `7.2:1` on `#FDFBF7` |
| `--nava-brand-burgundy` | `#4A1525` | `bg-brand-burgundy` | Footer, lookbook hero, editorial banners | Primary dark canvas |
| `--nava-brand-maroon` | `#5C1D38` | `bg-brand-maroon` | Primary CTAs, interactive badges | `11.5:1` white-on-maroon |
| `--nava-brand-gold` | `#C5A059` | `border-brand-gold` | Borders, icons, decorative hairlines | Decorative / dark fill only |
| `--nava-brand-gold-text` | `#7A5813` | `text-brand-darkGold` | Gold eyebrow text & links on light | `5.8:1` on `#FDFBF7` |
| `--nava-brand-light-gold` | `#E2C98F` | `text-brand-lightGold` | Gold labels & icons on `#4A1525` burgundy | `8.2:1` on `#4A1525` |

### Contrast Guardrails
- **Light surfaces (`#FDFBF7`, `#FFFFFF`, `#F7F4EC`):** Minimum muted text token is `text-stone-600` (`#57534E`). Never use `text-stone-400` or `text-brand-gold` for body text or hints on light surfaces.
- **Dark surfaces (`#4A1525`, `#1C1917`):** Minimum secondary text token is `text-stone-200` (`#E7E5E4`) and accent text is `text-brand-lightGold` (`#E2C98F`).

---

## 2. Typography & Scale

- **Display / Editorial Serif (`font-serif`):** `Georgia, Cambria, "Times New Roman", Times, serif`
- **UI / Commerce Sans (`font-sans`):** System UI font stack (`system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`)
- **Base Body:** `16px` (`--nava-font-size-body: 1rem`) with `1.5` line-height (`--nava-line-height-body: 1.5`).
- **Minimum Hint / Badge Size:** `12px` (`text-xs`, `--nava-font-size-hint: 0.75rem`) on customer-facing pages and operational tables; avoid sub-12px copy.

---

## 3. Radii, Elevation, Tap Targets & Motion

- **Radii:** Controls use `--nava-radius-control` (`8px` / `rounded-lg`); cards use `--nava-radius-card` (`16px` / `rounded-2xl`); pills use `--nava-radius-pill` (`9999px`).
- **Elevation:** Cards use `--nava-shadow-card` with hairline `border-brand-sand` framing; elevated sheets/modals use `--nava-shadow-elevated`.
- **Tap Targets & Focus Rings:** Primary CTAs and interactive storefront links enforce `min-h-[44px]` (`.nava-tap-target`). All focusable elements render a global `2px solid var(--nava-focus-ring)` outline with `2px` offset on `:focus-visible`.
- **Motion:** Transitions use `180ms` (`--nava-transition-fast`, `cubic-bezier(0.22, 1, 0.36, 1)`). When `prefers-reduced-motion: reduce` is active, CSS resets marquee animations and reduces transition durations globally to `0.01ms`.

---

## 4. Voice & Copy Guardrails

- Speak in a grounded, factual Bengaluru jewellery atelier voice (`you` / `your wrist`, exact sizes `2.2`–`2.10`, authentic materials like Jadau Kundan and 1-micron 22K gold plating).
- Never expose internal gateway or developer vendor names (`BharatPe`, `NPCI`, `Fast2SMS`, `Meta Cloud API`, `Resend`, `Sovereign`) on customer pages or metadata.
- Never display unverified ratings, invented review counts, or fabricated scarcity timers.
