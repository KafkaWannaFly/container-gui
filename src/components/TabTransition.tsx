import { MotionConfig, motion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";

/** Fades and lifts tab content in whenever `tabKey` changes. */
export default function TabTransition({
  tabKey,
  className,
  style,
  children,
}: {
  tabKey: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        key={tabKey}
        className={className}
        style={style}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
