import { AnimatePresence, MotionConfig, motion, type Variants } from "motion/react";
import { useState } from "react";
import { useLocation, useOutlet } from "react-router-dom";

type Direction = "forward" | "back" | "lateral";

const OFFSET = 24;

const variants: Variants = {
  enter: (direction: Direction) =>
    direction === "lateral"
      ? { opacity: 0, y: 8 }
      : { opacity: 0, x: direction === "forward" ? OFFSET : -OFFSET },
  center: { opacity: 1, x: 0, y: 0 },
  exit: (direction: Direction) =>
    direction === "lateral"
      ? { opacity: 0, y: -8 }
      : { opacity: 0, x: direction === "forward" ? -OFFSET : OFFSET },
};

const depth = (pathname: string) => pathname.split("/").filter(Boolean).length;

/** Animated route outlet: list → detail slides forward, going back slides back, sections cross-fade. */
export default function PageTransition({ scope }: { scope: string }) {
  const location = useLocation();
  const outlet = useOutlet();
  const [nav, setNav] = useState<{ path: string; direction: Direction }>({
    path: location.pathname,
    direction: "lateral",
  });

  if (nav.path !== location.pathname) {
    const from = depth(nav.path);
    const to = depth(location.pathname);
    setNav({
      path: location.pathname,
      direction: to > from ? "forward" : to < from ? "back" : "lateral",
    });
  }
  const direction = nav.direction;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <motion.div
          key={`${scope}|${location.pathname}`}
          custom={direction}
          variants={variants}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.1, ease: "easeOut" }}
          style={{ height: "100%" }}
        >
          {outlet}
        </motion.div>
      </AnimatePresence>
    </MotionConfig>
  );
}
