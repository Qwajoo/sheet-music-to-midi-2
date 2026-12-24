import Link from "next/link";
import { AccountArea } from "@/components/AccountArea";
import { SiteEvents } from "@/components/SiteEvents";
import { uiStringsFor } from "@/lib/ui-strings";
import config from "@/lib/site-config.json";

const t = uiStringsFor((config as { language?: string }).language ?? "en");

type NavLink = { label: string; href: string };
type NavGroup = { label: string; items: NavLink[] };
type FooterGroup = { title: string; links: NavLink[] };

const nav = (config as { nav: NavLink[] }).nav;
const navGroups = (config as { navGroups: NavGroup[] }).navGroups;
const footerGroups = (config as { footerGroups: FooterGroup[] }).footerGroups;
const brand = (config as { brandName?: string }).brandName ?? "Sheet Music to MIDI";
const brandLogo = (config as { brandLogo?: string }).brandLogo ?? "/brand/logo.svg";

function ariaCurrent(href: string, path?: string) {
  if (!path) return undefined;
  return path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined;
}

export function SiteHeader({ path }: { path?: string }) {
  return (
    <header className="site-header">
      <SiteEvents />
      <div className="ss-shell header-row">
        <Link href="/" className="brand" aria-label={`${brand} — home`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brandLogo} width={30} height={30} alt="" />
          <span className="brand-name">{brand}</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          {nav.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path)}>
              {l.label}
            </Link>
          ))}
          {navGroups.map((g) => (
            <details key={g.label} className="nav-details">
              <summary>{g.label}</summary>
              <div className="nav-pop">
                {g.items.map((l) => (
                  <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path)}>
                    {l.label}
                  </Link>
                ))}
              </div>
            </details>
          ))}
        </nav>
        <details className="nav-phone">
          <summary aria-label="Menu">{t.menuOpen}</summary>
          <div className="nav-phone-panel">
            {nav.concat(navGroups.flatMap((g) => g.items)).map((l) => (
              <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path)}>
                {l.label}
              </Link>
            ))}
          </div>
        </details>
        <div className="site-account">
          <AccountArea />
        </div>
      </div>
      <div className="site-account site-account-phone">
        <AccountArea layout="list" />
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="ss-shell footer-grid">
        {footerGroups.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <h2 className="footer-title">{g.title}</h2>
            <ul className="footer-links">
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="footer-link">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="ss-shell footer-smallprint">
        <p>{(config as { footerNote?: string }).footerNote}</p>
        <p className="footer-copyright">© {new Date().getFullYear()} {brand}</p>
      </div>
    </footer>
  );
}
