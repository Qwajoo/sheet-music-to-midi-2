"use client";
import Link from "next/link";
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
    <header className="site-header">
      <SiteEvents />
      <div className="ss-shell header-row">
        <Link href="/" className="brand" aria-label={`${brand} — home`}>
          {config.brandLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="brand-logo" src={config.brandLogo} width={30} height={30} alt="" />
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

export function SiteFooter({ config: footerConfig = siteConfigJson as SiteConfig }: { config?: SiteConfig } = {}) {
  const footerGroups = footerConfig.footerGroups ?? siteConfigJson.footerGroups ?? [];
  const brand = (footerConfig as { brandName?: string }).brandName ?? "Sheet Music to MIDI";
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
        <p>{(footerConfig as { footerNote?: string }).footerNote}</p>
        <p className="footer-copyright">© {new Date().getFullYear()} {brand}</p>
      </div>
    </footer>
  );
}
