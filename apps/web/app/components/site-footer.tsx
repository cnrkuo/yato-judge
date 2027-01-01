import { NavLink } from 'react-router';
import { rich } from '~/lib/rich';
import { m } from '~/paraglide/messages';
import * as shell from '~/ui/shell.css';

/** The YATO Judge version and commit the site was built from, as `lib/build-info.server.ts` finds them. */
interface Build {
  version: string;
  commit: string | null;
}

const software = (
  <a href="https://yato.cnrkuo.com" target="_blank" rel="noreferrer noopener">
    YATO Judge
  </a>
);

/** The footer of every page: the software the site runs, and the About link. */
export function SiteFooter({ build }: { build: Build }) {
  return (
    <footer className={shell.footer}>
      {/* The software this site runs, not the site itself: that is SITE_NAME, in the header. */}
      {build.commit
        ? rich((inputs) => m.nav_footer_powered_commit(inputs), {
            software,
            version: build.version,
            commit: (
              <a
                href={`https://github.com/cnrkuo/yato-judge/commit/${build.commit}`}
                target="_blank"
                rel="noreferrer noopener">
                {build.commit}
              </a>
            ),
          })
        : rich((inputs) => m.nav_footer_powered(inputs), { software, version: build.version })}
      {' · '}
      <NavLink to="/about" className={({ isActive }) => (isActive ? shell.footerLinkActive : undefined)}>
        {m.nav_about()}
      </NavLink>
    </footer>
  );
}
