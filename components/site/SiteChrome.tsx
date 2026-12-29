"use client";
import Link from "next/link";
import { AccountArea } from "@/components/AccountArea";
import { usePathname } from "next/navigation";
import { SiteEvents } from "@/components/SiteEvents";
import type { SiteConfig } from "@/lib/content";
import rawConfig from "@/lib/site-config.json";

const siteConfigJson = rawConfig as unknown as SiteConfig & { brandName?: string; brandLogo?: string; footerGroups?: SiteConfig["footerGroups"] };

function ariaCurrent(href: string, path?: string) {
  if (!path) return undefined;
  return path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined;
}

export function SiteHeader({ config = siteConfigJson as SiteConfig, currentPath }: { config?: SiteConfig; currentPath?: string } = {}) {
  const path = usePathname();
  const nav: { label: string; href: string }[] = config.nav ?? [];
  const navGroups = ((config as { navGroups?: { label: string; items: { label: string; href: string }[] }[] }).navGroups) ?? [];
  const brand = (config as { brandName?: string }).brandName ?? "Sheet Music to MIDI";
  const brandLogo = config.brandLogo ?? undefined;
  return (
    <header className="ss-header ss-lines" data-chrome="site">
      <SiteEvents />
      <div className="ss-header-row">
        <Link href="/" className="ss-brand" aria-label={`${brand} — home`}>
          {config.brandLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <span className="ss-brand-mark" aria-hidden="true"><img src={config.brandLogo} width={30} height={30} alt="" /></span>
          ) : null}
          <span className="ss-brand-name">{brand}</span>
        </Link>
        <nav className="ss-header-nav" aria-label="Main">
          {nav.map((l) => (
            <Link key={l.href} href={l.href} aria-current={ariaCurrent(l.href, path ?? currentPath)}>
              {l.label}
            </Link>
          ))}
          {navGroups.map((g) => (
            <details key={g.label} className="ss-header-group">
              <summary>{g.label}</summary>
              <div className="ss-header-drop">
                {g.items.map((l) => (
                  <Link key={l.href} href={l.href} aria-current={ariaCurrent(l.href, path ?? currentPath)}>
                    {l.label}
                  </Link>
                ))}
              </div>
            </details>
          ))}
        </nav>
        <div className="ss-header-actions">
          <AccountArea />
          <details className="ss-header-menu">
            <summary aria-label="Menu">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 6h14M3 10h14M3 14h14" /></svg>
            </summary>
            <nav className="ss-header-drawer" aria-label="Menu">
              {nav.concat(navGroups.flatMap((g) => g.items)).map((l) => (
                <Link key={l.href} href={l.href} aria-current={ariaCurrent(l.href, path ?? currentPath)}>
                  {l.label}
                </Link>
              ))}
              <AccountArea layout="list" />
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ config = siteConfigJson as SiteConfig }: { config?: SiteConfig } = {}) {
  const footerGroups = config.footerGroups ?? [];
  const brand = (config as { brandName?: string }).brandName ?? "Sheet Music to MIDI";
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
