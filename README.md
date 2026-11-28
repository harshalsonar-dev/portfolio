# Harshal M. Sonar — .NET Full Stack & Cloud Engineer Portfolio

A high-performance, framework-free developer portfolio built with **HTML5**, **CSS3**, and **Vanilla JavaScript (ES6+)** to showcase enterprise .NET applications, REST APIs, SQL Server architectures, and Azure cloud solutions.

**Live Site:** [https://harshal-sonar-portfolio.netlify.app/](https://harshal-sonar-portfolio.netlify.app/)

---

## Key Features

- **Zero-Framework Architecture:** Built with pure CSS3 (Grid, Flexbox, custom properties, glassmorphism) and Vanilla ES6+ JavaScript (`IntersectionObserver` ScrollSpy, accessible mobile navigation, and deferred script loading) with zero external CSS/JS frameworks.
- **Data-Driven Projects Engine (`projectsEngine.js` + `data/projects.json`):**
  - Dynamically renders project case studies using `DocumentFragment` and Event Delegation.
  - Supports **Grid View** and **List View** toggling with `localStorage` persistence.
  - Provides live category filtering (`All`, `.NET / Backend`, `Full Stack`, `Frontend & Real-Time`) with WAI-ARIA `tablist` keyboard navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`).
- **Accessible Project Architecture Modal (`<dialog>`):**
  - Displays Problem Statement, Engineering Solution, Key Architecture Highlights, Measurable Impact, Technology Stack, and repository/inquiry actions.
  - Supports `Esc` dismissal, backdrop click-outside dismissal, scroll locking, and focus restoration.
- **Performance & Accessibility:**
  - `defer` script loading, explicit `aspect-ratio` media containers for zero Cumulative Layout Shift (CLS), `loading="lazy"` + `IntersectionObserver` image loading, and inline SVG/gradient fallbacks.
  - Ultra-wide container cap (`max-width: 1440px`), `320px+` mobile overflow guards, `:focus-visible` states, and `@media (prefers-reduced-motion: reduce)` support.
- **Interactive Lead & Contact Flow (`script.js`):**
  - One-click email copy with floating toast notification, inline form validation, XSS-safe DOM confirmation banner, and pre-filled `mailto:` + WhatsApp links.
- **Production & Security Config:**
  - Hardened Netlify security headers and asset caching rules in `netlify.toml`, custom `404.html`, `robots.txt`, and `sitemap.xml`.

---

## Featured Case Studies

| Project | Category | Core Stack | Repository |
| :--- | :--- | :--- | :--- |
| **SecureBank** | `.NET / Backend` | C#, ASP.NET MVC, ADO.NET, SQL Server, Session Management | [GitHub](https://github.com/harshalsonar-dev) |
| **ShopSphere** | `Full Stack` | C#, ASP.NET Core MVC, Entity Framework Core, SQL Server, LINQ | [GitHub](https://github.com/harshalsonar-dev) |
| **DevChat** | `Frontend & Real-Time` | C#, ASP.NET Core, SignalR, WebSockets, SQL Server, JavaScript | [DevChat.Client](https://github.com/harshalsonar-dev/DevChat.Client) |
| **CarePulse** | `Full Stack` | C#, ASP.NET Core MVC, EF Core, SQL Server, Azure Services, REST API | [CarePulse](https://github.com/harshalsonar-dev/CarePulse) |

---

## Project Structure

```text
portfolio/
├── data/
│   └── projects.json            # Structured project case studies & architecture metadata
├── index.html                   # Main portfolio page & native <dialog> architecture modal
├── 404.html                     # Custom dark-themed 404 error page
├── style.css                    # Custom CSS3 design system, Grid/List layouts, modal & responsive rules
├── projectsEngine.js            # Dynamic projects renderer, filters, layout toggle & modal controller
├── script.js                    # Scroll progress, ScrollSpy, mobile nav, clipboard & contact form engine
├── server.js                    # Local Node.js static dev server with traversal & MIME protection
├── netlify.toml                 # Netlify build, security headers & cache configuration
├── robots.txt                   # Search engine crawl directives
├── sitemap.xml                  # Production sitemap
├── favicon.svg / favicon.ico    # Vector and legacy favicons
├── My_Image.png                 # Profile image
├── Harshal_Sonar_Resume.pdf     # Downloadable resume PDF
├── run_500_tests.js             # 500-point static & structural audit suite
└── run_200_runtime_tests.js     # 220-check runtime, DOM, CSS & live HTTP integration test suite
```

---

## Local Development

**Prerequisites:** [Node.js](https://nodejs.org/) (v18+ recommended)

Start the local development server:

```bash
node server.js
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Running Tests

Run both the static audit suite and the runtime/HTTP integration suite:

```bash
node run_500_tests.js
node run_200_runtime_tests.js
```

- `run_500_tests.js`: 500 static HTML, CSS, JS, SEO, security, and content checks.
- `run_200_runtime_tests.js`: 220 runtime checks covering live `server.js` HTTP endpoints/security, HTML tag balance & heading order, CSS custom properties, and `vm` DOM execution of `projectsEngine.js` and `script.js`.

---

## Deployment

Configured for instant static deployment on **Netlify** via `netlify.toml` (`publish = "."`), including `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and asset `Cache-Control` headers.

---

## Connect

- **GitHub:** [github.com/harshalsonar-dev](https://github.com/harshalsonar-dev)
- **LinkedIn:** [linkedin.com/in/harshal-sonar-a0a4302a2](https://www.linkedin.com/in/harshal-sonar-a0a4302a2)
- **Email:** [sonarharshal0609@gmail.com](mailto:sonarharshal0609@gmail.com)
