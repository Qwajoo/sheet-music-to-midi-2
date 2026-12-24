"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SiteEvents } from "@/components/SiteEvents";
import type { SiteConfig } from "@/lib/content";
import config from "@/lib/site-config.json";

type NavLink = { label: string; href: string };
type NavGroup = { label: string; items: NavLink[] };
type FooterGroup = { title: string; links: NavLink[] };

const navGroups = (config as { navGroups: NavGroup[] }).navGroups;
const brand = (config as { brandName?: string }).brandName ?? "Sheet Music to MIDI";
const brandLogo = (config as { brandLogo?: string }).brandLogo;

function ariaCurrent(href: string, path?: string) {
  if (!path) return undefined;
  return path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined;
}

export function SiteHeader({ config: siteConfig = config as unknown as SiteConfig, currentPath }: { config?: SiteConfig; currentPath?: string } = {}) {
  const path = usePathname();
  const nav: NavLink[] = siteConfig.nav ?? [];
  return (
    <header className="site-header">
      <SiteEvents />
      <div className="ss-shell header-row">
        <Link href="/" className="brand" aria-label={`${brand} — home`}>
          {brandLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brandLogo} width={30} height={30} alt="" className="brand-logo" />
          ) : null}
          <span className="brand-name">{brand}</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          {nav.map((l) => (
            <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path ?? currentPath)}>
              {l.label}
            </Link>
          ))}
          {navGroups.map((g) => (
            <details key={g.label} className="nav-details">
              <summary>{g.label}</summary>
              <div className="nav-pop">
                {g.items.map((l) => (
                  <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path ?? currentPath)}>
                    {l.label}
                  </Link>
                ))}
              </div>
            </details>
          ))}
        </nav>
        <details className="nav-phone">
          <summary aria-label="Menu">{/* label from the site's own strings */}Menu</summary>
          <div className="nav-phone-panel">
            {nav.concat(navGroups.flatMap((g) => g.items)).map((l) => (
              <Link key={l.href} href={l.href} className="nav-link" aria-current={ariaCurrent(l.href, path ?? currentPath)}>
                {l.label}
              </Link>
            ))}
          </div>
        </details>
      </div>
    </header>
  );
}

export function SiteFooter({ config: siteConfig = config as unknown as SiteConfig }: { config?: SiteConfig } = {}) {
  const footerGroups = siteConfig.footerGroups ?? [];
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
