import React, { useEffect, useState } from 'react';

/** The first logo address that is set: the plugin's own, then the registry's. */
export function preferredLogo(...candidates: Array<string | null | undefined>): string | null {
  return candidates.find((url) => typeof url === 'string' && url.length > 0) ?? null;
}

interface EngineLogoTileProps {
  /** Logo addresses in order of preference; the first that loads is shown. */
  logos?: Array<string | null | undefined>;
  /** The engine's name; its first letter is the tile when no logo loads. */
  name: string;
  className?: string;
}

/** The rounded tile at the start of an engine row: a logo in an img tag, or the name's first letter. */
export const EngineLogoTile: React.FC<EngineLogoTileProps> = ({ logos = [], name, className }) => {
  const urls = logos.filter((url): url is string => typeof url === 'string' && url.length > 0);
  const key = urls.join('\n');
  const [failed, setFailed] = useState(0);
  useEffect(() => setFailed(0), [key]);
  const logo = urls[failed] ?? null;
  const classes = ['inset-nav-row__icon', logo ? 'inset-nav-row__icon--logo' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <span className={classes} aria-hidden="true">
      {logo ? <img src={logo} alt="" onError={() => setFailed((count) => count + 1)} /> : name.charAt(0).toUpperCase()}
    </span>
  );
};
