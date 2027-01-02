import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Navigate, type Location, type NavigateProps } from 'react-router-dom';
import { routeTransitionKey } from '@/app/routeTransitionKey';

const FADE_SECONDS = 0.16;

const LeavingContext = createContext(false);

/**
 * A redirect for a routed page. A page can first be drawn after the person has
 * already moved on (its code was still loading); its redirect would then take
 * them back, so a leaving page redirects nowhere.
 */
export function RouteRedirect(props: NavigateProps) {
  return useContext(LeavingContext) ? null : <Navigate {...props} />;
}

interface RouteTransitionProps {
  location: Location;
  reducedMotion: boolean;
  children: (pageLocation: Location) => ReactNode;
}

/**
 * The page fade between routes. The leaving page keeps the address it was
 * opened with while it fades; then the page for the newest address mounts.
 *
 * The swap runs on a timer, not on the end of an exit animation: a page first
 * drawn while it was already leaving never finished leaving, and stayed on
 * screen in place of the page the person asked for.
 */
export function RouteTransition({ location, reducedMotion, children }: RouteTransitionProps) {
  const [shown, setShown] = useState(location);
  const [swapped, setSwapped] = useState(false);
  const leaving = routeTransitionKey(shown.pathname) !== routeTransitionKey(location.pathname);
  // The same page under a new address (a search change, another voice) follows it at once.
  if (!leaving && shown !== location) setShown(location);

  const newest = useRef(location);
  useLayoutEffect(() => {
    newest.current = location;
  });
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = setTimeout(() => {
      setSwapped(true);
      setShown(newest.current);
    }, reducedMotion ? 0 : FADE_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [leaving, reducedMotion]);

  const pageLocation = leaving ? shown : location;
  return (
    <motion.div
      key={routeTransitionKey(pageLocation.pathname)}
      className="route-transition"
      // The first page of a visit does not fade in.
      initial={swapped && !reducedMotion ? { opacity: 0, y: 8 } : false}
      animate={leaving && !reducedMotion ? { opacity: 0, y: -8 } : { opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : FADE_SECONDS, ease: 'easeOut' }}
    >
      <LeavingContext.Provider value={leaving}>{children(pageLocation)}</LeavingContext.Provider>
    </motion.div>
  );
}
